import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseResponse, parseSessionResponse, IntacctApiError } from '../src/intacct/parser.js';

const fixturesDir = join(import.meta.dirname, 'fixtures');

function readFixture(name: string): string {
  return readFileSync(join(fixturesDir, name), 'utf-8');
}

describe('parseResponse', () => {
  it('should parse a successful query response', () => {
    const xml = readFixture('queryResponse.xml');
    const results = parseResponse(xml);

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('success');
    expect(results[0].function).toBe('query');
    expect(results[0].data).toBeDefined();
    expect(results[0].data!.listType).toBe('GLACCOUNT');
    expect(results[0].data!.totalCount).toBe(3);
    expect(results[0].data!.count).toBe(3);
    expect(results[0].data!.numRemaining).toBe(0);
    expect(results[0].data!.records).toHaveLength(3);
  });

  it('should parse record fields correctly', () => {
    const xml = readFixture('queryResponse.xml');
    const results = parseResponse(xml);
    const records = results[0].data!.records;

    const cashAccount = records[0] as Record<string, string>;
    expect(cashAccount.ACCOUNTNO).toBe('1000');
    expect(cashAccount.TITLE).toBe('Cash');
    expect(cashAccount.ACCOUNTTYPE).toBe('balancesheet');

    const revenueAccount = records[1] as Record<string, string>;
    expect(revenueAccount.ACCOUNTNO).toBe('4000');
    expect(revenueAccount.TITLE).toBe('Revenue');
    expect(revenueAccount.ACCOUNTTYPE).toBe('incomestatement');
  });

  it('should parse error responses', () => {
    const xml = readFixture('errorResponse.xml');
    const results = parseResponse(xml);

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('failure');
    expect(results[0].errors).toBeDefined();
    expect(results[0].errors!).toHaveLength(1);
    expect(results[0].errors![0].errorNo).toBe('BL01001973');
    expect(results[0].errors![0].description2).toContain('INVALIDOBJECT');
  });

  it('should throw on control-level failure', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<response>
  <control>
    <status>failure</status>
    <senderid>bad</senderid>
    <controlid>test</controlid>
    <errormessage>
      <error>
        <errorno>XL03000006</errorno>
        <description>Invalid sender</description>
        <description2>Sender ID is not valid</description2>
        <correction>Check sender credentials</correction>
      </error>
    </errormessage>
  </control>
</response>`;

    expect(() => parseResponse(xml)).toThrow(IntacctApiError);
    try {
      parseResponse(xml);
    } catch (err) {
      const apiErr = err as IntacctApiError;
      expect(apiErr.level).toBe('control');
      expect(apiErr.errors).toHaveLength(1);
    }
  });

  it('should throw on auth failure', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<response>
  <control><status>success</status></control>
  <operation>
    <authentication>
      <status>failure</status>
      <errormessage>
        <error>
          <errorno>XL03000009</errorno>
          <description>Auth failed</description>
          <description2>Invalid credentials</description2>
          <correction>Check user credentials</correction>
        </error>
      </errormessage>
    </authentication>
  </operation>
</response>`;

    expect(() => parseResponse(xml)).toThrow(IntacctApiError);
    try {
      parseResponse(xml);
    } catch (err) {
      const apiErr = err as IntacctApiError;
      expect(apiErr.level).toBe('operation');
    }
  });
});

describe('parseSessionResponse', () => {
  it('should extract session ID and endpoint', () => {
    const xml = readFixture('sessionResponse.xml');
    const session = parseSessionResponse(xml);

    expect(session.sessionId).toBe('test-session-id-abc123');
    expect(session.endpoint).toBe('https://na1.intacct.com/ia/xml/xmlgw.phtml');
  });
});
