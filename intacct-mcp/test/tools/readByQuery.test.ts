import { describe, it, expect } from 'vitest';
import { buildReadByQuery, buildReadMore } from '../../src/intacct/functions/readByQuery.js';

describe('buildReadByQuery', () => {
  it('should build a basic readByQuery', () => {
    const fn = buildReadByQuery({
      object: 'GLACCOUNTBALANCE',
      query: "PERIOD = 'Month Ended March 2024'",
    });

    expect(fn.body).toContain('<readByQuery>');
    expect(fn.body).toContain('<object>GLACCOUNTBALANCE</object>');
    // Single quotes are escaped to &apos; by escapeXml
    expect(fn.body).toContain('PERIOD = ');
    expect(fn.body).toContain('Month Ended March 2024');
    expect(fn.body).toContain('<fields>*</fields>');
    expect(fn.body).toContain('<pagesize>1000</pagesize>');
  });

  it('should support custom fields and page size', () => {
    const fn = buildReadByQuery({
      object: 'GLACCOUNTBALANCE',
      fields: 'ACCOUNTNO,ENDBAL',
      query: "PERIOD = 'March 2024'",
      pageSize: 500,
    });

    expect(fn.body).toContain('<fields>ACCOUNTNO,ENDBAL</fields>');
    expect(fn.body).toContain('<pagesize>500</pagesize>');
  });

  it('should handle empty query', () => {
    const fn = buildReadByQuery({ object: 'GLACCOUNT' });

    expect(fn.body).toContain('<query></query>');
  });
});

describe('buildReadMore', () => {
  it('should build readMore with resultId', () => {
    const fn = buildReadMore('abc123resultId');

    expect(fn.body).toContain('<readMore>');
    expect(fn.body).toContain('<resultId>abc123resultId</resultId>');
  });
});
