import { readFileSync } from 'node:fs';

export type ReportCategory =
  | 'Revenue'
  | 'Cost of Goods Sold'
  | 'Operating Expenses'
  | 'Other Income'
  | 'Other Expense'
  | 'Current Assets'
  | 'Fixed Assets'
  | 'Other Assets'
  | 'Current Liabilities'
  | 'Long-term Liabilities'
  | 'Equity'
  | 'Unknown';

export type StatementSection = 'income_statement' | 'balance_sheet';

interface AccountMapEntry {
  category: ReportCategory;
  rangeStart: number;
  rangeEnd: number;
}

// Default account number ranges (common chart of accounts conventions)
const DEFAULT_RANGES: AccountMapEntry[] = [
  // Balance Sheet
  { category: 'Current Assets', rangeStart: 1000, rangeEnd: 1499 },
  { category: 'Fixed Assets', rangeStart: 1500, rangeEnd: 1899 },
  { category: 'Other Assets', rangeStart: 1900, rangeEnd: 1999 },
  { category: 'Current Liabilities', rangeStart: 2000, rangeEnd: 2499 },
  { category: 'Long-term Liabilities', rangeStart: 2500, rangeEnd: 2999 },
  { category: 'Equity', rangeStart: 3000, rangeEnd: 3999 },
  // Income Statement
  { category: 'Revenue', rangeStart: 4000, rangeEnd: 4999 },
  { category: 'Cost of Goods Sold', rangeStart: 5000, rangeEnd: 5999 },
  { category: 'Operating Expenses', rangeStart: 6000, rangeEnd: 7999 },
  { category: 'Other Income', rangeStart: 8000, rangeEnd: 8499 },
  { category: 'Other Expense', rangeStart: 8500, rangeEnd: 9999 },
];

// Map Intacct CATEGORY field values to our report categories
const CATEGORY_MAP: Record<string, ReportCategory> = {
  'Revenue': 'Revenue',
  'Income': 'Revenue',
  'Sales': 'Revenue',
  'Cost of Sales': 'Cost of Goods Sold',
  'Cost of Goods Sold': 'Cost of Goods Sold',
  'COGS': 'Cost of Goods Sold',
  'Expense': 'Operating Expenses',
  'Operating Expense': 'Operating Expenses',
  'Operating Expenses': 'Operating Expenses',
  'Other Income': 'Other Income',
  'Other Expense': 'Other Expense',
  'Other Income and Expense': 'Other Income',
  'Cash': 'Current Assets',
  'Accounts Receivable': 'Current Assets',
  'Current Assets': 'Current Assets',
  'Inventory': 'Current Assets',
  'Fixed Assets': 'Fixed Assets',
  'Property and Equipment': 'Fixed Assets',
  'Other Assets': 'Other Assets',
  'Accounts Payable': 'Current Liabilities',
  'Current Liabilities': 'Current Liabilities',
  'Long Term Liabilities': 'Long-term Liabilities',
  'Long-term Liabilities': 'Long-term Liabilities',
  'Equity': 'Equity',
  'Stockholders Equity': 'Equity',
  'Retained Earnings': 'Equity',
};

let customMap: Map<string, ReportCategory> | null = null;

function loadCustomMap(): Map<string, ReportCategory> | null {
  const path = process.env.INTACCT_ACCOUNT_MAP_PATH;
  if (!path) return null;
  try {
    const data = JSON.parse(readFileSync(path, 'utf-8'));
    const map = new Map<string, ReportCategory>();
    for (const [accountNo, category] of Object.entries(data)) {
      map.set(accountNo, category as ReportCategory);
    }
    return map;
  } catch {
    return null;
  }
}

export function classifyAccount(
  accountNo: string,
  category?: string
): ReportCategory {
  // 1. Check custom map first
  if (customMap === null && process.env.INTACCT_ACCOUNT_MAP_PATH) {
    customMap = loadCustomMap();
  }
  if (customMap?.has(accountNo)) {
    return customMap.get(accountNo)!;
  }

  // 2. Try CATEGORY field auto-detect
  if (category) {
    const normalized = category.trim();
    for (const [key, value] of Object.entries(CATEGORY_MAP)) {
      if (normalized.toLowerCase() === key.toLowerCase()) {
        return value;
      }
    }
  }

  // 3. Fall back to account number ranges
  const num = parseInt(accountNo.replace(/\D/g, ''), 10);
  if (!isNaN(num)) {
    for (const range of DEFAULT_RANGES) {
      if (num >= range.rangeStart && num <= range.rangeEnd) {
        return range.category;
      }
    }
  }

  return 'Unknown';
}

export function isIncomeStatementCategory(category: ReportCategory): boolean {
  return [
    'Revenue',
    'Cost of Goods Sold',
    'Operating Expenses',
    'Other Income',
    'Other Expense',
  ].includes(category);
}

export function isBalanceSheetCategory(category: ReportCategory): boolean {
  return [
    'Current Assets',
    'Fixed Assets',
    'Other Assets',
    'Current Liabilities',
    'Long-term Liabilities',
    'Equity',
  ].includes(category);
}
