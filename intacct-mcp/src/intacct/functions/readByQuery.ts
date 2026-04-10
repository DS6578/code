import type { IntacctFunctionCall } from '../envelope.js';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ReadByQueryParams {
  object: string;
  fields?: string;
  query?: string;
  pageSize?: number;
}

export function buildReadByQuery(
  params: ReadByQueryParams,
  controlId?: string
): IntacctFunctionCall {
  const fields = params.fields ?? '*';
  const query = params.query ?? '';
  const pageSize = params.pageSize ?? 1000;

  return {
    controlId: controlId ?? `readByQuery-${params.object}-${Date.now()}`,
    body: `<readByQuery>
      <object>${escapeXml(params.object)}</object>
      <fields>${escapeXml(fields)}</fields>
      <query>${escapeXml(query)}</query>
      <pagesize>${pageSize}</pagesize>
    </readByQuery>`,
  };
}

export function buildReadMore(
  resultId: string,
  controlId?: string
): IntacctFunctionCall {
  return {
    controlId: controlId ?? `readMore-${Date.now()}`,
    body: `<readMore><resultId>${escapeXml(resultId)}</resultId></readMore>`,
  };
}
