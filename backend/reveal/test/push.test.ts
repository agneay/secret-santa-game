import { describe, expect, it } from 'vitest';
import { isServiceAccountJson, requireToken, revealPushMessage, tokenKey } from '../lambda/shared/push';

describe('requireToken', () => {
  it('accepts an FCM-style token and refuses junk', () => {
    const token = 'dQw4w9WgXcQ:APA91bH' + 'x'.repeat(140);
    expect(requireToken(token)).toBe(token);
    for (const bad of ['', 'short', 'has spaces in it but is long enough', 'a'.repeat(5000), 42, null]) {
      expect(() => requireToken(bad)).toThrow();
    }
  });
});

describe('tokenKey', () => {
  it('is stable and does not reveal the token', () => {
    const t = 'abc:' + 'z'.repeat(100);
    expect(tokenKey(t)).toBe(tokenKey(t));
    expect(tokenKey(t)).toMatch(/^[0-9a-f]{32}$/);
    expect(tokenKey(t)).not.toContain('zzz');
  });
});

describe('isServiceAccountJson', () => {
  it('tells a Firebase key from the CDK placeholder', () => {
    expect(isServiceAccountJson(JSON.stringify({ type: 'service_account', private_key: 'k', client_email: 'a@b.iam.gserviceaccount.com' }))).toBe(true);
    expect(isServiceAccountJson('Xy7$randomPlaceholder')).toBe(false);
    expect(isServiceAccountJson(JSON.stringify({ type: 'authorized_user' }))).toBe(false);
    expect(isServiceAccountJson(undefined)).toBe(false);
  });
});

describe('revealPushMessage', () => {
  const msg = JSON.parse(revealPushMessage('g-1', '  Office   Santa  '));
  const fcm = JSON.parse(msg.GCM).fcmV1Message.message;

  it('is an SNS json message with an FCM v1 payload', () => {
    expect(msg.default).toBeTruthy();
    expect(fcm.notification.title).toContain('reveal is live');
    expect(fcm.notification.body).toBe('Office Santa: open the game to find out who you drew.');
    expect(fcm.data).toEqual({ type: 'reveal', groupId: 'g-1' });
    expect(fcm.android.priority).toBe('high');
  });

  it('never carries who drew whom', () => {
    expect(JSON.stringify(fcm)).not.toMatch(/receiver|assignment|drew [A-Z]/);
  });
});
