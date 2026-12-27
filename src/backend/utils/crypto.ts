import crypto from 'node:crypto';

export function generateOpaqueToken(prefix = 'tg_'): string {
  return `${prefix}${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashApiToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(18).toString('base64url')}`;
}

export function generateOrderId(): string {
  return `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateConversationId(): string {
  return `conv_${crypto.randomUUID()}`;
}

export function sha256Hex(payload: string): string {
  return crypto.createHash('sha256').update(payload).digest('hex');
}
