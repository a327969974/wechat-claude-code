/**
 * Model capability detection — comprehensive multimodal LLM support table.
 *
 * Built-in mapping of known models → image / voice / video capabilities.
 * Config override (modelCapabilities) takes precedence.
 *
 * Source: 2026-06 LLM multimodal capability comparison table.
 */

import type { Config } from '../config.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ModelCapabilities {
  image: boolean;   // 📷 图片输入
  voice: boolean;   // 🎤 语音输入
  video: boolean;   // 🎥 视频输入
}

// ---------------------------------------------------------------------------
// Built-in model capability table
// ---------------------------------------------------------------------------

/**
 * Compact model capability table.
 * Key: model name (lowercase, without provider prefix)
 * Value: [image, voice, video]
 */
const MODEL_TABLE: Record<string, [boolean, boolean, boolean]> = {
  // [image, voice, video]
  // Mimo (proxy service — supports multimodal via proxy)
  'mimo-v2.5':             [true,  false, false],
  'mimo-v2.5-pro':         [true,  false, false],
  // GPT
  'gpt-5.5':               [true,  true,  true ],
  'claude-opus-4-8':       [true,  false, false],
  'claude-opus-4-7':       [true,  false, false],
  'claude-opus-4-6':       [true,  false, false],
  'claude-sonnet-4-6':     [true,  false, false],
  'claude-sonnet-4-5':     [true,  false, false],
  'claude-haiku-4-5':      [true,  false, false],
  'claude-sonnet-3-5':     [true,  false, false],
  'claude-3-5-sonnet':     [true,  false, false],
  'claude-3-opus':         [true,  false, false],
  'claude-3-sonnet':       [true,  false, false],
  'claude-3-haiku':        [true,  false, false],
  'claude-3-5-haiku':      [true,  false, false],
  'claude-fable-5':        [true,  false, false],
  'claude-2.1':            [false, false, false],
  'claude-2.0':            [false, false, false],
  'claude-2':              [false, false, false],
  'claude-instant-1.2':    [false, false, false],
  'claude-instant-1':      [false, false, false],
  'gemini-3.1-pro':        [true,  true,  true ],
  'gemini-3.5-flash':      [true,  true,  true ],
  'gemini-2.5-pro':        [true,  true,  true ],
  'gemini-2.5-flash':      [true,  true,  true ],
  'gemini-2.0-flash':      [true,  true,  true ],
  'grok-4.3':              [true,  true,  true ],
  'grok-3':                [true,  false, false],
  'qwen3.5-omni-plus':     [true,  true,  true ],
  'qwen3.5-max':           [true,  false, true ],
  'qwen-vl-max':           [true,  false, false],
  'qwen-vl-plus':          [true,  false, false],
  'wenxin-5.0':            [true,  true,  true ],
  'ernie-4.5-8k':          [true,  true,  false],
  'doubao-seed-2.0-pro':   [true,  true,  false],
  'doubao-1.5-pro':        [true,  false, false],
  'glm-5.1':               [false, false, false],
  'glm-4v':                [true,  false, false],
  'kimi-k2.6':             [false, false, false],
  'kimi-vl':               [true,  false, false],
  'deepseek-v4-pro':       [false, false, false],
  'deepseek-v4-flash':     [false, false, false],
  'deepseek-v3':           [false, false, false],
  'deepseek-vl2':          [true,  false, false],
  'llama-4-maverick':      [true,  false, false],
  'llama-4-scout':         [true,  false, false],
  'llama-3.2-11b-vision':  [true,  false, false],
  'qwen3.5-397b':          [true,  false, true ],
  'qwen2.5-vl-72b':        [true,  false, false],
  'qwen2-vl-72b':          [true,  false, false],
  'mistral-large-3':       [false, false, false],
  'mistral-small-3.1':     [true,  false, false],
};

// ---------------------------------------------------------------------------
// Pattern-based fallback matching
// ---------------------------------------------------------------------------

/**
 * Pattern-based fallback for models not in the explicit table.
 * Patterns are checked in order; first match wins.
 */
const PATTERN_RULES: Array<{ regex: RegExp; caps: ModelCapabilities }> = [
  // Mimo (proxy service) → image only
  { regex: /mimo/,                          caps: { image: true,  voice: false, video: false } },
  // Claude 3/4/Fable → image only
  { regex: /claude-(3|4|fable)/,           caps: { image: true,  voice: false, video: false } },
  // Gemini → all modalities
  { regex: /gemini/,                        caps: { image: true,  voice: true,  video: true  } },
  // GPT-4o/5 → all modalities
  { regex: /gpt-(4o|5)/,                   caps: { image: true,  voice: true,  video: true  } },
  // Qwen VL / Omni → image (+ voice for omni)
  { regex: /qwen.*(?:vl|omni)/i,           caps: { image: true,  voice: true,  video: false } },
  // Llama vision models
  { regex: /llama.*vision/i,               caps: { image: true,  voice: false, video: false } },
  // DeepSeek VL
  { regex: /deepseek.*vl/i,                caps: { image: true,  voice: false, video: false } },
  // GLM-4v
  { regex: /glm-4v/i,                      caps: { image: true,  voice: false, video: false } },
  // Kimi VL
  { regex: /kimi.*vl/i,                    caps: { image: true,  voice: false, video: false } },
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Look up a model's multimodal capabilities.
 *
 * Priority:
 * 1. Config override (modelCapabilities)
 * 2. Built-in table (exact match)
 * 3. Pattern-based fallback
 * 4. Default: all supported (backward compatible)
 */
export function getModelCapabilities(model: string | undefined, config: Config): ModelCapabilities {
  // 1. Config override — specific capabilities take precedence over multimodal
  const cfgCaps = config.modelCapabilities;
  if (cfgCaps) {
    // Legacy multimodal boolean serves as the base default
    const base = cfgCaps.multimodal ?? true;
    // Specific overrides (image/voice/video) take precedence
    return {
      image: cfgCaps.image ?? base,
      voice: cfgCaps.voice ?? base,
      video: cfgCaps.video ?? base,
    };
  }

  // 2. Normalize model name (strip provider prefix)
  // e.g. "anthropic/claude-sonnet-4-6" → "claude-sonnet-4-6"
  const normalized = model?.split('/').pop()?.toLowerCase().trim() ?? '';
  if (!normalized) return { image: true, voice: true, video: true };

  // 3. Exact table lookup
  const entry = MODEL_TABLE[normalized];
  if (entry) {
    return { image: entry[0], voice: entry[1], video: entry[2] };
  }

  // 4. Pattern-based fallback
  for (const rule of PATTERN_RULES) {
    if (rule.regex.test(normalized)) {
      return { ...rule.caps };
    }
  }

  // 5. Default: assume all supported (backward compatible)
  return { image: true, voice: true, video: true };
}

/**
 * Convenience: check if a model supports image input.
 */
export function supportsMultimodal(model: string | undefined, config: Config): boolean {
  return getModelCapabilities(model, config).image;
}

/**
 * Get a user-friendly message explaining why a media type was skipped.
 */
export function getUnsupportedMessage(model: string | undefined, mediaType: 'image' | 'voice' | 'video'): string {
  const name = model ?? '当前模型';
  const labels = { image: '图片', voice: '语音', video: '视频' };
  const caps = getModelCapabilities(model, { workingDirectory: '', modelCapabilities: {} });
  const supported: string[] = [];
  if (caps.image) supported.push('图片');
  if (caps.voice) supported.push('语音');
  if (caps.video) supported.push('视频');

  const supportStr = supported.length > 0 ? `当前模型支持: ${supported.join('、')}` : '当前模型不支持任何多媒体输入';

  return `⚠️ 模型 ${name} 不支持${labels[mediaType]}分析。\n\n${supportStr}\n\n如需处理${labels[mediaType]}，请切换到支持的模型：\n/model <模型名称>`;
}
