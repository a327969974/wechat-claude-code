/**
 * Security-related slash commands.
 *
 * /setpass <pin>   — Set or change the PIN (4-6 digits)
 * /delpass         — Delete the PIN
 * /unlock          — Manually lock (clear cooldown)
 * /security        — Show security status
 */

import type { CommandResult } from './router.js';
import { isPinSet, setPin, deletePin, isUnlocked, lock, getCooldownRemaining } from '../security/pin.js';

export function handleSetPass(args: string): CommandResult {
  const pin = args.trim();
  if (!pin) {
    return { reply: '用法: /setpass <4-6位数字>\n例: /setpass 1234', handled: true };
  }
  const result = setPin(pin);
  return { reply: result, handled: true };
}

export function handleDelPass(): CommandResult {
  const result = deletePin();
  return { reply: result, handled: true };
}

export function handleUnlock(): CommandResult {
  if (!isPinSet()) {
    return { reply: 'ℹ️ 尚未设置 PIN，无需锁定', handled: true };
  }
  if (!isUnlocked()) {
    return { reply: 'ℹ️ 当前已是锁定状态', handled: true };
  }
  lock();
  return { reply: '✅ 已锁定，下次危险操作需要输入确认码', handled: true };
}

export function handleSecurityStatus(): CommandResult {
  const pinConfigured = isPinSet();
  const unlocked = isUnlocked();
  const remaining = getCooldownRemaining();

  const lines = [
    '🔒 安全状态',
    '',
    `PIN: ${pinConfigured ? '已设置' : '未设置（使用 /setpass 设置）'}`,
  ];

  if (pinConfigured) {
    if (unlocked) {
      const mins = Math.floor(remaining / 60);
      const secs = remaining % 60;
      lines.push(`冷却状态: ✅ 已解锁 (剩余 ${mins}分${secs}秒)`);
    } else {
      lines.push('冷却状态: 🔒 已锁定');
    }
  }

  lines.push('');
  lines.push('危险操作检测: 已启用（通过 system prompt 指导 Claude 自行判断）');

  return { reply: lines.join('\n'), handled: true };
}
