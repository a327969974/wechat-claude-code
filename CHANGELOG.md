# 更新日志

## feature/security-multimodal-v2

### ✅ 已完成

#### 1. 微信端 Claude Code 自定义模型

支持为微信端独立配置模型，与本地 Claude Code 使用不同模型。

**如何自定义：**
在工作目录下创建 `.claude/settings.json`：

```json
{
  "model": "DeepSeek-V4-Flash",
  "env": {
    "ANTHROPIC_BASE_URL": "https://your-api-proxy.com",
    "ANTHROPIC_API_KEY": "sk-your-api-key"
  }
}
```

修改文件：`src/claude/provider.ts`
- `readProjectModel()` — 读取项目 settings.json 的 model 字段
- `readClaudeSettingsEnv()` — 读取项目 env 注入 spawn 环境
- `createIsolatedConfig()` — 隔离项目配置，防止全局配置覆盖
- 优先级：session model > 项目 settings.json model > 不传 --model（用默认）

#### 2. 多模态模型检测（跳过图片识别）

根据当前模型自动判断是否支持图片/语音/视频，不支持时跳过下载并提示用户。

**配置方式：**
- 内置映射表覆盖 40+ 模型（`src/claude/model-capabilities.ts`）
- 自动检测 Claude Code 实际使用的模型（`src/claude/model-detector.ts`）
- 支持 config.json 手动覆盖：`config.modelCapabilities.multimodal`

**优先匹配逻辑：**
1. config.json 的 `modelCapabilities` 手动覆盖（最高优先级）
2. session.model（用户通过 /model 设置的模型）
3. 项目 `.claude/settings.json` 的 model 字段
4. 全局 Claude Code 设置的模型
5. 默认假设支持多模态

修改文件：`src/main.ts`、`src/wechat/media.ts`、`src/config.ts`

#### 3. 项目配置隔离（CLAUDE_CONFIG_DIR）

防止全局 `~/.claude/settings.json` 的 env 覆盖项目配置。

修改文件：`src/claude/provider.ts`
- 仅当项目有 `.claude/settings.json` 时才隔离
- 无项目配置时正常使用全局配置
- 不影响本地 Claude Code 的正常使用

---

### 🔧 待完成

#### 安全审查机制（需彻底重构）

当前实现基于 system prompt 注入 + `--dangerously-skip-permissions`，依赖模型自律，效果不可靠。

**重构方向：**
1. 去掉 `--dangerously-skip-permissions`，启用 Claude Code 自带的权限审查
2. 去掉 `-p` 参数，改用交互模式保持 stdin 打开
3. 监听 NDJSON 流中的权限请求事件，转发到微信端
4. 用户通过微信确认后，通过 stdin 回复确认
5. 实现完整的多轮确认流程

**关键技术点：**
- `spawn('claude', [...])` 不加 `-p`，进入交互模式
- `child.stdin.write('确认\n')` 回复用户确认
- 监听 `stop_reason: "end_turn"` 判断 Claude 是否在等待
- 监听 `permission_denials` 判断操作是否被阻止

**涉及文件需重构：**
- `src/claude/provider.ts` — 核心查询逻辑
- `src/main.ts` — 消息处理 + 确认流程
- `src/security/` — 安全模块
