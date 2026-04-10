import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery } from '../intacct/functions/query.js';
import { buildReadByQuery } from '../intacct/functions/readByQuery.js';
import { classifyAccount, type ReportCategory } from '../utils/accountClassification.js';
import { formatCurrency, formatPercent } from '../utils/formatting.js';

const InputSchema = z.object({
  period: z.string().describe(
    'Reporting period name, e.g. "Month Ended March 2026"'
  ),
  comparison_period: z.string().optional().describe(
    'Optional comparison period for variance analysis'
  ),
  location_id: z.string().optional().describe('Entity/location filter'),
  department_id: z.string().optional().describe('Department filter'),
});

interface AccountLine {
  accountNo: string;
  title: string;
  category: ReportCategory;
  amount: number;
  comparisonAmount?: number;
}

async function fetchIncomeAccounts(client: IntacctClient): Promise<Record<string, { title: string; category: string; normalBalance: string }>> {
  const records = await client.queryAll(
    (offset, pageSize) =>
      buildQuery({
        object: 'GLACCOUNT',
        fields: ['ACCOUNTNO', 'TITLE', 'CATEGORY', 'NORMALBALANCE'],
        filters: [
          { field: 'ACCOUNTTYPE', operator: 'equalto', value: 'incomestatement' },
          { field: 'STATUS', operator: 'equalto', value: 'active' },
        ],
        pageSize,
        offset,
      }),
    1000,
    5000
  );

  const map: Record<string, { title: string; category: string; normalBalance: string }> = {};
  for (const r of records) {
    const rec = r as Record<string, string>;
    map[rec.ACCOUNTNO] = {
      title: rec.TITLE ?? '',
      category: rec.CATEGORY ?? '',
      normalBalance: rec.NORMALBALANCE ?? 'debit',
    };
  }
  return map;
}

async function fetchBalances(
  client: IntacctClient,
  period: string,
  locationId?: string,
  departmentId?: string
): Promise<Record<string, { endBal: number; totDebit: number; totCredit: number }>> {
  let query = `PERIOD = '${period.replace(/'/g, "''")}'`;
  if (locationId) query += ` AND LOCATIONID = '${locationId.replace(/'/g, "''")}'`;
  if (departmentId) query += ` AND DEPARTMENTID = '${departmentId.replace(/'/g, "''")}'`;

  const fn = buildReadByQuery({
    object: 'GLACCOUNTBALANCE',
    fields: 'ACCOUNTNO,ENDBAL,TOTDEBIT,TOTCREDIT',
    query,
    pageSize: 2000,
  });

  const result = await client.executeOne(fn);
  const records = result.data?.records ?? [];

  const map: Record<string, { endBal: number; totDebit: number; totCredit: number }> = {};
  for (const r of records) {
    const rec = r as Record<string, string | number>;
    map[String(rec.ACCOUNTNO)] = {
      endBal: Number(rec.ENDBAL ?? 0),
      totDebit: Number(rec.TOTDEBIT ?? 0),
      totCredit: Number(rec.TOTCREDIT ?? 0),
    };
  }
  return map;
}

const INCOME_CATEGORIES: ReportCategory[] = [
  'Revenue',
  'Cost of Goods Sold',
  'Operating Expenses',
  'Other Income',
  'Other Expense',
];

export function registerProfitAndLoss(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_get_pnl',
    'Return income statement (P&L) data for a period, with optional comparison period for variance analysis. Groups by Revenue, COGS, Operating Expenses, and Other.',
    InputSchema.shape,
    async (params) => {
      try {
        const accounts = await fetchIncomeAccounts(client);
        const balances = await fetchBalances(client, params.period, params.location_id, params.department_id);

        let comparisonBalances: Record<string, { endBal: number; totDebit: number; totCredit: number }> | undefined;
        if (params.comparison_period) {
          comparisonBalances = await fetchBalances(client, params.comparison_period, params.location_id, params.department_id);
        }

        // Build account lines
        const lines: AccountLine[] = [];
        for (const [accountNo, acct] of Object.entries(accounts)) {
          const bal = balances[accountNo];
          if (!bal) continue;

          const category = classifyAccount(accountNo, acct.category);
          if (!INCOME_CATEGORIES.includes(category)) continue;

          // For revenue accounts (credit normal), negate to show as positive
          let amount = bal.endBal;
          if (acct.normalBalance === 'credit') {
            amount = -amount;
          }

          let comparisonAmount: number | undefined;
          if (comparisonBalances) {
            const compBal = comparisonBalances[accountNo];
            if (compBal) {
              comparisonAmount = acct.normalBalance === 'credit' ? -compBal.endBal : compBal.endBal;
            } else {
              comparisonAmount = 0;
            }
          }

          lines.push({ accountNo, title: acct.title, category, amount, comparisonAmount });
        }

        // Group by category
        const grouped = new Map<ReportCategory, AccountLine[]>();
        for (const cat of INCOME_CATEGORIES) {
          grouped.set(cat, []);
        }
        for (const line of lines) {
          grouped.get(line.category)?.push(line);
        }

        // Build output
        const output: string[] = [
          'INCOME STATEMENT (P&L)',
          `Period: ${params.period}`,
          params.comparison_period ? `Comparison: ${params.comparison_period}` : '',
          params.location_id ? `Entity: ${params.location_id}` : '',
          '',
        ].filter(Boolean);

        const hasComparison = !!params.comparison_period;
        const header = hasComparison
          ? 'Account | Current | Prior | Variance | Var %'
          : 'Account | Amount';
        output.push(header);
        output.push(hasComparison ? '--- | --- | --- | --- | ---' : '--- | ---');

        let revenue = 0, compRevenue = 0;
        let cogs = 0, compCogs = 0;
        let opex = 0, compOpex = 0;
        let otherIncome = 0, compOtherIncome = 0;
        let otherExpense = 0, compOtherExpense = 0;

        for (const cat of INCOME_CATEGORIES) {
          const catLines = grouped.get(cat) ?? [];
          if (catLines.length === 0) continue;

          output.push(`**${cat}**`);
          let catTotal = 0, compCatTotal = 0;

          for (const line of catLines) {
            catTotal += line.amount;
            if (hasComparison) {
              const comp = line.comparisonAmount ?? 0;
              compCatTotal += comp;
              const variance = line.amount - comp;
              const varPct = comp !== 0 ? variance / Math.abs(comp) : 0;
              output.push(
                `  ${line.accountNo} ${line.title} | ${formatCurrency(line.amount)} | ${formatCurrency(comp)} | ${formatCurrency(variance)} | ${formatPercent(varPct)}`
              );
            } else {
              output.push(`  ${line.accountNo} ${line.title} | ${formatCurrency(line.amount)}`);
            }
          }

          switch (cat) {
            case 'Revenue': revenue = catTotal; compRevenue = compCatTotal; break;
            case 'Cost of Goods Sold': cogs = catTotal; compCogs = compCatTotal; break;
            case 'Operating Expenses': opex = catTotal; compOpex = compCatTotal; break;
            case 'Other Income': otherIncome = catTotal; compOtherIncome = compCatTotal; break;
            case 'Other Expense': otherExpense = catTotal; compOtherExpense = compCatTotal; break;
          }

          if (hasComparison) {
            const variance = catTotal - compCatTotal;
            const varPct = compCatTotal !== 0 ? variance / Math.abs(compCatTotal) : 0;
            output.push(`  **Total ${cat}** | **${formatCurrency(catTotal)}** | **${formatCurrency(compCatTotal)}** | **${formatCurrency(variance)}** | **${formatPercent(varPct)}**`);
          } else {
            output.push(`  **Total ${cat}** | **${formatCurrency(catTotal)}**`);
          }
          output.push('');
        }

        // Summary
        const grossProfit = revenue - cogs;
        const operatingIncome = grossProfit - opex;
        const netIncome = operatingIncome + otherIncome - otherExpense;

        output.push('---');
        if (hasComparison) {
          const compGross = compRevenue - compCogs;
          const compOpInc = compGross - compOpex;
          const compNet = compOpInc + compOtherIncome - compOtherExpense;

          output.push(`**Gross Profit** | **${formatCurrency(grossProfit)}** | **${formatCurrency(compGross)}** | **${formatCurrency(grossProfit - compGross)}** | **${formatPercent(compGross !== 0 ? (grossProfit - compGross) / Math.abs(compGross) : 0)}**`);
          output.push(`**Operating Income** | **${formatCurrency(operatingIncome)}** | **${formatCurrency(compOpInc)}** | **${formatCurrency(operatingIncome - compOpInc)}** | **${formatPercent(compOpInc !== 0 ? (operatingIncome - compOpInc) / Math.abs(compOpInc) : 0)}**`);
          output.push(`**Net Income** | **${formatCurrency(netIncome)}** | **${formatCurrency(compNet)}** | **${formatCurrency(netIncome - compNet)}** | **${formatPercent(compNet !== 0 ? (netIncome - compNet) / Math.abs(compNet) : 0)}**`);
        } else {
          output.push(`**Gross Profit** | **${formatCurrency(grossProfit)}**`);
          output.push(`**Operating Income** | **${formatCurrency(operatingIncome)}**`);
          output.push(`**Net Income** | **${formatCurrency(netIncome)}**`);
        }

        if (revenue !== 0) {
          output.push('');
          output.push(`Gross Margin: ${formatPercent(grossProfit / revenue)}`);
          output.push(`Operating Margin: ${formatPercent(operatingIncome / revenue)}`);
          output.push(`Net Margin: ${formatPercent(netIncome / revenue)}`);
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
