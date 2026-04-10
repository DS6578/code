# Intacct MCP Server

A Model Context Protocol (MCP) server that exposes Sage Intacct financial
reporting and KPI queries as tools callable from Claude.

## Features

- **8 financial tools** for GL queries, trial balance, P&L, balance sheet,
  AR/AP aging, and KPI snapshots
- Read-only access to Sage Intacct data via XML Web Services API
- Automatic session management with lazy initialization and refresh
- Structured audit logging (JSONL) of all API calls
- Input validation with Zod schemas

## Prerequisites

- Node.js 20+
- Sage Intacct Web Services credentials:
  - Sender ID and password (from Intacct Marketplace registration)
  - Company ID, User ID, and password (Web Services user)

## Installation

```bash
cd intacct-mcp
npm install
npm run build
```

## Configuration

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Required environment variables:

| Variable | Description |
|----------|-------------|
| `INTACCT_SENDER_ID` | Web Services sender ID |
| `INTACCT_SENDER_PASSWORD` | Web Services sender password |
| `INTACCT_COMPANY_ID` | Sage Intacct company ID |
| `INTACCT_USER_ID` | Web Services user ID |
| `INTACCT_USER_PASSWORD` | Web Services user password |

Optional:

| Variable | Default | Description |
|----------|---------|-------------|
| `INTACCT_ENTITY_ID` | — | Default entity/location for multi-entity companies |
| `INTACCT_SESSION_TIMEOUT` | `1200` | Session timeout in seconds |
| `LOG_LEVEL` | `info` | Logging level (debug, info, warn, error) |
| `INTACCT_ACCOUNT_MAP_PATH` | — | Path to JSON account classification map |

## Claude Desktop Configuration

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "intacct": {
      "command": "node",
      "args": ["/path/to/intacct-mcp/build/index.js"],
      "env": {
        "INTACCT_SENDER_ID": "your-sender-id",
        "INTACCT_SENDER_PASSWORD": "your-sender-password",
        "INTACCT_COMPANY_ID": "your-company-id",
        "INTACCT_USER_ID": "your-user-id",
        "INTACCT_USER_PASSWORD": "your-user-password"
      }
    }
  }
}
```

## Available Tools

### `intacct_query_gl`
Query general ledger entries with filters for account, date range, department,
location, and entity.

### `intacct_run_report`
Execute a flexible query against any supported Sage Intacct object (GLACCOUNT,
GLENTRY, ARINVOICE, APBILL, VENDOR, CUSTOMER, etc.).

### `intacct_get_trial_balance`
Return trial balance for a given period and optional entity. Supports both
named reporting periods and date ranges.

### `intacct_get_pnl`
Return income statement data for a period, grouped by Revenue, COGS, Operating
Expenses, and Other. Supports optional comparison period with variance analysis.

### `intacct_get_balance_sheet`
Return balance sheet as of a given period, grouped into Assets, Liabilities,
and Equity with subtotals and balance check.

### `intacct_get_ar_aging`
Return AR aging summary or detail, bucketed by days past due (Current, 1-30,
31-60, 61-90, 90+).

### `intacct_get_ap_aging`
Return AP aging summary or detail, bucketed by days past due.

### `intacct_kpi_snapshot`
Return a predefined KPI bundle: Revenue MTD/YTD, Gross Margin, Operating
Income (EBITDA proxy), Cash Balance, DSO, and DPO.

## Account Classification

The P&L, Balance Sheet, and KPI tools need to classify GL accounts into
reporting categories (Revenue, COGS, Assets, Liabilities, etc.). Classification
uses this priority:

1. **Custom map file** (if `INTACCT_ACCOUNT_MAP_PATH` is set) — JSON file
   mapping account numbers to categories
2. **CATEGORY field** from Intacct's GLACCOUNT object (auto-detected)
3. **Account number ranges** (default fallback):
   - 1000-1499: Current Assets
   - 1500-1899: Fixed Assets
   - 1900-1999: Other Assets
   - 2000-2499: Current Liabilities
   - 2500-2999: Long-term Liabilities
   - 3000-3999: Equity
   - 4000-4999: Revenue
   - 5000-5999: Cost of Goods Sold
   - 6000-7999: Operating Expenses
   - 8000-8499: Other Income
   - 8500-9999: Other Expense

## Audit Logging

All Intacct API calls are logged to `logs/intacct-calls.jsonl` with:
- Function name and object
- Timestamp and duration
- Success/failure status
- Error messages (if any)

Credentials and response bodies containing PHI/PII are never logged.

## Development

```bash
npm run dev     # Run with tsx (no build needed)
npm run build   # Compile TypeScript
npm start       # Run compiled output
npm test        # Run unit tests
```

## Troubleshooting

### "Missing required environment variables"
Ensure all required env vars are set. Check `.env.example` for the full list.

### "Authentication failure"
- Verify sender credentials are valid and the sender is registered in Intacct Marketplace
- Verify the Web Services user has appropriate permissions
- Check that the company ID matches exactly

### "Session expired" errors
The server automatically refreshes expired sessions. If you see persistent
session errors, check that your Web Services user has not been disabled.

### No data returned for P&L or Balance Sheet
- Verify the reporting period name matches exactly (e.g., "Month Ended March 2026")
- Check that GLACCOUNTBALANCE has data for the specified period
- If accounts are not grouped correctly, provide a custom account mapping file

### Rate limit errors
Intacct allows ~5 concurrent requests. The KPI snapshot tool fires multiple
queries but uses Promise.all for efficiency. If you hit limits, space out
tool calls.
