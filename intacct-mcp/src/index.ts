#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './intacct/auth.js';
import { IntacctClient } from './intacct/client.js';
import { log } from './logging.js';
import { registerQueryGl } from './tools/queryGl.js';
import { registerRunReport } from './tools/runReport.js';
import { registerTrialBalance } from './tools/trialBalance.js';
import { registerProfitAndLoss } from './tools/profitAndLoss.js';
import { registerBalanceSheet } from './tools/balanceSheet.js';
import { registerArAging } from './tools/arAging.js';
import { registerApAging } from './tools/apAging.js';
import { registerKpiSnapshot } from './tools/kpiSnapshot.js';

async function main(): Promise<void> {
  log('info', 'Starting Intacct MCP server');

  // Load and validate configuration
  const config = loadConfig();
  log('info', 'Configuration loaded', { companyId: config.companyId });

  // Create Intacct client (session is established lazily on first API call)
  const client = new IntacctClient(config);

  // Create MCP server
  const server = new McpServer({
    name: 'intacct-mcp',
    version: '1.0.0',
  });

  // Register all tools
  registerQueryGl(server, client);
  registerRunReport(server, client);
  registerTrialBalance(server, client);
  registerProfitAndLoss(server, client);
  registerBalanceSheet(server, client);
  registerArAging(server, client);
  registerApAging(server, client);
  registerKpiSnapshot(server, client);

  log('info', '8 tools registered');

  // Connect via stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  log('info', 'MCP server connected and listening on stdio');

  // Graceful shutdown
  const shutdown = (): void => {
    log('info', 'Shutting down');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  log('error', 'Fatal error starting server', { error: String(err) });
  process.exit(1);
});
