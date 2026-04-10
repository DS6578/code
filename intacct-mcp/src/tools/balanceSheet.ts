import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery } from '../intacct/functions/query.js';
import { buildReadByQuery } from '../intacct/functions/readByQuery.js';
import { classifyAccount, isBalanceSheetCategory, type ReportCategory } from '../utils/accountClassification.js';
import { formatCurrency } from '../utils/formatting.js';

const InputSchema = z.object({
  period: z.string().describe(
    'Reporting period name, e.g. "Month Ended March 2026"'
  ),
  location_id: z.string().optional().describe('Entity/location filter'),
});

const BS_CATEGORIES: ReportCategory[] = [
  'Current Assets',
  'Fixed Assets',
  'Other Assets',
  'Current Liabilities',
  'Long-term Liabilities',
  'Equity',
];

export function registerBalanceSheet(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_get_balance_sheet',
    'Return balance sheet as of a given period. Groups accounts into Assets, Liabilities, and Equity with subtotals.',
    InputSchema.shape,
    async (params) => {
      try {
        // Fetch balance sheet accounts
        const accountRecords = await client.queryAll(
          (offset, pageSize) =>
            buildQuery({
              object: 'GLACCOUNT',
              fields: ['ACCOUNTNO', 'TITLE', 'CATEGORY', 'NORMALBALANCE'],
              filters: [
                { field: 'ACCOUNTTYPE', operator: 'equalto', value: 'balancesheet' },
                { field: 'STATUS', operator: 'equalto', value: 'active' },
              ],
              pageSize,
              offset,
            }),
          1000,
          5000
        );

        const accounts: Record<string, { title: string; category: string; normalBalance: string }> = {};
        for (const r of accountRecords) {
          const rec = r as Record<string, string>;
          accounts[rec.ACCOUNTNO] = {
            title: rec.TITLE ?? '',
            category: rec.CATEGORY ?? '',
            normalBalance: rec.NORMALBALANCE ?? 'debit',
          };
        }

        // Fetch balances for period
        let query = `PERIOD = '${params.period.replace(/'/g, "''")}'`;
        if (params.location_id) query += ` AND LOCATIONID = '${params.location_id.replace(/'/g, "''")}'`;

        const fn = buildReadByQuery({
          object: 'GLACCOUNTBALANCE',
          fields: 'ACCOUNTNO,ENDBAL,TOTDEBIT,TOTCREDIT',
          query,
          pageSize: 2000,
        });

        const result = await client.executeOne(fn);
        const balanceRecords = result.data?.records ?? [];

        const balances: Record<string, number> = {};
        for (const r of balanceRecords) {
          const rec = r as Record<string, string | number>;
          balances[String(rec.ACCOUNTNO)] = Number(rec.ENDBAL ?? 0);
        }

        // Build grouped data
        const grouped = new Map<ReportCategory, Array<{ accountNo: string; title: string; amount: number }>>();
        for (const cat of BS_CATEGORIES) {
          grouped.set(cat, []);
        }

        for (const [accountNo, acct] of Object.entries(accounts)) {
          const bal = balances[accountNo];
          if (bal === undefined) continue;

          const category = classifyAccount(accountNo, acct.category);
          if (!isBalanceSheetCategory(category)) continue;

          grouped.get(category)?.push({
            accountNo,
            title: acct.title,
            amount: bal,
          });
        }

        // Build output
        const output: string[] = [
          'BALANCE SHEET',
          `As of: ${params.period}`,
          params.location_id ? `Entity: ${params.location_id}` : '',
          '',
          'Account | Amount',
          '--- | ---',
        ].filter(Boolean);

        let totalAssets = 0;
        let totalLiabilities = 0;
        let totalEquity = 0;

        // Assets
        output.push('**ASSETS**');
        for (const cat of ['Current Assets', 'Fixed Assets', 'Other Assets'] as ReportCategory[]) {
          const items = grouped.get(cat) ?? [];
          if (items.length === 0) continue;
          output.push(`  *${cat}*`);
          let catTotal = 0;
          for (const item of items) {
            catTotal += item.amount;
            output.push(`    ${item.accountNo} ${item.title} | ${formatCurrency(item.amount)}`);
          }
          output.push(`  **Total ${cat}** | **${formatCurrency(catTotal)}**`);
          totalAssets += catTotal;
        }
        output.push(`**TOTAL ASSETS** | **${formatCurrency(totalAssets)}**`);
        output.push('');

        // Liabilities
        output.push('**LIABILITIES**');
        for (const cat of ['Current Liabilities', 'Long-term Liabilities'] as ReportCategory[]) {
          const items = grouped.get(cat) ?? [];
          if (items.length === 0) continue;
          output.push(`  *${cat}*`);
          let catTotal = 0;
          for (const item of items) {
            catTotal += item.amount;
            output.push(`    ${item.accountNo} ${item.title} | ${formatCurrency(item.amount)}`);
          }
          output.push(`  **Total ${cat}** | **${formatCurrency(catTotal)}**`);
          totalLiabilities += catTotal;
        }
        output.push(`**TOTAL LIABILITIES** | **${formatCurrency(totalLiabilities)}**`);
        output.push('');

        // Equity
        output.push('**EQUITY**');
        const equityItems = grouped.get('Equity') ?? [];
        for (const item of equityItems) {
          totalEquity += item.amount;
          output.push(`  ${item.accountNo} ${item.title} | ${formatCurrency(item.amount)}`);
        }
        output.push(`**TOTAL EQUITY** | **${formatCurrency(totalEquity)}**`);
        output.push('');

        output.push(`**TOTAL LIABILITIES & EQUITY** | **${formatCurrency(totalLiabilities + totalEquity)}**`);

        // Balance check
        const diff = Math.abs(totalAssets - (totalLiabilities + totalEquity));
        if (diff > 0.01) {
          output.push('');
          output.push(`WARNING: Out of balance by ${formatCurrency(diff)}`);
        }

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (err) {
        return {
          content: [{ type: 'text' as const, text: `Error: ${String(err)}` }],
          isError: true,
        };
      }
    }
  );
}
