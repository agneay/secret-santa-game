/**
 * Pure helpers for Android push through SNS + Firebase Cloud Messaging (HTTP v1).
 * No AWS calls, so they unit-test. Messages never carry assignments or names of who drew whom.
 */
import { createHash } from 'node:crypto';
import { RevealError } from './party';

/** FCM registration tokens are long URL-safe strings; anything else is refused. */
const TOKEN_RE = /^[A-Za-z0-9:_.-]{20,4096}$/;

export function requireToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_RE.test(value)) throw new RevealError('BadInput', 'token is missing or invalid');
  return value;
}

/** Sort key for a device: a hash, so tokens aren't readable from the table's keys. */
export const tokenKey = (token: string): string => createHash('sha256').update(token).digest('hex').slice(0, 32);

/** True when the secret holds a Firebase service-account key, not the placeholder CDK created. */
export function isServiceAccountJson(secret: string | undefined): boolean {
  if (!secret) return false;
  try {
    const j = JSON.parse(secret) as Record<string, unknown>;
    return j.type === 'service_account' && typeof j.private_key === 'string' && typeof j.client_email === 'string';
  } catch {
    return false;
  }
}

/**
 * SNS message for an FCM v1 endpoint. The group name is shown; the data block lets Unity
 * open the right group. Keep it free of assignments: anyone holding the phone can read it.
 */
export function revealPushMessage(groupId: string, groupName: string): string {
  const name = groupName.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Secret Santa';
  const fcm = {
    fcmV1Message: {
      message: {
        notification: { title: 'Your Secret Santa reveal is live! 🎅', body: `${name}: open the game to find out who you drew.` },
        data: { type: 'reveal', groupId },
        android: { priority: 'high', notification: { channel_id: 'reveal' } },
      },
    },
  };
  return JSON.stringify({ default: 'Your Secret Santa reveal is live!', GCM: JSON.stringify(fcm) });
}
