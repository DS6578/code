import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildGetTrialBalance } from '../intacct/functions/getTrialBalance.js';
import { toIntacctDate } from '../utils/formatting.js';

const InputSchema = z.object({
  reporting_period: z.string().optional().describe(
    'Named reporting period, e.g. "Month Ended March 2026". Provide this OR start_date/end_date.'
  ),
  start_date: z.string().optional().describe(
    'Start date (MM/DD/YYYY or YYYY-MM-DD). Required if no reporting_period.'
  ),
  end_date: z.string().optional().describe(
    'End date (MM/DD/YYYY or YYYY-MM-DD). Required if start_date is provided.'
  ),
  location_id: z.string().optional().describe('Entity/location filter'),
  department_id: z.string().optional().describe('Department filter'),
  show_zero_balances: z.boolean().optional().default(false),
});

export function registerTrialBalance(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_get_trial_balance',
    'Return trial balance for a given period and optional entity. Shows all accounts with their debit and credit balances.',
    InputSchema.shape,
    async (params) => {
      try {
        if (!params.reporting_period && !params.start_date) {
          return {
            content: [{
              type: 'text' as const,
              text: 'Error: Either reporting_period or start_date/end_date is required.',
            }],
            isError: true,
          };
        }

        if (params.start_date && !params.end_date) {
          return {
            content: [{
              type: 'text' as const,
              text: 'Error: end_date is required when start_date is provided.',
            }],
            isError: true,
          };
        }

        let startDate, endDate;
        if (params.start_date && params.end_date) {
          startDate = toIntacctDate(params.start_date);
          endDate = toIntacctDate(params.end_date);
          if (!startDate || !endDate) {
            return {
              content: [{
                type: 'text' as const,
                text: 'Error: Invalid date format. Use MM/DD/YYYY or YYYY-MM-DD.',
              }],
              isError: true,
            };
          }
        }

        const fn = buildGetTrialBalance({
          reportingPeriodName: params.reporting_period,
          startDate,
          endDate,
          locationId: params.location_id,
          departmentId: params.department_id,
          showZeroBalances: params.show_zero_balances,
        });

        const result = await client.executeOne(fn);

        if (result.status !== 'success') {
          return {
            content: [{
              type: 'text' as const,
              text: `Error: ${result.errors?.map((e) => e.description2 || e.description).join('; ') ?? 'Unknown error'}`,
            }],
            isError: true,
          };
        }

        const records = result.data?.records ?? [];
        const lines: string[] = [
          'TRIAL BALANCE',
          `Period: ${params.reporting_period ?? `${params.start_date} to ${params.end_date}`}`,
          params.location_id ? `Entity: ${params.location_id}` : '',
          '',
          'Account No | Title | Debit | Credit',
          '--- | --- | --- | ---',
        ].filter(Boolean);

        let totalDebit = 0;
        let totalCredit = 0;

        for (const record of records) {
          const r = record as Record<string, string | number>;
          const accountNo = String(r.ACCOUNTNO ?? r.accountno ?? '');
          const title = String(r.TITLE ?? r.title ?? r.ACCOUNTTITLE ?? '');
          const debit = Number(r.TOTDEBIT ?? r.totdebit ?? r.debit ?? 0);
          const credit = Number(r.TOTCREDIT ?? r.totcredit ?? r.credit ?? 0);

          totalDebit += debit;
          totalCredit += credit;

          lines.push(
            `${accountNo} | ${title} | ${debit.toFixed(2)} | ${credit.toFixed(2)}`
          );
        }

        lines.push('--- | --- | --- | ---');
        lines.push(`TOTALS | | ${totalDebit.toFixed(2)} | ${totalCredit.toFixed(2)}`);

        return {
          content: [{
            type: 'text' as const,
            text: lines.join('\n'),
          }],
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
