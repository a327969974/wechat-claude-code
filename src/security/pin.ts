/**
 * PIN management — hash, verify, cooldown.
 *
 * PIN is a 4-6 digit numeric code set via WeChat `/setpass`.
 * Stored as PBKDF2 hash in ~/.wechat-claude-code/security.json (mode 0o600).
 *
 * After a successful verification the PIN is "unlocked" for 30 minutes.
 * During the cooldown period, dangerous-operation confirmations are auto-approved.
 */

import { randomBytes, pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { DATA_DIR } from '../constants.js';
import { loadJson, saveJson } from '../store.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SecurityData {
  /** PBKDF2 hash (hex) */
  pinHash?: string;
  /** Random salt (hex) */
  pinSalt?: string;
  /** PBKDF2 iterations */
  pinIterations?: number;
  /** Timestamp (ms) of last successful verification, 0 = locked */
  unlockedAt?: number;
}

interface SecurityStore {
  load(): SecurityData;
  save(data: SecurityData): void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Dynamically resolve security file path (reads env each time for test isolation). */
function getSecurityPath(): string {
  return join(process.env.WCC_DATA_DIR || DATA_DIR, 'security.json');
}
const PBKDF2_ITERATIONS = 100_000;
const HASH_LEN = 64; // bytes → 128 hex chars
const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

function createSecurityStore(): SecurityStore {
  return {
    load() {
      return loadJson<SecurityData>(getSecurityPath(), {});
    },
    save(data) {
      saveJson(getSecurityPath(), data);
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const store = createSecurityStore();

/** Check if a PIN has been set. */
export function isPinSet(): boolean {
  const data = store.load();
  return !!data.pinHash && !!data.pinSalt;
}

/**
 * Set (or overwrite) the PIN.
 * Returns a confirmation message.
 */
export function setPin(pin: string): string {
  if (!/^\d{4,6}$/.test(pin)) {
    return 'PIN 必须是 4-6 位数字';
  }
  const saltBuf = randomBytes(16);
  const salt = saltBuf.toString('hex');
  // IMPORTANT: pass Buffer to pbkdf2Sync (not string) so verifyPin produces the same hash
  const hash = pbkdf2Sync(pin, saltBuf, PBKDF2_ITERATIONS, HASH_LEN, 'sha512').toString('hex');
  store.save({ pinHash: hash, pinSalt: salt, pinIterations: PBKDF2_ITERATIONS });
  return '✅ PIN 已设置';
}

/** Delete the PIN. */
export function deletePin(): string {
  const data = store.load();
  if (!data.pinHash) return 'ℹ️ 尚未设置 PIN';
  store.save({});
  return '✅ PIN 已删除';
}

/**
 * Verify a PIN string against the stored hash.
 * On success, starts the 30-minute cooldown.
 */
export function verifyPin(pin: string): { ok: boolean; message: string } {
  const data = store.load();
  if (!data.pinHash || !data.pinSalt) {
    return { ok: false, message: '尚未设置 PIN，请先使用 /setpass 设置' };
  }

  const salt = Buffer.from(data.pinSalt, 'hex');
  const hash = pbkdf2Sync(pin, salt, data.pinIterations ?? PBKDF2_ITERATIONS, HASH_LEN, 'sha512');
  const stored = Buffer.from(data.pinHash, 'hex');

  if (hash.length !== stored.length || !timingSafeEqual(hash, stored)) {
    return { ok: false, message: '❌ PIN 错误' };
  }

  // Start cooldown
  data.unlockedAt = Date.now();
  store.save(data);
  return { ok: true, message: '✅ PIN 验证成功，30 分钟内无需再次验证' };
}

/**
 * Check if we're still in the cooldown window (PIN was verified recently).
 */
export function isUnlocked(): boolean {
  const data = store.load();
  if (!data.unlockedAt) return false;
  return Date.now() - data.unlockedAt < COOLDOWN_MS;
}

/** Manually lock (clear cooldown). */
export function lock(): void {
  const data = store.load();
  data.unlockedAt = 0;
  store.save(data);
}

/** Get remaining cooldown time in seconds, or 0 if locked. */
export function getCooldownRemaining(): number {
  const data = store.load();
  if (!data.unlockedAt) return 0;
  const elapsed = Date.now() - data.unlockedAt;
  const remaining = COOLDOWN_MS - elapsed;
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}
