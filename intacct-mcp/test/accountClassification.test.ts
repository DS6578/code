import { describe, it, expect } from 'vitest';
import { classifyAccount, isIncomeStatementCategory, isBalanceSheetCategory } from '../src/utils/accountClassification.js';

describe('classifyAccount', () => {
  describe('from CATEGORY field', () => {
    it('should classify Revenue category', () => {
      expect(classifyAccount('4000', 'Revenue')).toBe('Revenue');
    });

    it('should classify Cost of Goods Sold', () => {
      expect(classifyAccount('5000', 'Cost of Sales')).toBe('Cost of Goods Sold');
    });

    it('should classify Operating Expenses', () => {
      expect(classifyAccount('6000', 'Operating Expense')).toBe('Operating Expenses');
    });

    it('should classify Equity', () => {
      expect(classifyAccount('3000', 'Equity')).toBe('Equity');
    });

    it('should be case-insensitive', () => {
      expect(classifyAccount('4000', 'revenue')).toBe('Revenue');
      expect(classifyAccount('5000', 'COST OF GOODS SOLD')).toBe('Cost of Goods Sold');
    });
  });

  describe('from account number ranges', () => {
    it('should classify Current Assets (1000-1499)', () => {
      expect(classifyAccount('1000')).toBe('Current Assets');
      expect(classifyAccount('1200')).toBe('Current Assets');
    });

    it('should classify Fixed Assets (1500-1899)', () => {
      expect(classifyAccount('1500')).toBe('Fixed Assets');
      expect(classifyAccount('1800')).toBe('Fixed Assets');
    });

    it('should classify Current Liabilities (2000-2499)', () => {
      expect(classifyAccount('2000')).toBe('Current Liabilities');
    });

    it('should classify Revenue (4000-4999)', () => {
      expect(classifyAccount('4500')).toBe('Revenue');
    });

    it('should classify COGS (5000-5999)', () => {
      expect(classifyAccount('5100')).toBe('Cost of Goods Sold');
    });

    it('should classify Operating Expenses (6000-7999)', () => {
      expect(classifyAccount('6500')).toBe('Operating Expenses');
      expect(classifyAccount('7200')).toBe('Operating Expenses');
    });

    it('should return Unknown for unclassified', () => {
      expect(classifyAccount('9999999')).toBe('Unknown');
    });
  });

  describe('CATEGORY takes precedence over number range', () => {
    it('should use CATEGORY when available', () => {
      // Account 1000 would be "Current Assets" by number range,
      // but CATEGORY says Revenue
      expect(classifyAccount('1000', 'Revenue')).toBe('Revenue');
    });
  });
});

describe('isIncomeStatementCategory', () => {
  it('should return true for income statement categories', () => {
    expect(isIncomeStatementCategory('Revenue')).toBe(true);
    expect(isIncomeStatementCategory('Cost of Goods Sold')).toBe(true);
    expect(isIncomeStatementCategory('Operating Expenses')).toBe(true);
  });

  it('should return false for balance sheet categories', () => {
    expect(isIncomeStatementCategory('Current Assets')).toBe(false);
    expect(isIncomeStatementCategory('Equity')).toBe(false);
  });
});

describe('isBalanceSheetCategory', () => {
  it('should return true for balance sheet categories', () => {
    expect(isBalanceSheetCategory('Current Assets')).toBe(true);
    expect(isBalanceSheetCategory('Current Liabilities')).toBe(true);
    expect(isBalanceSheetCategory('Equity')).toBe(true);
  });

  it('should return false for income statement categories', () => {
    expect(isBalanceSheetCategory('Revenue')).toBe(false);
    expect(isBalanceSheetCategory('Operating Expenses')).toBe(false);
  });
});
