import { describe, it, expect, vi } from 'vitest';
import { buildGetTrialBalance } from '../../src/intacct/functions/getTrialBalance.js';

describe('buildGetTrialBalance', () => {
  it('should build with reporting period name', () => {
    const fn = buildGetTrialBalance({
      reportingPeriodName: 'Month Ended March 2024',
    });

    expect(fn.body).toContain('<get_trialbalance>');
    expect(fn.body).toContain('<reportingperiodname>Month Ended March 2024</reportingperiodname>');
    expect(fn.body).toContain('<showzerobalances>false</showzerobalances>');
  });

  it('should build with date range', () => {
    const fn = buildGetTrialBalance({
      startDate: { year: '2024', month: '03', day: '01' },
      endDate: { year: '2024', month: '03', day: '31' },
    });

    expect(fn.body).toContain('<startdate>');
    expect(fn.body).toContain('<year>2024</year>');
    expect(fn.body).toContain('<month>03</month>');
    expect(fn.body).toContain('<enddate>');
  });

  it('should include location and department', () => {
    const fn = buildGetTrialBalance({
      reportingPeriodName: 'March 2024',
      locationId: 'US-100',
      departmentId: 'SALES',
    });

    expect(fn.body).toContain('<locationid>US-100</locationid>');
    expect(fn.body).toContain('<departmentid>SALES</departmentid>');
  });

  it('should show zero balances when requested', () => {
    const fn = buildGetTrialBalance({
      reportingPeriodName: 'March 2024',
      showZeroBalances: true,
    });

    expect(fn.body).toContain('<showzerobalances>true</showzerobalances>');
  });

  it('should throw when neither period nor dates provided', () => {
    expect(() => buildGetTrialBalance({})).toThrow(
      'Either reportingPeriodName or startDate/endDate is required'
    );
  });
});
