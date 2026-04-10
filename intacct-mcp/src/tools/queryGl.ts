import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery, type QueryFilter } from '../intacct/functions/query.js';

const FilterSchema = z.object({
  field: z.string().describe('Field name to filter on'),
  operator: z.enum([
    'equalto', 'notequalto', 'lessthan', 'lessthanorequalto',
    'greaterthan', 'greaterthanorequalto', 'between',
    'like', 'notlike', 'in', 'notin', 'isnull', 'isnotnull',
  ]).describe('Filter operator'),
  value: z.string().optional().describe('Filter value'),
  value2: z.string().optional().describe('Second value for between operator'),
  values: z.array(z.string()).optional().describe('Array of values for in/notin operators'),
});

const InputSchema = z.object({
  filters: z.array(FilterSchema).optional().describe(
    'Filters to apply. Common fields: ACCOUNTNO, AMOUNT, TR_TYPE (1=debit, -1=credit), DEPARTMENT, LOCATION, BATCH_DATE, JOURNAL, DESCRIPTION'
  ),
  fields: z.array(z.string()).optional().describe(
    'Fields to return. Defaults to common GL fields if omitted.'
  ),
  order_by: z.object({
    field: z.string(),
    direction: z.enum(['asc', 'desc']).optional().default('asc'),
  }).optional().describe('Sort order'),
  limit: z.number().min(1).max(2000).optional().default(100)
    .describe('Maximum records to return (1-2000)'),
});

const DEFAULT_FIELDS = [
  'RECORDNO', 'ACCOUNTNO', 'AMOUNT', 'TR_TYPE',
  'DEPARTMENT', 'LOCATION', 'DESCRIPTION',
  'BATCH_DATE', 'JOURNAL', 'BATCHNO',
];

export function registerQueryGl(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_query_gl',
    'Query general ledger entries with filters for account, date range, department, location, and entity. Returns journal entry line items.',
    InputSchema.shape,
    async (params) => {
      try {
        const fields = params.fields ?? DEFAULT_FIELDS;
        const filters: QueryFilter[] = (params.filters ?? []).map((f) => ({
          field: f.field,
          operator: f.operator,
          value: f.value,
          value2: f.value2,
          values: f.values,
        }));

        const fn = buildQuery({
          object: 'GLENTRY',
          fields,
          filters,
          orderBy: params.order_by ? {
            field: params.order_by.field,
            direction: params.order_by.direction as 'asc' | 'desc',
          } : undefined,
          pageSize: params.limit,
        });

        const result = await client.executeOne(fn);

        if (result.status !== 'success') {
          return {
            content: [{
              type: 'text' as const,
              text: `Error querying GL entries: ${result.errors?.map((e) => e.description2 || e.description).join('; ') ?? 'Unknown error'}`,
            }],
            isError: true,
          };
        }

        const records = result.data?.records ?? [];
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              count: records.length,
              totalCount: result.data?.totalCount ?? records.length,
              numRemaining: result.data?.numRemaining ?? 0,
              entries: records,
            }, null, 2),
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
