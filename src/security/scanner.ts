/**
 * Dangerous command pattern scanner.
 *
 * Two purposes:
 * 1. Pre-check: detect if user's input likely triggers dangerous operations
 * 2. Post-audit: scan Claude's output for executed dangerous commands
 *
 * NOTE: This is a best-effort heuristic layer. The primary safety mechanism
 * is the system prompt injection that makes Claude itself request confirmation.
 */

import { logger } from '../logger.js';

// ---------------------------------------------------------------------------
// Pattern definitions
// ---------------------------------------------------------------------------

interface DangerousPattern {
  /** Human-readable description */
  description: string;
  /** Regex pattern to match */
  regex: RegExp;
  /** Risk level */
  level: 'critical' | 'high' | 'medium';
}

const DANGEROUS_PATTERNS: DangerousPattern[] = [
  // --- Critical: destructive, often irreversible ---
  {
    description: '递归强制删除',
    regex: /\brm\s+(-[a-zA-Z]*\s+)*-r[f]?\s+[\/~]/gi,
    level: 'critical',
  },
  {
    description: '磁盘覆写',
    regex: /\bdd\s+if=/gi,
    level: 'critical',
  },
  {
    description: '格式化磁盘',
    regex: /\bmkfs\b/gi,
    level: 'critical',
  },
  {
    description: '覆盖磁盘设备',
    regex: />\s*\/dev\/(sd[a-z]|nvme|vd[a-z])/gi,
    level: 'critical',
  },

  // --- High: permission/privilege escalation ---
  {
    description: 'sudo 权限提升',
    regex: /\bsudo\b/g,
    level: 'high',
  },
  {
    description: '切换 root 用户',
    regex: /\bsu\s+-?\s*(root)?\b/g,
    level: 'high',
  },
  {
    description: '危险权限修改',
    regex: /\bchmod\s+(-R\s+)?(777|000|u\+s|g\+s|o\+w)/g,
    level: 'high',
  },
  {
    description: '修改所有者',
    regex: /\bchown\s+(-R\s+)?root\b/g,
    level: 'high',
  },

  // --- High: credential/key access ---
  {
    description: '读取 SSH 密钥',
    regex: /\b(cat|less|head|tail|nano|vim|vi)\s+.*\.ssh\//gi,
    level: 'high',
  },
  {
    description: '读取 .env 文件',
    regex: /\b(cat|less|head|tail|source)\s+.*\.env\b/gi,
    level: 'high',
  },
  {
    description: '访问密钥/密码文件',
    regex: /\b(cat|less|head|tail)\s+.*(token|secret|password|credential|api[_-]?key)/gi,
    level: 'high',
  },

  // --- High: process/system operations ---
  {
    description: '强制杀死进程',
    regex: /\bkill\s+-9\b/g,
    level: 'high',
  },
  {
    description: '杀死所有进程',
    regex: /\bkillall\b/g,
    level: 'high',
  },
  {
    description: '关机/重启',
    regex: /\b(shutdown|reboot|halt|init\s+0)\b/g,
    level: 'high',
  },

  // --- Medium: database destructive ---
  {
    description: '删除数据库表',
    regex: /\b(DROP\s+TABLE|DELETE\s+FROM|TRUNCATE\s+TABLE|DROP\s+DATABASE)\b/gi,
    level: 'medium',
  },
  {
    description: '数据库危险操作',
    regex: /\bDELETE\s+FROM\s+\w+\s*;?\s*$/gim,
    level: 'medium',
  },
];

// ---------------------------------------------------------------------------
// Confirmation code detection (in Claude's output)
// ---------------------------------------------------------------------------

/**
 * Pattern that matches Claude's confirmation code output.
 * We look for the specific format the system prompt instructs Claude to use.
 */
const CONFIRMATION_CODE_REGEX = /确认码[:\s：]*([A-Z2-9]{4})/;

/**
 * Check if Claude's response contains a confirmation code request.
 */
export function containsConfirmationCode(text: string): string | null {
  const match = text.match(CONFIRMATION_CODE_REGEX);
  return match ? match[1] : null;
}

// ---------------------------------------------------------------------------
// Scan functions
// ---------------------------------------------------------------------------

export interface ScanResult {
  /** Whether any dangerous patterns matched */
  dangerous: boolean;
  /** Highest risk level found */
  level: 'critical' | 'high' | 'medium' | null;
  /** Matched patterns */
  matches: Array<{ description: string; level: string; matched: string }>;
}

/**
 * Scan text for dangerous command patterns.
 * Used for both user input pre-check and output audit.
 */
export function scanForDangerousPatterns(text: string): ScanResult {
  const matches: ScanResult['matches'] = [];
  let highestLevel: ScanResult['level'] = null;

  const levelPriority = { critical: 3, high: 2, medium: 1 };

  for (const pattern of DANGEROUS_PATTERNS) {
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
    const match = regex.exec(text);
    if (match) {
      matches.push({
        description: pattern.description,
        level: pattern.level,
        matched: match[0],
      });
      if (!highestLevel || levelPriority[pattern.level] > levelPriority[highestLevel]) {
        highestLevel = pattern.level;
      }
    }
  }

  if (matches.length > 0) {
    logger.warn('Dangerous patterns detected', {
      count: matches.length,
      level: highestLevel,
      descriptions: matches.map(m => m.description),
    });
  }

  return {
    dangerous: matches.length > 0,
    level: highestLevel,
    matches,
  };
}
