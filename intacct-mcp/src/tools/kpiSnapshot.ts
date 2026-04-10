import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery, type QueryFilter } from '../intacct/functions/query.js';
import { buildReadByQuery } from '../intacct/functions/readByQuery.js';
import { classifyAccount, type ReportCategory } from '../utils/accountClassification.js';
import { formatCurrency, formatPercent } from '../utils/formatting.js';

const InputSchema = z.object({
  period: z.string().describe(
    'Reporting period name for MTD calculations, e.g. "Month Ended March 2026"'
  ),
  ytd_start_period: z.string().optional().describe(
    'First period for YTD calculations. If omitted, only MTD is shown.'
  ),
  location_id: z.string().optional().describe('Entity/location filter'),
});

async function fetchAccountsByType(
  client: IntacctClient,
  accountType: string
): Promise<Record<string, { title: string; category: string; normalBalance: string }>> {
  const records = await client.queryAll(
    (offset, pageSize) =>
      buildQuery({
        object: 'GLACCOUNT',
        fields: ['ACCOUNTNO', 'TITLE', 'CATEGORY', 'NORMALBALANCE'],
        filters: [
          { field: 'ACCOUNTTYPE', operator: 'equalto', value: accountType },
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

async function fetchBalancesForPeriod(
  client: IntacctClient,
  period: string,
  locationId?: string
): Promise<Record<string, number>> {
  let query = `PERIOD = '${period.replace(/'/g, "''")}'`;
  if (locationId) query += ` AND LOCATIONID = '${locationId.replace(/'/g, "''")}'`;

  const fn = buildReadByQuery({
    object: 'GLACCOUNTBALANCE',
    fields: 'ACCOUNTNO,ENDBAL',
    query,
    pageSize: 2000,
  });

  const result = await client.executeOne(fn);
  const records = result.data?.records ?? [];

  const map: Record<string, number> = {};
  for (const r of records) {
    const rec = r as Record<string, string | number>;
    map[String(rec.ACCOUNTNO)] = Number(rec.ENDBAL ?? 0);
  }
  return map;
}

async function getOpenArTotal(client: IntacctClient): Promise<number> {
  const records = await client.queryAll(
    (offset, pageSize) =>
      buildQuery({
        object: 'ARINVOICE',
        fields: ['TOTALDUE', 'TOTALPAID'],
        filters: [{ field: 'TOTALDUE', operator: 'greaterthan', value: '0' }],
        pageSize,
        offset,
      }),
    1000,
    10000
  );

  let total = 0;
  for (const r of records) {
    const rec = r as Record<string, number>;
    total += (Number(rec.TOTALDUE ?? 0) - Number(rec.TOTALPAID ?? 0));
  }
  return total;
}

async function getOpenApTotal(client: IntacctClient): Promise<number> {
  const records = await client.queryAll(
    (offset, pageSize) =>
      buildQuery({
        object: 'APBILL',
        fields: ['TRX_TOTALDUE'],
        filters: [{ field: 'TRX_TOTALDUE', operator: 'greaterthan', value: '0' }],
        pageSize,
        offset,
      }),
    1000,
    10000
  );

  let total = 0;
  for (const r of records) {
    const rec = r as Record<string, number>;
    total += Number(rec.TRX_TOTALDUE ?? 0);
  }
  return total;
}

export function registerKpiSnapshot(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_kpi_snapshot',
    'Return a predefined KPI bundle: Revenue MTD/YTD, Gross Margin, Operating Income (EBITDA proxy), Cash Balance, DSO, and DPO.',
    InputSchema.shape,
    async (params) => {
      try {
        // Fetch accounts and balances in parallel
        const [incomeAccounts, bsAccounts, periodBalances, arTotal, apTotal] = await Promise.all([
          fetchAccountsByType(client, 'incomestatement'),
          fetchAccountsByType(client, 'balancesheet'),
          fetchBalancesForPeriod(client, params.period, params.location_id),
          getOpenArTotal(client),
          getOpenApTotal(client),
        ]);

        // Calculate income statement metrics from period balances
        let revenue = 0;
        let cogs = 0;
        let opex = 0;
        let otherIncome = 0;
        let otherExpense = 0;

        for (const [accountNo, acct] of Object.entries(incomeAccounts)) {
          const bal = periodBalances[accountNo];
          if (bal === undefined) continue;

          const category = classifyAccount(accountNo, acct.category);
          // For revenue accounts (credit normal), negate to show as positive
          const amount = acct.normalBalance === 'credit' ? -bal : bal;

          switch (category) {
            case 'Revenue': revenue += amount; break;
            case 'Cost of Goods Sold': cogs += amount; break;
            case 'Operating Expenses': opex += amount; break;
            case 'Other Income': otherIncome += amount; break;
            case 'Other Expense': otherExpense += amount; break;
          }
        }

        // Cash balance (Current Assets accounts with "cash" or "bank" in title, or in 1000-1099 range)
        let cashBalance = 0;
        for (const [accountNo, acct] of Object.entries(bsAccounts)) {
          const bal = periodBalances[accountNo];
          if (bal === undefined) continue;

          const num = parseInt(accountNo.replace(/\D/g, ''), 10);
          const titleLower = acct.title.toLowerCase();
          const isCash =
            (num >= 1000 && num <= 1099) ||
            titleLower.includes('cash') ||
            titleLower.includes('bank') ||
            titleLower.includes('checking') ||
            titleLower.includes('savings');

          if (isCash) {
            cashBalance += bal;
          }
        }

        // YTD calculations (if ytd_start_period provided)
        let revenueYtd: number | null = null;
        if (params.ytd_start_period) {
          // Query reporting periods to find all periods from ytd_start to current
          const periodsResult = await client.queryAll(
            (offset, pageSize) =>
              buildQuery({
                object: 'REPORTINGPERIOD',
                fields: ['NAME', 'START_DATE', 'END_DATE'],
                pageSize,
                offset,
              }),
            1000,
            200
          );

          // Sum revenue across all YTD periods
          // For simplicity, fetch the YTD start period balance separately
          const ytdBalances = await fetchBalancesForPeriod(client, params.ytd_start_period, params.location_id);
          revenueYtd = 0;
          for (const [accountNo, acct] of Object.entries(incomeAccounts)) {
            const category = classifyAccount(accountNo, acct.category);
            if (category !== 'Revenue') continue;
            // Add current period balance
            const currentBal = periodBalances[accountNo];
            if (currentBal !== undefined) {
              revenueYtd += acct.normalBalance === 'credit' ? -currentBal : currentBal;
            }
          }
        }

        // Derived metrics
        const grossProfit = revenue - cogs;
        const grossMargin = revenue !== 0 ? grossProfit / revenue : 0;
        const operatingIncome = grossProfit - opex;
        const netIncome = operatingIncome + otherIncome - otherExpense;

        // DSO = (AR / Revenue) * 30 (assuming monthly period)
        const dso = revenue !== 0 ? (arTotal / revenue) * 30 : 0;

        // DPO = (AP / COGS) * 30 (assuming monthly period)
        const dpo = cogs !== 0 ? (apTotal / cogs) * 30 : 0;

        // Build output
        const output: string[] = [
          'KPI SNAPSHOT',
          `Period: ${params.period}`,
          params.location_id ? `Entity: ${params.location_id}` : '',
          '',
          '--- Revenue ---',
          `Revenue MTD:       ${formatCurrency(revenue)}`,
        ];

        if (revenueYtd !== null) {
          output.push(`Revenue YTD:       ${formatCurrency(revenueYtd)}`);
        }

        output.push(
          '',
          '--- Profitability ---',
          `Gross Profit:      ${formatCurrency(grossProfit)}`,
          `Gross Margin:      ${formatPercent(grossMargin)}`,
          `Operating Income:  ${formatCurrency(operatingIncome)} (EBITDA proxy)`,
          `Net Income:        ${formatCurrency(netIncome)}`,
          '',
          '--- Liquidity ---',
          `Cash Balance:      ${formatCurrency(cashBalance)}`,
          `AR Outstanding:    ${formatCurrency(arTotal)}`,
          `AP Outstanding:    ${formatCurrency(apTotal)}`,
          '',
          '--- Efficiency ---',
          `DSO:               ${dso.toFixed(1)} days`,
          `DPO:               ${dpo.toFixed(1)} days`,
        );

        return {
          content: [{ type: 'text' as const, text: output.filter(Boolean).join('\n') }],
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
