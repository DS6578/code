import type { IntacctFunctionCall } from '../envelope.js';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface TrialBalanceParams {
  reportingPeriodName?: string;
  startDate?: { year: string; month: string; day: string };
  endDate?: { year: string; month: string; day: string };
  locationId?: string;
  departmentId?: string;
  showZeroBalances?: boolean;
}

export function buildGetTrialBalance(
  params: TrialBalanceParams,
  controlId?: string
): IntacctFunctionCall {
  let dateXml: string;
  if (params.reportingPeriodName) {
    dateXml = `<reportingperiodname>${escapeXml(params.reportingPeriodName)}</reportingperiodname>`;
  } else if (params.startDate && params.endDate) {
    dateXml = `<startdate>
        <year>${escapeXml(params.startDate.year)}</year>
        <month>${escapeXml(params.startDate.month)}</month>
        <day>${escapeXml(params.startDate.day)}</day>
      </startdate>
      <enddate>
        <year>${escapeXml(params.endDate.year)}</year>
        <month>${escapeXml(params.endDate.month)}</month>
        <day>${escapeXml(params.endDate.day)}</day>
      </enddate>`;
  } else {
    throw new Error('Either reportingPeriodName or startDate/endDate is required');
  }

  const locationXml = params.locationId
    ? `<locationid>${escapeXml(params.locationId)}</locationid>`
    : '';

  const deptXml = params.departmentId
    ? `<departmentid>${escapeXml(params.departmentId)}</departmentid>`
    : '';

  const zeroXml = `<showzerobalances>${params.showZeroBalances ? 'true' : 'false'}</showzerobalances>`;

  return {
    controlId: controlId ?? `trialbalance-${Date.now()}`,
    body: `<get_trialbalance>
      ${dateXml}
      ${locationXml}
      ${deptXml}
      ${zeroXml}
    </get_trialbalance>`,
  };
}
