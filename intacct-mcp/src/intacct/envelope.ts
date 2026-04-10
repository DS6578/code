import { randomUUID } from 'node:crypto';
import type { IntacctConfig } from './auth.js';

export type IntacctAuth = {
  type: 'login';
  companyId: string;
  userId: string;
  userPassword: string;
  entityId?: string;
} | {
  type: 'session';
  sessionId: string;
}

export interface IntacctFunctionCall {
  controlId: string;
  body: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildAuthXml(auth: IntacctAuth): string {
  if (auth.type === 'login') {
    const locationTag = auth.entityId
      ? `<locationid>${escapeXml(auth.entityId)}</locationid>`
      : '';
    return `<authentication>
        <login>
          <userid>${escapeXml(auth.userId)}</userid>
          <companyid>${escapeXml(auth.companyId)}</companyid>
          <password>${escapeXml(auth.userPassword)}</password>
          ${locationTag}
        </login>
      </authentication>`;
  }
  return `<authentication>
      <sessionid>${escapeXml(auth.sessionId)}</sessionid>
    </authentication>`;
}

export function buildRequestXml(
  config: IntacctConfig,
  auth: IntacctAuth,
  functions: IntacctFunctionCall[],
  options?: { transaction?: boolean }
): string {
  const controlId = randomUUID();
  const transactionAttr = options?.transaction ? ' transaction="true"' : '';

  const functionsXml = functions
    .map(
      (fn) => `<function controlid="${escapeXml(fn.controlId)}">${fn.body}</function>`
    )
    .join('\n        ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<request>
  <control>
    <senderid>${escapeXml(config.senderId)}</senderid>
    <password>${escapeXml(config.senderPassword)}</password>
    <controlid>${escapeXml(controlId)}</controlid>
    <uniqueid>false</uniqueid>
    <dtdversion>3.0</dtdversion>
  </control>
  <operation${transactionAttr}>
    ${buildAuthXml(auth)}
    <content>
      ${functionsXml}
    </content>
  </operation>
</request>`;
}

export function buildLoginAuth(config: IntacctConfig): IntacctAuth {
  return {
    type: 'login',
    companyId: config.companyId,
    userId: config.userId,
    userPassword: config.userPassword,
    entityId: config.entityId,
  };
}

export function buildSessionAuth(sessionId: string): IntacctAuth {
  return {
    type: 'session',
    sessionId,
  };
}
