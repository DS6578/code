import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadConfig } from '../src/intacct/auth.js';

describe('loadConfig', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should load valid configuration', () => {
    process.env.INTACCT_SENDER_ID = 'sender';
    process.env.INTACCT_SENDER_PASSWORD = 'senderpass';
    process.env.INTACCT_COMPANY_ID = 'TestCo';
    process.env.INTACCT_USER_ID = 'user';
    process.env.INTACCT_USER_PASSWORD = 'userpass';

    const config = loadConfig();

    expect(config.senderId).toBe('sender');
    expect(config.senderPassword).toBe('senderpass');
    expect(config.companyId).toBe('TestCo');
    expect(config.userId).toBe('user');
    expect(config.userPassword).toBe('userpass');
    expect(config.sessionTimeout).toBe(1200);
  });

  it('should throw when required vars are missing', () => {
    process.env.INTACCT_SENDER_ID = 'sender';
    // Missing other required vars

    expect(() => loadConfig()).toThrow('Missing required environment variables');
  });

  it('should include optional entityId', () => {
    process.env.INTACCT_SENDER_ID = 'sender';
    process.env.INTACCT_SENDER_PASSWORD = 'senderpass';
    process.env.INTACCT_COMPANY_ID = 'TestCo';
    process.env.INTACCT_USER_ID = 'user';
    process.env.INTACCT_USER_PASSWORD = 'userpass';
    process.env.INTACCT_ENTITY_ID = 'US-West';

    const config = loadConfig();
    expect(config.entityId).toBe('US-West');
  });

  it('should parse custom session timeout', () => {
    process.env.INTACCT_SENDER_ID = 'sender';
    process.env.INTACCT_SENDER_PASSWORD = 'senderpass';
    process.env.INTACCT_COMPANY_ID = 'TestCo';
    process.env.INTACCT_USER_ID = 'user';
    process.env.INTACCT_USER_PASSWORD = 'userpass';
    process.env.INTACCT_SESSION_TIMEOUT = '600';

    const config = loadConfig();
    expect(config.sessionTimeout).toBe(600);
  });
});
