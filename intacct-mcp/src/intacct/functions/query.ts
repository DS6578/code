import type { IntacctFunctionCall } from '../envelope.js';

export interface QueryFilter {
  field: string;
  operator:
    | 'equalto'
    | 'notequalto'
    | 'lessthan'
    | 'lessthanorequalto'
    | 'greaterthan'
    | 'greaterthanorequalto'
    | 'between'
    | 'like'
    | 'notlike'
    | 'in'
    | 'notin'
    | 'isnull'
    | 'isnotnull';
  value?: string;
  value2?: string; // for 'between'
  values?: string[]; // for 'in' / 'notin'
}

export interface QueryParams {
  object: string;
  fields?: string[];
  filters?: QueryFilter[];
  orderBy?: { field: string; direction?: 'asc' | 'desc' };
  pageSize?: number;
  offset?: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFilterXml(filter: QueryFilter): string {
  const field = `<field>${escapeXml(filter.field)}</field>`;

  switch (filter.operator) {
    case 'isnull':
      return `<isnull>${field}</isnull>`;
    case 'isnotnull':
      return `<isnotnull>${field}</isnotnull>`;
    case 'between':
      return `<between>${field}<value>${escapeXml(filter.value ?? '')}</value><value>${escapeXml(filter.value2 ?? '')}</value></between>`;
    case 'in':
    case 'notin': {
      const vals = (filter.values ?? []).map((v) => `<value>${escapeXml(v)}</value>`).join('');
      return `<${filter.operator}>${field}${vals}</${filter.operator}>`;
    }
    default:
      return `<${filter.operator}>${field}<value>${escapeXml(filter.value ?? '')}</value></${filter.operator}>`;
  }
}

function buildFiltersXml(filters: QueryFilter[]): string {
  if (filters.length === 0) return '';
  if (filters.length === 1) {
    return `<filter>${buildFilterXml(filters[0])}</filter>`;
  }
  const inner = filters.map(buildFilterXml).join('');
  return `<filter><and>${inner}</and></filter>`;
}

export function buildQuery(params: QueryParams, controlId?: string): IntacctFunctionCall {
  const fields = params.fields?.length
    ? params.fields.map((f) => `<field>${escapeXml(f)}</field>`).join('')
    : '<field>*</field>';

  const filterXml = params.filters?.length
    ? buildFiltersXml(params.filters)
    : '';

  let orderByXml = '';
  if (params.orderBy) {
    const dir = params.orderBy.direction === 'desc' ? '<descending/>' : '<ascending/>';
    orderByXml = `<orderby><order><field>${escapeXml(params.orderBy.field)}</field>${dir}</order></orderby>`;
  }

  const pageSize = params.pageSize ?? 1000;
  const offset = params.offset ?? 0;

  return {
    controlId: controlId ?? `query-${params.object}-${Date.now()}`,
    body: `<query>
      <object>${escapeXml(params.object)}</object>
      <select>${fields}</select>
      ${filterXml}
      ${orderByXml}
      <pagesize>${pageSize}</pagesize>
      <offset>${offset}</offset>
    </query>`,
  };
}
