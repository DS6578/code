export interface IntacctConfig {
  senderId: string;
  senderPassword: string;
  companyId: string;
  userId: string;
  userPassword: string;
  entityId?: string;
  sessionTimeout: number;
}

export function loadConfig(): IntacctConfig {
  const required = {
    INTACCT_SENDER_ID: process.env.INTACCT_SENDER_ID,
    INTACCT_SENDER_PASSWORD: process.env.INTACCT_SENDER_PASSWORD,
    INTACCT_COMPANY_ID: process.env.INTACCT_COMPANY_ID,
    INTACCT_USER_ID: process.env.INTACCT_USER_ID,
    INTACCT_USER_PASSWORD: process.env.INTACCT_USER_PASSWORD,
  };

  const missing = Object.entries(required)
    .filter(([, v]) => !v)
    .map(([k]) => k);

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`
    );
  }

  return {
    senderId: required.INTACCT_SENDER_ID!,
    senderPassword: required.INTACCT_SENDER_PASSWORD!,
    companyId: required.INTACCT_COMPANY_ID!,
    userId: required.INTACCT_USER_ID!,
    userPassword: required.INTACCT_USER_PASSWORD!,
    entityId: process.env.INTACCT_ENTITY_ID || undefined,
    sessionTimeout: parseInt(process.env.INTACCT_SESSION_TIMEOUT || '1200', 10),
  };
}
