import type { IntacctConfig } from './auth.js';
import {
  buildRequestXml,
  buildLoginAuth,
  buildSessionAuth,
  type IntacctFunctionCall,
  type IntacctAuth,
} from './envelope.js';
import {
  parseResponse,
  parseSessionResponse,
  IntacctApiError,
  type IntacctResult,
} from './parser.js';
import { log, logApiCall } from '../logging.js';

const GATEWAY_URL = 'https://api.intacct.com/ia/xml/xmlgw.phtml';

interface Session {
  sessionId: string;
  endpoint: string;
  lastUsedAt: number;
}

export class IntacctClient {
  private session: Session | null = null;
  private sessionLock: Promise<void> | null = null;
  private config: IntacctConfig;

  constructor(config: IntacctConfig) {
    this.config = config;
  }

  private isSessionValid(): boolean {
    if (!this.session) return false;
    const elapsed = (Date.now() - this.session.lastUsedAt) / 1000;
    return elapsed < this.config.sessionTimeout;
  }

  private async ensureSession(): Promise<void> {
    if (this.isSessionValid()) return;

    // If a session refresh is already in flight, wait for it
    if (this.sessionLock) {
      await this.sessionLock;
      if (this.isSessionValid()) return;
    }

    this.sessionLock = this.refreshSession();
    try {
      await this.sessionLock;
    } finally {
      this.sessionLock = null;
    }
  }

  private async refreshSession(): Promise<void> {
    log('info', 'Refreshing Intacct API session');
    const auth = buildLoginAuth(this.config);
    const fn: IntacctFunctionCall = {
      controlId: 'getSession',
      body: '<getAPISession/>',
    };

    const xml = buildRequestXml(this.config, auth, [fn]);
    const responseXml = await this.httpPost(GATEWAY_URL, xml);
    const parsed = parseSessionResponse(responseXml);

    this.session = {
      sessionId: parsed.sessionId,
      endpoint: parsed.endpoint,
      lastUsedAt: Date.now(),
    };

    log('info', 'Session established', { endpoint: parsed.endpoint });
  }

  private async httpPost(url: string, body: string, retries = 2): Promise<string> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/xml' },
          body,
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        return await response.text();
      } catch (err) {
        if (attempt < retries && isNetworkError(err)) {
          const delay = Math.pow(2, attempt) * 1000;
          log('warn', `Network error, retrying in ${delay}ms`, {
            attempt: attempt + 1,
            error: String(err),
          });
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Unreachable');
  }

  async execute(functions: IntacctFunctionCall[]): Promise<IntacctResult[]> {
    await this.ensureSession();
    const session = this.session!;
    const auth: IntacctAuth = buildSessionAuth(session.sessionId);
    const xml = buildRequestXml(this.config, auth, functions);

    const startTime = Date.now();
    const funcNames = functions.map((f) => f.controlId).join(', ');

    try {
      const responseXml = await this.httpPost(session.endpoint, xml);
      session.lastUsedAt = Date.now();
      const results = parseResponse(responseXml);

      const duration = Date.now() - startTime;
      for (const result of results) {
        logApiCall({
          function: result.function || funcNames,
          timestamp: new Date(startTime).toISOString(),
          durationMs: duration,
          status: result.status === 'success' ? 'success' : 'failure',
          errorMessage: result.errors?.map((e) => e.description2).join('; '),
        });
      }

      return results;
    } catch (err) {
      const duration = Date.now() - startTime;
      logApiCall({
        function: funcNames,
        timestamp: new Date(startTime).toISOString(),
        durationMs: duration,
        status: 'failure',
        errorMessage: String(err),
      });

      // If auth failure, try refreshing session and retrying once
      if (err instanceof IntacctApiError && err.level === 'operation') {
        log('warn', 'Auth failure detected, refreshing session and retrying');
        this.session = null;
        await this.ensureSession();
        const retryAuth = buildSessionAuth(this.session!.sessionId);
        const retryXml = buildRequestXml(this.config, retryAuth, functions);
        const retryResponseXml = await this.httpPost(this.session!.endpoint, retryXml);
        this.session!.lastUsedAt = Date.now();
        return parseResponse(retryResponseXml);
      }

      throw err;
    }
  }

  async executeOne(fn: IntacctFunctionCall): Promise<IntacctResult> {
    const results = await this.execute([fn]);
    if (results.length === 0) {
      throw new Error('No result returned from Intacct');
    }
    return results[0];
  }

  async queryAll(
    buildFn: (offset: number, pageSize: number) => IntacctFunctionCall,
    pageSize = 1000,
    maxRecords = 10000
  ): Promise<Record<string, unknown>[]> {
    const allRecords: Record<string, unknown>[] = [];
    let offset = 0;

    while (allRecords.length < maxRecords) {
      const fn = buildFn(offset, pageSize);
      const result = await this.executeOne(fn);

      if (result.status !== 'success') {
        throw new IntacctApiError(
          `Query failed: ${result.errors?.map((e) => e.description2).join('; ')}`,
          result.errors ?? [],
          'function'
        );
      }

      const records = result.data?.records ?? [];
      if (records.length === 0) break;

      allRecords.push(...records);

      const remaining = result.data?.numRemaining ?? 0;
      if (remaining === 0) break;

      offset += pageSize;
    }

    return allRecords.slice(0, maxRecords);
  }
}

function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true; // fetch network errors
  const msg = String(err);
  return (
    msg.includes('ECONNREFUSED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}
