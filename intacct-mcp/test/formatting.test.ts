import { describe, it, expect } from 'vitest';
import {
  formatCurrency,
  formatPercent,
  parseIntacctDate,
  daysBetween,
  getAgingBucket,
  toIntacctDate,
} from '../src/utils/formatting.js';

describe('formatCurrency', () => {
  it('should format positive amounts', () => {
    expect(formatCurrency(1234.56)).toBe('$1,234.56');
  });

  it('should format zero', () => {
    expect(formatCurrency(0)).toBe('$0.00');
  });

  it('should format negative amounts', () => {
    expect(formatCurrency(-500)).toBe('-$500.00');
  });
});

describe('formatPercent', () => {
  it('should format percentage', () => {
    expect(formatPercent(0.256)).toBe('25.6%');
  });

  it('should format zero', () => {
    expect(formatPercent(0)).toBe('0.0%');
  });
});

describe('parseIntacctDate', () => {
  it('should parse MM/DD/YYYY', () => {
    const d = parseIntacctDate('03/15/2024');
    expect(d).toBeInstanceOf(Date);
    expect(d!.getFullYear()).toBe(2024);
    expect(d!.getMonth()).toBe(2); // 0-indexed
    expect(d!.getDate()).toBe(15);
  });

  it('should parse YYYY-MM-DD', () => {
    const d = parseIntacctDate('2024-03-15');
    expect(d).toBeInstanceOf(Date);
    expect(d!.getFullYear()).toBe(2024);
    expect(d!.getMonth()).toBe(2);
    expect(d!.getDate()).toBe(15);
  });

  it('should return null for invalid input', () => {
    expect(parseIntacctDate('')).toBeNull();
    expect(parseIntacctDate('invalid')).toBeNull();
  });
});

describe('daysBetween', () => {
  it('should calculate days between dates', () => {
    const d1 = new Date(2024, 2, 1);
    const d2 = new Date(2024, 2, 31);
    expect(daysBetween(d1, d2)).toBe(30);
  });

  it('should return negative for reverse order', () => {
    const d1 = new Date(2024, 2, 31);
    const d2 = new Date(2024, 2, 1);
    expect(daysBetween(d1, d2)).toBe(-30);
  });
});

describe('getAgingBucket', () => {
  it('should return Current for non-past-due', () => {
    expect(getAgingBucket(0)).toBe('Current');
    expect(getAgingBucket(-5)).toBe('Current');
  });

  it('should return 1-30', () => {
    expect(getAgingBucket(1)).toBe('1-30');
    expect(getAgingBucket(30)).toBe('1-30');
  });

  it('should return 31-60', () => {
    expect(getAgingBucket(31)).toBe('31-60');
    expect(getAgingBucket(60)).toBe('31-60');
  });

  it('should return 61-90', () => {
    expect(getAgingBucket(61)).toBe('61-90');
    expect(getAgingBucket(90)).toBe('61-90');
  });

  it('should return 90+', () => {
    expect(getAgingBucket(91)).toBe('90+');
    expect(getAgingBucket(365)).toBe('90+');
  });
});

describe('toIntacctDate', () => {
  it('should convert ISO date to Intacct components', () => {
    const result = toIntacctDate('2024-03-15');
    expect(result).toEqual({ year: '2024', month: '03', day: '15' });
  });

  it('should convert MM/DD/YYYY to components', () => {
    const result = toIntacctDate('03/15/2024');
    expect(result).toEqual({ year: '2024', month: '03', day: '15' });
  });

  it('should return null for invalid', () => {
    expect(toIntacctDate('invalid')).toBeNull();
  });
});
