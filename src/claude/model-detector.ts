/**
 * Auto-detect the actual model used by Claude Code CLI.
 *
 * Reads .claude/settings.json from the working directory (or global ~/.claude/)
 * to find ANTHROPIC_MODEL or tier-specific model env vars.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { logger } from '../logger.js';

interface ClaudeSettings {
  model?: string;
  env?: {
    ANTHROPIC_MODEL?: string;
    ANTHROPIC_DEFAULT_SONNET_MODEL?: string;
    ANTHROPIC_DEFAULT_OPUS_MODEL?: string;
    ANTHROPIC_DEFAULT_HAIKU_MODEL?: string;
  };
}

// Cache: key = cwd, value = detected model
let cachedModel: string | undefined;
let cachedCwd: string | undefined;
let cacheTimestamp = 0;
const CACHE_TTL = 60_000; // 60 seconds

/**
 * Detect the actual model Claude Code CLI will use.
 *
 * @param cwd Working directory — checks {cwd}/.claude/settings.json first,
 *            falls back to ~/.claude/settings.json
 */
export function detectClaudeModel(cwd?: string): string | undefined {
  const now = Date.now();
  const cacheKey = cwd ?? 'global';
  if (cachedModel && cachedCwd === cacheKey && now - cacheTimestamp < CACHE_TTL) {
    return cachedModel;
  }

  // Try project-local settings first, then global
  const paths = [
    cwd ? join(cwd, '.claude', 'settings.json') : null,
    join(homedir(), '.claude', 'settings.json'),
  ].filter(Boolean) as string[];

  for (const settingsPath of paths) {
    try {
      const raw = readFileSync(settingsPath, 'utf-8');
      const settings: ClaudeSettings = JSON.parse(raw);

      let detected: string | undefined;

      // 1. ANTHROPIC_MODEL overrides everything
      if (settings.env?.ANTHROPIC_MODEL) {
        detected = settings.env.ANTHROPIC_MODEL;
      }
      // 2. Tier-specific model from env
      else if (settings.model) {
        const tier = settings.model.toLowerCase();
        if (tier === 'opus' && settings.env?.ANTHROPIC_DEFAULT_OPUS_MODEL) {
          detected = settings.env.ANTHROPIC_DEFAULT_OPUS_MODEL;
        } else if (tier === 'sonnet' && settings.env?.ANTHROPIC_DEFAULT_SONNET_MODEL) {
          detected = settings.env.ANTHROPIC_DEFAULT_SONNET_MODEL;
        } else if (tier === 'haiku' && settings.env?.ANTHROPIC_DEFAULT_HAIKU_MODEL) {
          detected = settings.env.ANTHROPIC_DEFAULT_HAIKU_MODEL;
        } else {
          detected = settings.model;
        }
      }

      if (detected) {
        detected = detected.replace(/\[.*\]$/, '').trim();
        cachedModel = detected;
        cachedCwd = cacheKey;
        cacheTimestamp = now;
        logger.debug('Detected Claude Code model', { model: detected, source: settingsPath });
        return detected;
      }
    } catch {
      // Continue to next path
    }
  }

  logger.debug('Could not detect Claude Code model from settings');
  return undefined;
}

/**
 * Clear the cached model (e.g. after settings change).
 */
export function clearModelCache(): void {
  cachedModel = undefined;
  cachedCwd = undefined;
  cacheTimestamp = 0;
}
