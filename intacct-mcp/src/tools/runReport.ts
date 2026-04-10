import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { IntacctClient } from '../intacct/client.js';
import { buildQuery, type QueryFilter } from '../intacct/functions/query.js';

const ALLOWED_OBJECTS = [
  'GLACCOUNT', 'GLENTRY', 'GLBATCH', 'GLACCOUNTBALANCE',
  'ARINVOICE', 'APBILL', 'VENDOR', 'CUSTOMER',
  'REPORTINGPERIOD', 'DEPARTMENT', 'LOCATION',
  'CLASS', 'ITEM', 'PROJECT', 'EMPLOYEE',
];

const FilterSchema = z.object({
  field: z.string(),
  operator: z.enum([
    'equalto', 'notequalto', 'lessthan', 'lessthanorequalto',
    'greaterthan', 'greaterthanorequalto', 'between',
    'like', 'notlike', 'in', 'notin', 'isnull', 'isnotnull',
  ]),
  value: z.string().optional(),
  value2: z.string().optional(),
  values: z.array(z.string()).optional(),
});

const InputSchema = z.object({
  object: z.string().describe(
    `Intacct object to query. Allowed: ${ALLOWED_OBJECTS.join(', ')}`
  ),
  fields: z.array(z.string()).optional().describe('Fields to select. Omit for all fields.'),
  filters: z.array(FilterSchema).optional().describe('Query filters'),
  order_by: z.object({
    field: z.string(),
    direction: z.enum(['asc', 'desc']).optional().default('asc'),
  }).optional(),
  limit: z.number().min(1).max(2000).optional().default(100),
});

export function registerRunReport(server: McpServer, client: IntacctClient): void {
  server.tool(
    'intacct_run_report',
    'Execute a flexible query against any supported Sage Intacct object. Use for ad-hoc data retrieval when specialized tools do not cover the use case.',
    InputSchema.shape,
    async (params) => {
      try {
        if (!ALLOWED_OBJECTS.includes(params.object)) {
          return {
            content: [{
              type: 'text' as const,
              text: `Invalid object: "${params.object}". Allowed objects: ${ALLOWED_OBJECTS.join(', ')}`,
            }],
            isError: true,
          };
        }

        const filters: QueryFilter[] = (params.filters ?? []).map((f) => ({
          field: f.field,
          operator: f.operator,
          value: f.value,
          value2: f.value2,
          values: f.values,
        }));

        const fn = buildQuery({
          object: params.object,
          fields: params.fields,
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
              text: `Error: ${result.errors?.map((e) => e.description2 || e.description).join('; ') ?? 'Unknown error'}`,
            }],
            isError: true,
          };
        }

        const records = result.data?.records ?? [];
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              object: params.object,
              count: records.length,
              totalCount: result.data?.totalCount ?? records.length,
              numRemaining: result.data?.numRemaining ?? 0,
              records,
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
