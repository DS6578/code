# Sage Intacct XML Web Services API - Research Notes

## Overview

Sage Intacct exposes a SOAP-like XML API via HTTP POST. All requests go to a
gateway URL, and after session establishment, to a per-tenant endpoint. The API
is XML-only (no JSON request support), though query responses can optionally be
returned as JSON or CSV.

## Endpoint

- **Gateway URL**: `https://api.intacct.com/ia/xml/xmlgw.phtml`
- After calling `getAPISession`, use the returned `endpoint` URL for all
  subsequent calls.
- HTTP GET is **not supported** (blocked since Jan 2023).
- Content-Type: `application/xml`

## Authentication

### Two-Level Auth

Every request requires **two sets of credentials**:

1. **Sender credentials** (in `<control>` block):
   - `senderid` + `password`
   - Provisioned via Intacct Marketplace registration

2. **Company credentials** (in `<operation><authentication>` block):
   - **Login auth**: `userid`, `companyid`, `password`, optional `locationid`
   - **Session auth**: `sessionid` (obtained from `getAPISession`)

### Session Management (`getAPISession`)

- Returns `sessionid` and `endpoint` URL
- **Must be the only function in its request** (cannot batch with other functions)
- Session has a sliding timeout (typically 30 minutes, resets on each API call)
- If session expires, a new `getAPISession` call is needed

```xml
<!-- Request -->
<function controlid="getSession">
  <getAPISession/>
</function>

<!-- Response -->
<data>
  <api>
    <sessionid>nOTaReAlSesSIonId..</sessionid>
    <endpoint>https://na12.intacct.com/ia/xml/xmlgw.phtml</endpoint>
    <locationid></locationid>
  </api>
</data>
```

## XML Request Envelope

```xml
<?xml version="1.0" encoding="UTF-8"?>
<request>
  <control>
    <senderid>mySenderId</senderid>
    <password>mySenderPassword</password>
    <controlid>unique-request-id</controlid>
    <uniqueid>false</uniqueid>
    <dtdversion>3.0</dtdversion>
  </control>
  <operation transaction="false">
    <authentication>
      <sessionid>theSessionId</sessionid>
    </authentication>
    <content>
      <function controlid="func1">
        <!-- function body here -->
      </function>
    </content>
  </operation>
</request>
```

### Key Elements

| Element | Description |
|---------|------------|
| `senderid` / `password` | Sender (gateway) credentials |
| `controlid` | Unique ID to match request to response |
| `uniqueid` | If `true`, enforces idempotence |
| `dtdversion` | Must be `3.0` |
| `transaction` | If `true`, all functions in the operation are atomic (rollback on failure) |

Multiple `<function>` elements can be included in a single `<content>` block,
each with its own `controlid`.

## XML Response Envelope

```xml
<response>
  <control><status>success</status>...</control>
  <operation>
    <authentication><status>success</status></authentication>
    <result>
      <status>success</status>
      <function>query</function>
      <controlid>func1</controlid>
      <data listtype="GLACCOUNT" totalcount="5" count="5"
            numremaining="0" resultId="...">
        <GLACCOUNT>
          <ACCOUNTNO>1000</ACCOUNTNO>
          <TITLE>Cash</TITLE>
        </GLACCOUNT>
        ...
      </data>
    </result>
  </operation>
</response>
```

### Error Response

```xml
<result>
  <status>failure</status>
  <function>query</function>
  <controlid>func1</controlid>
  <errormessage>
    <error>
      <errorno>BL01001973</errorno>
      <description>Error description</description>
      <description2>Detailed error</description2>
      <correction>How to fix</correction>
    </error>
  </errormessage>
</result>
```

## Query Functions

### Modern `query` Function (Preferred)

Structured XML filters with strong typing:

```xml
<query>
  <object>GLACCOUNT</object>
  <select>
    <field>ACCOUNTNO</field>
    <field>TITLE</field>
  </select>
  <filter>
    <and>
      <equalto>
        <field>ACCOUNTTYPE</field>
        <value>incomestatement</value>
      </equalto>
      <equalto>
        <field>STATUS</field>
        <value>active</value>
      </equalto>
    </and>
  </filter>
  <pagesize>1000</pagesize>
  <offset>0</offset>
</query>
```

**Filter operators**: `equalto`, `notequalto`, `lessthan`,
`lessthanorequalto`, `greaterthan`, `greaterthanorequalto`, `between`,
`like`, `notlike`, `in`, `notin`, `isnull`, `isnotnull`

**Logical**: `and`, `or`

**Pagination**: `pagesize` (1-2000, default 100), `offset` (0-based)

**Related fields**: Dot notation for many-to-one joins:
`VENDOR.CREDITLIMIT`, `JOURNAL.SYMBOL`

### Legacy `readByQuery` Function

SQL-like string filters (needed for some objects like `GLACCOUNTBALANCE`):

```xml
<readByQuery>
  <object>GLACCOUNTBALANCE</object>
  <fields>ACCOUNTNO,ENDBAL,TOTDEBIT,TOTCREDIT</fields>
  <query>PERIOD = 'Month Ended March 2024'</query>
  <pagesize>1000</pagesize>
</readByQuery>
```

Pagination uses `readMore` with `resultId` from the initial response.

## Key Objects

### GLACCOUNT (Chart of Accounts)
| Field | Type | Description |
|-------|------|-------------|
| ACCOUNTNO | string | Account number |
| TITLE | string | Account name |
| ACCOUNTTYPE | string | `balancesheet` or `incomestatement` |
| NORMALBALANCE | string | `debit` or `credit` |
| CATEGORY | string | Account category (if configured) |
| STATUS | string | `active` or `inactive` |
| CLOSINGTYPE | string | `closing account` or `non-closing account` |

### GLENTRY (Journal Entry Lines)
| Field | Type | Description |
|-------|------|-------------|
| RECORDNO | integer | Line record ID |
| BATCHNO | integer | Parent batch reference |
| ACCOUNTNO | string | GL account |
| AMOUNT | decimal | Line amount |
| TR_TYPE | integer | 1=Debit, -1=Credit |
| DEPARTMENT | string | Department dimension |
| LOCATION | string | Location dimension |
| DESCRIPTION | string | Line memo |

### GLBATCH (Journal Entry Headers)
| Field | Type | Description |
|-------|------|-------------|
| RECORDNO | integer | Batch record ID |
| BATCH_DATE | date | Posting date |
| JOURNAL | string | Journal symbol (GJ, APJ, ARJ) |
| STATE | string | Draft, Submitted, Approved, Posted, Reversed |
| BATCH_TITLE | string | Entry description |

### GLACCOUNTBALANCE (Account Balances by Period)
| Field | Type | Description |
|-------|------|-------------|
| ACCOUNTNO | string | Account number |
| PERIOD | string | Reporting period name |
| OPENBAL | decimal | Opening balance |
| ENDBAL | decimal | Ending balance |
| TOTDEBIT | decimal | Total debits |
| TOTCREDIT | decimal | Total credits |
| DEPARTMENTID | string | Department |
| LOCATIONID | string | Location |

**Important**: Requires `PERIOD` filter when using `readByQuery`. Period values
are Intacct reporting period names (e.g., "Month Ended March 2024"), not dates.

### ARINVOICE (AR Invoices)
| Field | Type | Description |
|-------|------|-------------|
| RECORDNO | integer | Invoice record ID |
| CUSTOMERNAME | string | Customer name |
| DATEDUE | date | Payment due date |
| TOTALDUE | decimal | Total amount due |
| TOTALPAID | decimal | Amount paid |
| DATECREATED | date | Creation date |

### APBILL (AP Bills)
| Field | Type | Description |
|-------|------|-------------|
| RECORDNO | integer | Bill record ID |
| VENDORID | string | Vendor ID |
| VENDORNAME | string | Vendor name |
| WHENDUE | date | Due date |
| TRX_TOTALDUE | decimal | Amount outstanding |
| TRX_AMOUNT | decimal | Transaction amount |
| WHENCREATED | date | Creation date |

### REPORTINGPERIOD
| Field | Type | Description |
|-------|------|-------------|
| NAME | string | Period name |
| START_DATE | date | Period start |
| END_DATE | date | Period end |
| BUDGETING | boolean | Budgeting enabled |
| STATUS | string | active/inactive |

## Special Functions

### `get_trialbalance`

Legacy function specifically for trial balance retrieval:

```xml
<get_trialbalance>
  <reportingperiodname>Month Ended March 2024</reportingperiodname>
  <showzerobalances>false</showzerobalances>
  <locationid>100</locationid>
</get_trialbalance>
```

Alternatively use date range:

```xml
<get_trialbalance>
  <startdate><year>2024</year><month>03</month><day>01</day></startdate>
  <enddate><year>2024</year><month>03</month><day>31</day></enddate>
</get_trialbalance>
```

## Reports

There is **no documented `readReport` or `runReport` function** in the XML Web
Services API for standard financial reports. Financial reports (P&L, Balance
Sheet) must be composed by querying underlying objects:

- **P&L**: Query GLACCOUNT (income statement accounts) + GLACCOUNTBALANCE
  (balances for period), group by account category
- **Balance Sheet**: Same approach with balance sheet accounts
- **Trial Balance**: Use `get_trialbalance` legacy function

## Rate Limits & Pagination

- ~5 concurrent requests processed; rest queued (~5s delay)
- 15-minute request timeout
- Maximum `pagesize`: 2000
- Recommended: < 1000 records per query, paginate results
- Record manipulation: < 100 records per request

## Date Formats

- Intacct uses `MM/DD/YYYY` for most date fields
- Date components in XML elements use separate `<year>`, `<month>`, `<day>`

## Notes & Gotchas

1. XML special characters must be entity-encoded in filter values
2. `getAPISession` must be alone in its request (no batching)
3. GLACCOUNTBALANCE requires PERIOD filter (uses period names, not dates)
4. Single-element XML arrays may be parsed as objects by some parsers
5. Session timeout is sliding (resets on activity)
6. Intacct recommends the REST API for new development, but the XML API
   remains fully supported for existing integrations
