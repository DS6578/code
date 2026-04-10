import { XMLParser } from 'fast-xml-parser';

const ARRAY_FIELDS = new Set([
  'result',
  'error',
  'GLACCOUNT',
  'GLENTRY',
  'GLBATCH',
  'GLACCOUNTBALANCE',
  'ARINVOICE',
  'APBILL',
  'VENDOR',
  'CUSTOMER',
  'REPORTINGPERIOD',
  'DEPARTMENT',
  'LOCATION',
  'CLASS',
  'ITEM',
  'PROJECT',
  'EMPLOYEE',
  'trialbalance',
  'account',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (name) => ARRAY_FIELDS.has(name),
  trimValues: true,
  parseTagValue: false, // Keep all values as strings
  numberParseOptions: { leadingZeros: false, hex: false },
});

export interface IntacctResult {
  status: string;
  function: string;
  controlId: string;
  data?: {
    listType?: string;
    totalCount?: number;
    count?: number;
    numRemaining?: number;
    resultId?: string;
    records: Record<string, unknown>[];
  };
  rawData?: unknown;
  errors?: IntacctError[];
}

export interface IntacctError {
  errorNo: string;
  description: string;
  description2: string;
  correction: string;
}

export class IntacctApiError extends Error {
  constructor(
    message: string,
    public readonly errors: IntacctError[],
    public readonly level: 'control' | 'operation' | 'function'
  ) {
    super(message);
    this.name = 'IntacctApiError';
  }
}

export interface ParsedSession {
  sessionId: string;
  endpoint: string;
}

function extractErrors(errormessage: unknown): IntacctError[] {
  if (!errormessage) return [];
  const msg = errormessage as Record<string, unknown>;
  let errors = msg.error;
  if (!errors) return [];
  if (!Array.isArray(errors)) errors = [errors];
  return (errors as Record<string, unknown>[]).map((e) => ({
    errorNo: String(e.errorno ?? ''),
    description: String(e.description ?? ''),
    description2: String(e.description2 ?? ''),
    correction: String(e.correction ?? ''),
  }));
}

export function parseResponse(xml: string): IntacctResult[] {
  const parsed = parser.parse(xml);
  const response = parsed.response;
  if (!response) {
    throw new IntacctApiError('Invalid response: no <response> element', [], 'control');
  }

  const control = response.control;
  if (control && control.status === 'failure') {
    const errors = extractErrors(control.errormessage);
    throw new IntacctApiError(
      `Control-level failure: ${errors.map((e) => e.description2 || e.description).join('; ')}`,
      errors,
      'control'
    );
  }

  const operation = response.operation;
  if (!operation) {
    throw new IntacctApiError('Invalid response: no <operation> element', [], 'control');
  }

  if (operation.authentication?.status === 'failure') {
    const errors = extractErrors(operation.errormessage);
    throw new IntacctApiError(
      `Authentication failure: ${errors.map((e) => e.description2 || e.description).join('; ')}`,
      errors,
      'operation'
    );
  }

  let results = operation.result;
  if (!results) return [];
  if (!Array.isArray(results)) results = [results];

  return (results as Record<string, unknown>[]).map((r): IntacctResult => {
    const status = String(r.status ?? '');
    const funcName = String(r.function ?? '');
    const controlId = String(r.controlid ?? '');

    if (status === 'failure') {
      const errors = extractErrors(r.errormessage);
      return { status, function: funcName, controlId, errors };
    }

    const data = r.data as Record<string, unknown> | undefined;
    let parsedData: IntacctResult['data'] = undefined;

    if (data) {
      const listType = String(data['@_listtype'] ?? data.listtype ?? '');
      const totalCount = Number(data['@_totalcount'] ?? data.totalcount ?? 0);
      const count = Number(data['@_count'] ?? data.count ?? 0);
      const numRemaining = Number(data['@_numremaining'] ?? data.numremaining ?? 0);
      const resultId = data['@_resultId'] ?? data.resultId;

      // Extract records - the actual data is under a key matching the listType
      let records: Record<string, unknown>[] = [];
      if (listType && data[listType]) {
        const items = data[listType];
        records = Array.isArray(items) ? items as Record<string, unknown>[] : [items as Record<string, unknown>];
      } else {
        // For functions like get_trialbalance, records may be under different keys
        const knownMeta = new Set(['@_listtype', '@_totalcount', '@_count', '@_numremaining', '@_resultId', 'listtype', 'totalcount', 'count', 'numremaining', 'resultId']);
        for (const [key, val] of Object.entries(data)) {
          if (!knownMeta.has(key) && val != null) {
            if (Array.isArray(val)) {
              records = val as Record<string, unknown>[];
            } else if (typeof val === 'object') {
              records = [val as Record<string, unknown>];
            }
            break;
          }
        }
      }

      parsedData = {
        listType,
        totalCount,
        count,
        numRemaining,
        resultId: resultId ? String(resultId) : undefined,
        records,
      };
    }

    return {
      status,
      function: funcName,
      controlId,
      data: parsedData,
      rawData: data,
    };
  });
}

export function parseSessionResponse(xml: string): ParsedSession {
  const results = parseResponse(xml);
  const result = results[0];
  if (!result || result.status !== 'success') {
    throw new IntacctApiError(
      'Failed to get API session',
      result?.errors ?? [],
      'function'
    );
  }

  const data = result.rawData as Record<string, unknown> | undefined;
  const api = data?.api as Record<string, unknown> | undefined;

  if (!api?.sessionid || !api?.endpoint) {
    throw new Error('Invalid session response: missing sessionid or endpoint');
  }

  return {
    sessionId: String(api.sessionid),
    endpoint: String(api.endpoint),
  };
}
