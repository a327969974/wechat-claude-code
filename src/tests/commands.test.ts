/**
 * Command handler tests — security commands + config.
 *
 * Run: npx tsc && node --test dist/tests/commands.test.js
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const TEST_DATA_DIR = join(homedir(), '.wechat-claude-code-test');
const ORIGINAL_WCC_DATA_DIR = process.env.WCC_DATA_DIR;

before(() => {
  process.env.WCC_DATA_DIR = TEST_DATA_DIR;
  mkdirSync(TEST_DATA_DIR, { recursive: true });
});

after(() => {
  if (ORIGINAL_WCC_DATA_DIR !== undefined) {
    process.env.WCC_DATA_DIR = ORIGINAL_WCC_DATA_DIR;
  } else {
    delete process.env.WCC_DATA_DIR;
  }
  try { rmSync(TEST_DATA_DIR, { recursive: true, force: true }); } catch {}
});

// ---------------------------------------------------------------------------
// Security Command Handlers
// ---------------------------------------------------------------------------

describe('Security Commands', () => {
  let securityCommands: typeof import('../commands/security-commands.js');
  let pinModule: typeof import('../security/pin.js');

  beforeEach(async () => {
    securityCommands = await import('../commands/security-commands.js');
    pinModule = await import('../security/pin.js');
    try { pinModule.deletePin(); } catch {}
    pinModule.lock();
  });

  describe('/setpass', () => {
    it('should set PIN with valid input', () => {
      const result = securityCommands.handleSetPass('1234');
      assert.ok(result.reply?.includes('已设置'));
      assert.equal(result.handled, true);
    });

    it('should reject empty input', () => {
      const result = securityCommands.handleSetPass('');
      assert.ok(result.reply?.includes('用法'));
    });

    it('should reject non-numeric', () => {
      const result = securityCommands.handleSetPass('abcd');
      assert.ok(result.reply?.includes('必须是'));
    });
  });

  describe('/delpass', () => {
    it('should delete existing PIN', () => {
      pinModule.setPin('1234');
      const result = securityCommands.handleDelPass();
      assert.ok(result.reply?.includes('已删除'));
      assert.equal(pinModule.isPinSet(), false);
    });

    it('should report when no PIN set', () => {
      const result = securityCommands.handleDelPass();
      assert.ok(result.reply?.includes('尚未设置'));
    });
  });

  describe('/unlock', () => {
    it('should lock when currently unlocked', () => {
      // Ensure clean state
      pinModule.deletePin();
      pinModule.setPin('1234');
      pinModule.verifyPin('1234');
      assert.equal(pinModule.isUnlocked(), true, 'Should be unlocked after verify');

      const result = securityCommands.handleUnlock();
      assert.ok(result.reply?.includes('已锁定'), `Expected "已锁定" in: ${result.reply}`);
      assert.equal(pinModule.isUnlocked(), false);
    });

    it('should report when already locked', () => {
      pinModule.deletePin();
      pinModule.setPin('1234');
      // Don't verify — should be locked
      const result = securityCommands.handleUnlock();
      assert.ok(result.reply?.includes('锁定状态'), `Expected "锁定状态" in: ${result.reply}`);
    });

    it('should report when no PIN set', () => {
      const result = securityCommands.handleUnlock();
      assert.ok(result.reply?.includes('尚未设置'));
    });
  });

  describe('/security', () => {
    it('should show security status with no PIN', () => {
      const result = securityCommands.handleSecurityStatus();
      assert.ok(result.reply?.includes('安全状态'));
      assert.ok(result.reply?.includes('未设置'));
    });

    it('should show security status with PIN set and locked', () => {
      pinModule.setPin('1234');
      const result = securityCommands.handleSecurityStatus();
      assert.ok(result.reply?.includes('已设置'));
      assert.ok(result.reply?.includes('已锁定'));
    });

    it('should show security status with cooldown', () => {
      pinModule.setPin('1234');
      pinModule.verifyPin('1234');
      const result = securityCommands.handleSecurityStatus();
      assert.ok(result.reply?.includes('已解锁'));
      assert.ok(result.reply?.includes('剩余'));
    });
  });
});

// ---------------------------------------------------------------------------
// Config: modelCapabilities
// ---------------------------------------------------------------------------

describe('Config: modelCapabilities', () => {
  it('should save and load modelCapabilities', async () => {
    const configModule = await import('../config.js');

    const config = configModule.loadConfig();
    config.modelCapabilities = { image: false, voice: true, video: false };
    configModule.saveConfig(config);

    const loaded = configModule.loadConfig();
    assert.deepEqual(loaded.modelCapabilities, { image: false, voice: true, video: false });

    // Cleanup
    delete loaded.modelCapabilities;
    configModule.saveConfig(loaded);
  });

  it('should save legacy multimodal boolean', async () => {
    const configModule = await import('../config.js');

    const config = configModule.loadConfig();
    config.modelCapabilities = { multimodal: false };
    configModule.saveConfig(config);

    const loaded = configModule.loadConfig();
    assert.equal(loaded.modelCapabilities?.multimodal, false);

    // Cleanup
    delete loaded.modelCapabilities;
    configModule.saveConfig(loaded);
  });
});
