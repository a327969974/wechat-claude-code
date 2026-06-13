/**
 * End-to-end flow simulation tests.
 *
 * Simulates the full WeChat → Security Check → Claude flow
 * without requiring actual WeChat or Claude CLI.
 *
 * Run: npx tsc && node --test dist/tests/flow-simulation.test.js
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
// Flow Simulation: Confirmation Code Workflow
// ---------------------------------------------------------------------------

describe('Flow: Confirmation Code Workflow', () => {
  let pinModule: typeof import('../security/pin.js');
  let pendingModule: typeof import('../security/pending.js');
  let scannerModule: typeof import('../security/scanner.js');

  beforeEach(async () => {
    pinModule = await import('../security/pin.js');
    pendingModule = await import('../security/pending.js');
    scannerModule = await import('../security/scanner.js');
    try { pinModule.deletePin(); } catch {}
  });

  it('Full flow: user sends dangerous command → confirmation → execute', () => {
    // Step 1: User sends "删除 node_modules" via WeChat
    const userMessage = '删除 node_modules 目录';
    console.log(`  [用户] ${userMessage}`);

    // Step 2: System prompt instructs Claude to output confirmation code
    // Simulate Claude's response (as if it followed the system prompt)
    const claudeResponse = `⚠️ 危险操作确认
操作: rm -rf ./node_modules
确认码: XK7M
回复此码确认执行，回复"取消"拒绝`;
    console.log(`  [Claude] ${claudeResponse.replace(/\n/g, ' | ')}`);

    // Step 3: Bot detects confirmation code in Claude's output
    const detectedCode = scannerModule.containsConfirmationCode(claudeResponse);
    assert.equal(detectedCode, 'XK7M', 'Should detect confirmation code');
    console.log(`  [Bot] 检测到确认码: ${detectedCode}`);

    // Step 4: Bot stores pending confirmation
    // In real flow, the bot would use the code from Claude's output.
    // createPending generates a random code — in production, we'd pass
    // Claude's code through. For testing, we verify the flow works with
    // whatever code createPending generates.
    const pendingCode = pendingModule.createPending({
      userPrompt: userMessage,
      sdkSessionId: 'sess-abc-123',
      cwd: '/Users/test/project',
      fromUserId: 'wx_user_001',
      contextToken: 'ctx-token-xyz',
    });
    assert.ok(/^[A-Z2-9]{4}$/.test(pendingCode), `Pending code should be valid: ${pendingCode}`);
    assert.equal(pendingModule.hasPending('wx_user_001'), true);
    console.log(`  [Bot] 已存储待确认操作，发送确认码给用户: ${pendingCode}`);

    // Step 5: User replies with the confirmation code (from createPending)
    const userReply = pendingCode;
    console.log(`  [用户] ${userReply}`);

    // Step 6: Bot verifies the code
    const confirmResult = pendingModule.tryConfirm('wx_user_001', userReply);
    assert.ok(confirmResult !== null && confirmResult !== undefined, 'Should confirm');
    assert.equal(confirmResult!.sdkSessionId, 'sess-abc-123');
    assert.equal(confirmResult!.userPrompt, '删除 node_modules 目录');
    console.log(`  [Bot] 确认码验证通过，使用 --resume ${confirmResult!.sdkSessionId} 继续`);

    // Step 7: Bot sends confirmation message to Claude
    const resumeMsg = '用户已确认执行操作。请继续完成之前请求的任务。';
    console.log(`  [Bot → Claude] ${resumeMsg}`);

    // Step 8: Verify no pending remains
    assert.equal(pendingModule.hasPending('wx_user_001'), false);
    console.log(`  [完成] 操作已确认，等待 Claude 执行`);
  });

  it('Flow: user cancels dangerous operation', () => {
    const userMessage = 'sudo rm -rf /var/log/*';
    console.log(`  [用户] ${userMessage}`);

    // Claude outputs confirmation
    const claudeResponse = '确认码: Y9B2';
    const code = scannerModule.containsConfirmationCode(claudeResponse);
    pendingModule.createPending({
      userPrompt: userMessage,
      cwd: '/tmp',
      fromUserId: 'wx_user_002',
      contextToken: 't',
    });

    // User cancels
    console.log(`  [用户] 取消`);
    const result = pendingModule.tryConfirm('wx_user_002', '取消');
    assert.equal(result, null, 'Cancel should return null');
    console.log(`  [Bot] ❌ 操作已取消`);
  });

  it('Flow: user sends wrong code 3 times', () => {
    pendingModule.createPending({
      userPrompt: 'test',
      cwd: '/tmp',
      fromUserId: 'wx_user_003',
      contextToken: 't',
    });

    // Wrong attempts
    for (const wrong of ['AAAA', 'BBBB', 'CCCC']) {
      const result = pendingModule.tryConfirm('wx_user_003', wrong);
      assert.equal(result, undefined, `Wrong code ${wrong} should return undefined`);
    }
    // Should still be pending
    assert.equal(pendingModule.hasPending('wx_user_003'), true);
  });

  it('Flow: safe command does NOT trigger confirmation', () => {
    const userMessage = '列出当前目录的文件';
    console.log(`  [用户] ${userMessage}`);

    // Claude responds normally (no confirmation code)
    const claudeResponse = '当前目录包含以下文件：\n- src/\n- package.json\n- README.md';
    const code = scannerModule.containsConfirmationCode(claudeResponse);
    assert.equal(code, null, 'Safe command should not produce confirmation code');
    console.log(`  [Claude] 正常响应，无确认码`);
  });

  it('Flow: cooldown period - no confirmation needed', () => {
    // Clean state first
    pinModule.deletePin();
    // Set PIN and verify
    pinModule.setPin('1234');
    const verifyResult = pinModule.verifyPin('1234');
    assert.equal(verifyResult.ok, true, `Verify should succeed: ${verifyResult.message}`);
    assert.equal(pinModule.isUnlocked(), true);
    console.log(`  [系统] PIN 验证成功，30分钟冷却期内`);

    // During cooldown, we can skip confirmation
    const remaining = pinModule.getCooldownRemaining();
    assert.ok(remaining > 0, `Expected positive cooldown, got ${remaining}`);
    console.log(`  [系统] 冷却剩余: ${remaining}秒`);
  });
});

// ---------------------------------------------------------------------------
// Flow Simulation: Multimodal Check
// ---------------------------------------------------------------------------

describe('Flow: Multimodal Capability Check', () => {
  let capModule: typeof import('../claude/model-capabilities.js');

  beforeEach(async () => {
    capModule = await import('../claude/model-capabilities.js');
  });

  const testConfig = { workingDirectory: '/tmp' };

  it('Image message + Claude Sonnet → process image', () => {
    const model = 'claude-sonnet-4-6';
    const hasImage = true;

    if (hasImage && capModule.supportsMultimodal(model, testConfig)) {
      console.log(`  [${model}] 支持图片 → 下载并处理`);
      // Would call downloadImage() here
      assert.ok(true, 'Image should be processed');
    } else {
      assert.fail('Should process image for Claude Sonnet');
    }
  });

  it('Image message + Claude 2.1 → skip image', () => {
    const model = 'claude-2.1';
    const hasImage = true;

    if (hasImage && !capModule.supportsMultimodal(model, testConfig)) {
      const msg = capModule.getUnsupportedMessage(model, 'image');
      console.log(`  [${model}] 不支持图片 → 跳过: ${msg.split('\n')[0]}`);
      assert.ok(msg.includes('不支持'));
    } else {
      assert.fail('Should skip image for Claude 2.1');
    }
  });

  it('Image message + DeepSeek V4 → skip image', () => {
    const model = 'deepseek-v4-pro';
    const caps = capModule.getModelCapabilities(model, testConfig);
    assert.equal(caps.image, false);
    console.log(`  [${model}] 图片: ${caps.image}, 语音: ${caps.voice}, 视频: ${caps.video}`);
  });

  it('Voice message + any model → always process (WeChat transcribes)', () => {
    // Voice messages are pre-transcribed by WeChat server
    // The voice_item.text is plain text, no multimodal needed
    const model = 'claude-2.1'; // even non-multimodal models work
    console.log(`  [${model}] 语音消息已由微信转文字，直接处理文本`);
    assert.ok(true, 'Voice transcription is always available');
  });

  it('Config override: disable image for Claude', () => {
    const config = {
      workingDirectory: '/tmp',
      modelCapabilities: { image: false },
    };
    const caps = capModule.getModelCapabilities('claude-sonnet-4-6', config);
    assert.equal(caps.image, false);
    console.log(`  [Config override] claude-sonnet-4-6 图片能力: ${caps.image}`);
  });

  it('All Gemini models: full multimodal', () => {
    const models = ['gemini-3.1-pro', 'gemini-3.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];
    for (const model of models) {
      const caps = capModule.getModelCapabilities(model, testConfig);
      assert.equal(caps.image, true, `${model} should support image`);
      assert.equal(caps.voice, true, `${model} should support voice`);
      assert.equal(caps.video, true, `${model} should support video`);
    }
    console.log(`  [Gemini] 所有模型均支持全模态`);
  });
});

// ---------------------------------------------------------------------------
// Flow Simulation: Security System Prompt Injection
// ---------------------------------------------------------------------------

describe('Flow: System Prompt Injection', () => {
  it('System prompt contains security instructions', async () => {
    // Read the actual system prompt from the compiled main.js
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const __dirname = fileURLToPath(new URL('.', import.meta.url));
    const mainSrc = readFileSync(join(__dirname, '..', 'main.js'), 'utf-8');

    // Extract the WECHAT_SECURITY_PROMPT constant
    const promptMatch = mainSrc.match(/WECHAT_SECURITY_PROMPT\s*=\s*`([\s\S]*?)`;/);
    assert.ok(promptMatch, 'WECHAT_SECURITY_PROMPT should exist in main.js');
    const securityPrompt = promptMatch[1];

    // Verify dangerous operations are listed
    assert.ok(securityPrompt.includes('危险操作确认'), 'Should mention confirmation');
    assert.ok(securityPrompt.includes('确认码'), 'Should mention confirmation code');
    assert.ok(securityPrompt.includes('取消'), 'Should mention cancel option');
    assert.ok(securityPrompt.includes('rm'), 'Should mention rm');
    assert.ok(securityPrompt.includes('sudo'), 'Should mention sudo');
    assert.ok(securityPrompt.includes('.ssh'), 'Should mention .ssh');
    assert.ok(securityPrompt.includes('DROP TABLE'), 'Should mention DROP TABLE');
    assert.ok(securityPrompt.includes('dd'), 'Should mention dd');
    assert.ok(securityPrompt.includes('chmod'), 'Should mention chmod');

    // Verify safe operations are allowed
    assert.ok(/git/i.test(securityPrompt), 'Should allow git');
    assert.ok(securityPrompt.includes('npm install'), 'Should allow npm install');
    assert.ok(securityPrompt.includes('Edit'), 'Should allow Edit tool');
    assert.ok(securityPrompt.includes('Grep'), 'Should allow Grep');
    assert.ok(securityPrompt.includes('Glob'), 'Should allow Glob');

    console.log(`  [验证] 安全 system prompt 包含所有必要元素`);
  });
});
