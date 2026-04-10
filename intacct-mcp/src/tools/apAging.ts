import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery, type QueryFilter } from '../intacct/functions/query.js';
import { formatCurrency, parseIntacctDate, daysBetween, getAgingBucket } from '../utils/formatting.js';

const InputSchema = z.object({
  as_of_date: z.string().optional().describe(
    'As-of date for aging calculation (MM/DD/YYYY or YYYY-MM-DD). Defaults to today.'
  ),
  vendor_name: z.string().optional().describe('Filter to a specific vendor'),
  detail: z.boolean().optional().default(false).describe(
    'If true, include bill-level detail. If false, show vendor summary only.'
  ),
});

interface AgingBuckets {
  current: number;
  days1_30: number;
  days31_60: number;
  days61_90: number;
  days90plus: number;
  total: number;
}

function emptyBuckets(): AgingBuckets {
  return { current: 0, days1_30: 0, days31_60: 0, days61_90: 0, days90plus: 0, total: 0 };
}

function addToBucket(buckets: AgingBuckets, bucket: string, amount: number): void {
  switch (bucket) {
    case 'Current': buckets.current += amount; break;
    case '1-30': buckets.days1_30 += amount; break;
    case '31-60': buckets.days31_60 += amount; break;
    case '61-90': buckets.days61_90 += amount; break;
    case '90+': buckets.days90plus += amount; break;
  }
  buckets.total += amount;
}

function formatBuckets(b: AgingBuckets): string {
  return `${formatCurrency(b.current)} | ${formatCurrency(b.days1_30)} | ${formatCurrency(b.days31_60)} | ${formatCurrency(b.days61_90)} | ${formatCurrency(b.days90plus)} | ${formatCurrency(b.total)}`;
}

export function registerApAging(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_get_ap_aging',
    'Return AP aging summary or detail. Shows outstanding payables bucketed by days past due (Current, 1-30, 31-60, 61-90, 90+).',
    InputSchema.shape,
    async (params) => {
      try {
        const asOfDate = params.as_of_date
          ? parseIntacctDate(params.as_of_date)
          : new Date();

        if (!asOfDate) {
          return {
            content: [{ type: 'text' as const, text: 'Error: Invalid date format. Use MM/DD/YYYY or YYYY-MM-DD.' }],
            isError: true,
          };
        }

        const filters: QueryFilter[] = [
          { field: 'TRX_TOTALDUE', operator: 'greaterthan', value: '0' },
        ];

        if (params.vendor_name) {
          filters.push({
            field: 'VENDORNAME',
            operator: 'like',
            value: `%${params.vendor_name}%`,
          });
        }

        const records = await client.queryAll(
          (offset, pageSize) =>
            buildQuery({
              object: 'APBILL',
              fields: [
                'RECORDNO', 'RECORDID', 'VENDORID', 'VENDORNAME',
                'WHENCREATED', 'WHENDUE', 'TRX_TOTALDUE', 'TRX_AMOUNT',
                'DESCRIPTION',
              ],
              filters,
              pageSize,
              offset,
            }),
          1000,
          10000
        );

        const vendorBuckets = new Map<string, AgingBuckets>();
        const detailLines: Array<{
          vendor: string;
          billNo: string;
          dueDate: string;
          outstanding: number;
          daysPastDue: number;
          bucket: string;
        }> = [];

        const totalBuckets = emptyBuckets();

        for (const r of records) {
          const rec = r as Record<string, string | number>;
          const vendor = String(rec.VENDORNAME ?? '');
          const dueDate = parseIntacctDate(String(rec.WHENDUE ?? ''));
          const outstanding = Number(rec.TRX_TOTALDUE ?? 0);

          if (outstanding <= 0) continue;

          const daysPastDue = dueDate ? daysBetween(dueDate, asOfDate) : 0;
          const bucket = getAgingBucket(daysPastDue);

          if (!vendorBuckets.has(vendor)) {
            vendorBuckets.set(vendor, emptyBuckets());
          }
          addToBucket(vendorBuckets.get(vendor)!, bucket, outstanding);
          addToBucket(totalBuckets, bucket, outstanding);

          if (params.detail) {
            detailLines.push({
              vendor,
              billNo: String(rec.RECORDID ?? rec.RECORDNO ?? ''),
              dueDate: String(rec.WHENDUE ?? ''),
              outstanding,
              daysPastDue,
              bucket,
            });
          }
        }

        const output: string[] = [
          'AP AGING REPORT',
          `As of: ${asOfDate.toLocaleDateString('en-US')}`,
          params.vendor_name ? `Vendor: ${params.vendor_name}` : '',
          '',
          'Vendor | Current | 1-30 | 31-60 | 61-90 | 90+ | Total',
          '--- | --- | --- | --- | --- | --- | ---',
        ].filter(Boolean);

        const sorted = [...vendorBuckets.entries()]
          .sort((a, b) => b[1].total - a[1].total);

        for (const [vendor, buckets] of sorted) {
          output.push(`${vendor} | ${formatBuckets(buckets)}`);
        }

        output.push('--- | --- | --- | --- | --- | --- | ---');
        output.push(`**TOTAL** | ${formatBuckets(totalBuckets)}`);

        if (params.detail && detailLines.length > 0) {
          output.push('');
          output.push('DETAIL');
          output.push('Vendor | Bill# | Due Date | Amount | Days Past Due | Bucket');
          output.push('--- | --- | --- | --- | --- | ---');
          for (const line of detailLines) {
            output.push(
              `${line.vendor} | ${line.billNo} | ${line.dueDate} | ${formatCurrency(line.outstanding)} | ${line.daysPastDue} | ${line.bucket}`
            );
          }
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
