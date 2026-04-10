import { describe, it, expect } from 'vitest';
import { buildRequestXml, buildLoginAuth, buildSessionAuth } from '../src/intacct/envelope.js';
import type { IntacctConfig } from '../src/intacct/auth.js';

const mockConfig: IntacctConfig = {
  senderId: 'testSender',
  senderPassword: 'testSenderPass',
  companyId: 'TestCo',
  userId: 'testUser',
  userPassword: 'testUserPass',
  sessionTimeout: 1200,
};

describe('buildRequestXml', () => {
  it('should build a valid XML request with login auth', () => {
    const auth = buildLoginAuth(mockConfig);
    const xml = buildRequestXml(mockConfig, auth, [
      { controlId: 'func1', body: '<getAPISession/>' },
    ]);

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<senderid>testSender</senderid>');
    expect(xml).toContain('<password>testSenderPass</password>');
    expect(xml).toContain('<dtdversion>3.0</dtdversion>');
    expect(xml).toContain('<userid>testUser</userid>');
    expect(xml).toContain('<companyid>TestCo</companyid>');
    expect(xml).toContain('<password>testUserPass</password>');
    expect(xml).toContain('<function controlid="func1"><getAPISession/></function>');
  });

  it('should build a valid XML request with session auth', () => {
    const auth = buildSessionAuth('session-123');
    const xml = buildRequestXml(mockConfig, auth, [
      { controlId: 'q1', body: '<query><object>GLACCOUNT</object></query>' },
    ]);

    expect(xml).toContain('<sessionid>session-123</sessionid>');
    expect(xml).not.toContain('<login>');
    expect(xml).toContain('<function controlid="q1">');
  });

  it('should support multiple functions', () => {
    const auth = buildSessionAuth('session-123');
    const xml = buildRequestXml(mockConfig, auth, [
      { controlId: 'f1', body: '<query><object>GLACCOUNT</object></query>' },
      { controlId: 'f2', body: '<query><object>GLENTRY</object></query>' },
    ]);

    expect(xml).toContain('controlid="f1"');
    expect(xml).toContain('controlid="f2"');
  });

  it('should escape XML special characters', () => {
    const configWithSpecial: IntacctConfig = {
      ...mockConfig,
      senderId: 'test&sender',
      senderPassword: 'pass<word>',
    };
    const auth = buildLoginAuth(configWithSpecial);
    const xml = buildRequestXml(configWithSpecial, auth, [
      { controlId: 'f1', body: '<getAPISession/>' },
    ]);

    expect(xml).toContain('<senderid>test&amp;sender</senderid>');
    expect(xml).toContain('<password>pass&lt;word&gt;</password>');
  });

  it('should include transaction attribute when specified', () => {
    const auth = buildSessionAuth('session-123');
    const xml = buildRequestXml(mockConfig, auth, [
      { controlId: 'f1', body: '<query><object>GLACCOUNT</object></query>' },
    ], { transaction: true });

    expect(xml).toContain('transaction="true"');
  });

  it('should include locationid when entityId is provided', () => {
    const configWithEntity: IntacctConfig = {
      ...mockConfig,
      entityId: 'US-West',
    };
    const auth = buildLoginAuth(configWithEntity);
    const xml = buildRequestXml(configWithEntity, auth, [
      { controlId: 'f1', body: '<getAPISession/>' },
    ]);

    expect(xml).toContain('<locationid>US-West</locationid>');
  });
});
