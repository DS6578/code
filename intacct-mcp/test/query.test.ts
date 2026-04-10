import { describe, it, expect } from 'vitest';
import { buildQuery } from '../src/intacct/functions/query.js';

describe('buildQuery', () => {
  it('should build a basic query', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      fields: ['ACCOUNTNO', 'TITLE'],
    });

    expect(fn.body).toContain('<object>GLACCOUNT</object>');
    expect(fn.body).toContain('<field>ACCOUNTNO</field>');
    expect(fn.body).toContain('<field>TITLE</field>');
    expect(fn.body).toContain('<pagesize>1000</pagesize>');
    expect(fn.body).toContain('<offset>0</offset>');
  });

  it('should build a query with equalto filter', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      fields: ['ACCOUNTNO'],
      filters: [
        { field: 'STATUS', operator: 'equalto', value: 'active' },
      ],
    });

    expect(fn.body).toContain('<filter>');
    expect(fn.body).toContain('<equalto>');
    expect(fn.body).toContain('<field>STATUS</field>');
    expect(fn.body).toContain('<value>active</value>');
  });

  it('should build a query with multiple filters (AND)', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      filters: [
        { field: 'ACCOUNTTYPE', operator: 'equalto', value: 'incomestatement' },
        { field: 'STATUS', operator: 'equalto', value: 'active' },
      ],
    });

    expect(fn.body).toContain('<and>');
    expect(fn.body).toContain('<equalto>');
  });

  it('should build a query with between filter', () => {
    const fn = buildQuery({
      object: 'GLENTRY',
      filters: [
        { field: 'AMOUNT', operator: 'between', value: '100', value2: '500' },
      ],
    });

    expect(fn.body).toContain('<between>');
    expect(fn.body).toContain('<value>100</value>');
    expect(fn.body).toContain('<value>500</value>');
  });

  it('should build a query with in filter', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      filters: [
        { field: 'ACCOUNTNO', operator: 'in', values: ['1000', '2000', '3000'] },
      ],
    });

    expect(fn.body).toContain('<in>');
    expect(fn.body).toContain('<value>1000</value>');
    expect(fn.body).toContain('<value>2000</value>');
    expect(fn.body).toContain('<value>3000</value>');
  });

  it('should build a query with isnull filter', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      filters: [
        { field: 'CATEGORY', operator: 'isnull' },
      ],
    });

    expect(fn.body).toContain('<isnull>');
    expect(fn.body).toContain('<field>CATEGORY</field>');
  });

  it('should build a query with orderby', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      orderBy: { field: 'ACCOUNTNO', direction: 'asc' },
    });

    expect(fn.body).toContain('<orderby>');
    expect(fn.body).toContain('<field>ACCOUNTNO</field>');
    expect(fn.body).toContain('<ascending/>');
  });

  it('should handle custom pageSize and offset', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      pageSize: 500,
      offset: 100,
    });

    expect(fn.body).toContain('<pagesize>500</pagesize>');
    expect(fn.body).toContain('<offset>100</offset>');
  });

  it('should escape XML special characters in values', () => {
    const fn = buildQuery({
      object: 'GLACCOUNT',
      filters: [
        { field: 'TITLE', operator: 'like', value: 'A&B <Corp>' },
      ],
    });

    expect(fn.body).toContain('A&amp;B &lt;Corp&gt;');
  });
});
