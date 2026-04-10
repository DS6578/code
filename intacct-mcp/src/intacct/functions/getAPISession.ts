import type { IntacctFunctionCall } from '../envelope.js';

export function buildGetAPISession(entityId?: string): IntacctFunctionCall {
  const body = entityId
    ? `<getAPISession><locationid>${entityId}</locationid></getAPISession>`
    : '<getAPISession/>';

  return {
    controlId: 'getAPISession',
    body,
  };
}
