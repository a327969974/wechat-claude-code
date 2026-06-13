/**
 * Pending confirmation manager.
 *
 * When Claude outputs a confirmation code (e.g. "确认码: A7X9"), we store
 * the pending operation in memory. When the user replies with the code,
 * we look it up and resume the Claude session.
 *
 * Each pending entry auto-expires after 5 minutes.
 */

import { logger } from '../logger.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PendingConfirmation {
  /** Random 4-char confirmation code (uppercase alphanumeric) */
  code: string;
  /** The original user prompt that triggered this */
  userPrompt: string;
  /** Claude's session ID for --resume */
  sdkSessionId?: string;
  /** Working directory */
  cwd: string;
  /** Model override */
  model?: string;
  /** Timestamp of creation */
  createdAt: number;
  /** From user ID (for sending responses) */
  fromUserId: string;
  /** Context token */
  contextToken: string;
}

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------

const pending = new Map<string, PendingConfirmation>(); // key = fromUserId
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

/** Cleanup expired entries periodically. */
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of pending) {
    if (now - entry.createdAt > TIMEOUT_MS) {
      pending.delete(key);
      logger.info('Pending confirmation expired', { code: entry.code, userId: key });
    }
  }
}, 30_000);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate a random 4-char confirmation code.
 */
function generateCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // exclude I, O, 0, 1 for clarity
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/**
 * Store a pending confirmation for a user.
 * Returns the generated confirmation code.
 */
export function createPending(info: Omit<PendingConfirmation, 'code' | 'createdAt'>): string {
  // Clear any existing pending for this user
  pending.delete(info.fromUserId);

  const code = generateCode();
  pending.set(info.fromUserId, {
    ...info,
    code,
    createdAt: Date.now(),
  });

  logger.info('Created pending confirmation', { code, userId: info.fromUserId });
  return code;
}

/**
 * Try to confirm a pending operation.
 * If `input` matches the code → return the pending entry and remove it.
 * If input is "取消" → remove and return null.
 * Otherwise → return undefined (wrong code).
 */
export function tryConfirm(fromUserId: string, input: string): PendingConfirmation | null | undefined {
  const entry = pending.get(fromUserId);
  if (!entry) return undefined; // no pending operation

  const trimmed = input.trim();

  // Cancel
  if (trimmed === '取消' || trimmed.toLowerCase() === 'cancel') {
    pending.delete(fromUserId);
    logger.info('Pending confirmation cancelled by user', { userId: fromUserId });
    return null;
  }

  // Check code (case-insensitive)
  if (trimmed.toUpperCase() === entry.code) {
    pending.delete(fromUserId);
    logger.info('Pending confirmation verified', { userId: fromUserId });
    return entry;
  }

  // Wrong code
  return undefined;
}

/**
 * Check if a user has a pending confirmation.
 */
export function hasPending(fromUserId: string): boolean {
  return pending.has(fromUserId);
}

/**
 * Clear pending confirmation for a user.
 */
export function clearPending(fromUserId: string): void {
  pending.delete(fromUserId);
}
