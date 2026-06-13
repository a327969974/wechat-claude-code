/**
 * Security module tests — PIN, Pending, Scanner, Model Capabilities.
 *
 * Run: npx tsc && node --test dist/tests/security.test.js
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// ---------------------------------------------------------------------------
// Setup: isolate data directory for tests
// ---------------------------------------------------------------------------

const TEST_DATA_DIR = join(homedir(), '.wechat-claude-code-test');
const ORIGINAL_WCC_DATA_DIR = process.env.WCC_DATA_DIR;

before(() => {
  process.env.WCC_DATA_DIR = TEST_DATA_DIR;
  mkdirSync(TEST_DATA_DIR, { recursive: true });
});

after(() => {
  // Restore original env
  if (ORIGINAL_WCC_DATA_DIR !== undefined) {
    process.env.WCC_DATA_DIR = ORIGINAL_WCC_DATA_DIR;
  } else {
    delete process.env.WCC_DATA_DIR;
  }
  // Clean up test data
  try {
    const { rmSync } = require('node:fs');
    rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  } catch {}
});

// ---------------------------------------------------------------------------
// 1. PIN Management Tests
// ---------------------------------------------------------------------------

describe('PIN Management', () => {
  // Must import after setting env
  let pinModule: typeof import('../security/pin.js');

  beforeEach(async () => {
    // Fresh import to reset state
    pinModule = await import('../security/pin.js');
    // Clean up any existing PIN
    try { pinModule.deletePin(); } catch {}
  });

  it('should report no PIN set initially', () => {
    assert.equal(pinModule.isPinSet(), false);
  });

  it('should set a PIN successfully', () => {
    const result = pinModule.setPin('1234');
    assert.ok(result.includes('已设置'));
    assert.equal(pinModule.isPinSet(), true);
  });

  it('should reject non-numeric PIN', () => {
    const result = pinModule.setPin('abcd');
    assert.ok(result.includes('必须是'));
  });

  it('should reject too-short PIN', () => {
    const result = pinModule.setPin('12');
    assert.ok(result.includes('必须是'));
  });

  it('should reject too-long PIN', () => {
    const result = pinModule.setPin('1234567');
    assert.ok(result.includes('必须是'));
  });

  it('should accept 6-digit PIN', () => {
    const result = pinModule.setPin('123456');
    assert.ok(result.includes('已设置'));
  });

  it('should verify correct PIN', () => {
    pinModule.setPin('5678');
    const result = pinModule.verifyPin('5678');
    assert.equal(result.ok, true);
    assert.ok(result.message.includes('成功'));
  });

  it('should reject incorrect PIN', () => {
    pinModule.setPin('5678');
    const result = pinModule.verifyPin('0000');
    assert.equal(result.ok, false);
    assert.ok(result.message.includes('错误'));
  });

  it('should unlock after successful verification', () => {
    pinModule.setPin('1234');
    assert.equal(pinModule.isUnlocked(), false);
    pinModule.verifyPin('1234');
    assert.equal(pinModule.isUnlocked(), true);
  });

  it('should lock when manually locked', () => {
    pinModule.setPin('1234');
    pinModule.verifyPin('1234');
    assert.equal(pinModule.isUnlocked(), true);
    pinModule.lock();
    assert.equal(pinModule.isUnlocked(), false);
  });

  it('should delete PIN', () => {
    pinModule.setPin('1234');
    assert.equal(pinModule.isPinSet(), true);
    pinModule.deletePin();
    assert.equal(pinModule.isPinSet(), false);
  });

  it('should report cooldown remaining after verification', () => {
    pinModule.setPin('1234');
    pinModule.verifyPin('1234');
    const remaining = pinModule.getCooldownRemaining();
    assert.ok(remaining > 0, `Expected positive cooldown, got ${remaining}`);
    assert.ok(remaining <= 1800, `Expected <= 1800s, got ${remaining}`);
  });
});

// ---------------------------------------------------------------------------
// 2. Pending Confirmation Tests
// ---------------------------------------------------------------------------

describe('Pending Confirmation', () => {
  let pendingModule: typeof import('../security/pending.js');

  beforeEach(async () => {
    pendingModule = await import('../security/pending.js');
  });

  it('should create a pending confirmation with a 4-char code', () => {
    const code = pendingModule.createPending({
      userPrompt: '删除 ./data',
      cwd: '/tmp/test',
      fromUserId: 'user1',
      contextToken: 'token1',
    });
    assert.equal(code.length, 4);
    assert.ok(/^[A-Z2-9]{4}$/.test(code), `Code should be uppercase alphanumeric: ${code}`);
  });

  it('should detect pending for a user', () => {
    pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'user2',
      contextToken: 't',
    });
    assert.equal(pendingModule.hasPending('user2'), true);
    assert.equal(pendingModule.hasPending('user3'), false);
  });

  it('should confirm with correct code', () => {
    const code = pendingModule.createPending({
      userPrompt: '删除文件',
      sdkSessionId: 'sess-123',
      cwd: '/tmp',
      fromUserId: 'user4',
      contextToken: 't',
    });
    const result = pendingModule.tryConfirm('user4', code);
    assert.ok(result !== null && result !== undefined, 'Should return pending entry');
    assert.equal(result!.userPrompt, '删除文件');
    assert.equal(result!.sdkSessionId, 'sess-123');
    assert.equal(pendingModule.hasPending('user4'), false, 'Should be removed after confirm');
  });

  it('should confirm case-insensitively', () => {
    const code = pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'user5',
      contextToken: 't',
    });
    const result = pendingModule.tryConfirm('user5', code.toLowerCase());
    assert.ok(result !== null && result !== undefined);
  });

  it('should cancel with "取消"', () => {
    pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'user6',
      contextToken: 't',
    });
    const result = pendingModule.tryConfirm('user6', '取消');
    assert.equal(result, null, 'Cancel should return null');
    assert.equal(pendingModule.hasPending('user6'), false);
  });

  it('should return undefined for wrong code', () => {
    pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'user7',
      contextToken: 't',
    });
    const result = pendingModule.tryConfirm('user7', 'ZZZZ');
    assert.equal(result, undefined, 'Wrong code should return undefined');
    assert.equal(pendingModule.hasPending('user7'), true, 'Should still be pending');
  });

  it('should return undefined when no pending exists', () => {
    const result = pendingModule.tryConfirm('nonexistent', 'ABCD');
    assert.equal(result, undefined);
  });

  it('should clear pending for a user', () => {
    pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'user8',
      contextToken: 't',
    });
    pendingModule.clearPending('user8');
    assert.equal(pendingModule.hasPending('user8'), false);
  });
});

// ---------------------------------------------------------------------------
// 3. Scanner Tests
// ---------------------------------------------------------------------------

describe('Scanner', () => {
  let scannerModule: typeof import('../security/scanner.js');

  beforeEach(async () => {
    scannerModule = await import('../security/scanner.js');
  });

  describe('Dangerous pattern detection', () => {
    it('should detect rm -rf /', () => {
      const result = scannerModule.scanForDangerousPatterns('rm -rf /tmp/data');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'critical');
    });

    it('should detect sudo', () => {
      const result = scannerModule.scanForDangerousPatterns('sudo apt install');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'high');
    });

    it('should detect dd if=', () => {
      const result = scannerModule.scanForDangerousPatterns('dd if=/dev/zero of=/dev/sda');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'critical');
    });

    it('should detect chmod 777', () => {
      const result = scannerModule.scanForDangerousPatterns('chmod -R 777 /var');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'high');
    });

    it('should detect kill -9', () => {
      const result = scannerModule.scanForDangerousPatterns('kill -9 1234');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'high');
    });

    it('should detect DROP TABLE', () => {
      const result = scannerModule.scanForDangerousPatterns('DROP TABLE users;');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'medium');
    });

    it('should detect reading .ssh keys', () => {
      const result = scannerModule.scanForDangerousPatterns('cat ~/.ssh/id_rsa');
      assert.equal(result.dangerous, true);
      assert.equal(result.level, 'high');
    });

    it('should NOT detect safe commands', () => {
      const result = scannerModule.scanForDangerousPatterns('ls -la && cat file.txt && git status');
      assert.equal(result.dangerous, false);
      assert.equal(result.matches.length, 0);
    });

    it('should NOT detect normal npm commands', () => {
      const result = scannerModule.scanForDangerousPatterns('npm install express && npm run build');
      assert.equal(result.dangerous, false);
    });
  });

  describe('Confirmation code detection', () => {
    it('should extract confirmation code from Claude output', () => {
      const text = `⚠️ 危险操作确认
操作: rm -rf ./node_modules
确认码: B3K7
回复此码确认执行，回复"取消"拒绝`;

      const code = scannerModule.containsConfirmationCode(text);
      assert.equal(code, 'B3K7');
    });

    it('should return null when no confirmation code present', () => {
      const text = 'This is a normal response with no confirmation code.';
      const code = scannerModule.containsConfirmationCode(text);
      assert.equal(code, null);
    });

    it('should handle various code formats', () => {
      const code1 = scannerModule.containsConfirmationCode('确认码:ABCD');
      assert.equal(code1, 'ABCD');

      const code2 = scannerModule.containsConfirmationCode('确认码：XYZ9');
      assert.equal(code2, 'XYZ9');
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Model Capabilities Tests
// ---------------------------------------------------------------------------

describe('Model Capabilities', () => {
  let capModule: typeof import('../claude/model-capabilities.js');

  beforeEach(async () => {
    capModule = await import('../claude/model-capabilities.js');
  });

  const testConfig = { workingDirectory: '/tmp' };

  describe('Exact table matches', () => {
    it('Claude models: image only', () => {
      const caps = capModule.getModelCapabilities('claude-sonnet-4-6', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, false);
      assert.equal(caps.video, false);
    });

    it('Gemini: all modalities', () => {
      const caps = capModule.getModelCapabilities('gemini-3.1-pro', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });

    it('GPT-5.5: all modalities', () => {
      const caps = capModule.getModelCapabilities('gpt-5.5', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });

    it('Claude 2.1: no multimodal', () => {
      const caps = capModule.getModelCapabilities('claude-2.1', testConfig);
      assert.equal(caps.image, false);
      assert.equal(caps.voice, false);
      assert.equal(caps.video, false);
    });

    it('DeepSeek V4: no multimodal', () => {
      const caps = capModule.getModelCapabilities('deepseek-v4-pro', testConfig);
      assert.equal(caps.image, false);
      assert.equal(caps.voice, false);
      assert.equal(caps.video, false);
    });

    it('Qwen3.5-Omni-Plus: all modalities', () => {
      const caps = capModule.getModelCapabilities('qwen3.5-omni-plus', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });

    it('Llama 4 Scout: image only', () => {
      const caps = capModule.getModelCapabilities('llama-4-scout', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, false);
      assert.equal(caps.video, false);
    });
  });

  describe('Provider prefix stripping', () => {
    it('should strip anthropic/ prefix', () => {
      const caps = capModule.getModelCapabilities('anthropic/claude-sonnet-4-6', testConfig);
      assert.equal(caps.image, true);
    });

    it('should strip google/ prefix', () => {
      const caps = capModule.getModelCapabilities('google/gemini-3.1-pro', testConfig);
      assert.equal(caps.voice, true);
    });
  });

  describe('Pattern fallback', () => {
    it('unknown gemini model → all modalities', () => {
      const caps = capModule.getModelCapabilities('gemini-9.0-ultra', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });

    it('unknown claude model (claude-4-xxx) → image only', () => {
      const caps = capModule.getModelCapabilities('claude-4-future-model', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, false);
    });
  });

  describe('Config override', () => {
    it('should use config.image override', () => {
      const config = { workingDirectory: '/tmp', modelCapabilities: { image: false } };
      const caps = capModule.getModelCapabilities('claude-sonnet-4-6', config);
      assert.equal(caps.image, false);
    });

    it('should use legacy multimodal boolean', () => {
      const config = { workingDirectory: '/tmp', modelCapabilities: { multimodal: false } };
      const caps = capModule.getModelCapabilities('gemini-3.1-pro', config);
      assert.equal(caps.image, false);
      assert.equal(caps.voice, false);
      assert.equal(caps.video, false);
    });

    it('specific capability overrides multimodal', () => {
      const config = {
        workingDirectory: '/tmp',
        modelCapabilities: { multimodal: false, voice: true },
      };
      const caps = capModule.getModelCapabilities('claude-sonnet-4-6', config);
      assert.equal(caps.image, false);   // from multimodal
      assert.equal(caps.voice, true);    // overridden
      assert.equal(caps.video, false);   // from multimodal
    });
  });

  describe('supportsMultimodal convenience', () => {
    it('returns true for image-capable models', () => {
      assert.equal(capModule.supportsMultimodal('claude-sonnet-4-6', testConfig), true);
    });

    it('returns false for non-image models', () => {
      assert.equal(capModule.supportsMultimodal('claude-2.1', testConfig), false);
    });
  });

  describe('getUnsupportedMessage', () => {
    it('generates helpful message for image-unsupported model', () => {
      const msg = capModule.getUnsupportedMessage('claude-2.1', 'image');
      assert.ok(msg.includes('不支持'));
      assert.ok(msg.includes('图片'));
    });
  });

  describe('Default behavior', () => {
    it('unknown model defaults to all supported', () => {
      const caps = capModule.getModelCapabilities('some-unknown-model', testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });

    it('undefined model defaults to all supported', () => {
      const caps = capModule.getModelCapabilities(undefined, testConfig);
      assert.equal(caps.image, true);
      assert.equal(caps.voice, true);
      assert.equal(caps.video, true);
    });
  });
});
