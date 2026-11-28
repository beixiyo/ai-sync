import { convertToUniversalAgent } from '../converters/agent'
import { convertToAntigravityFormat, preserveAntigravityServerSettings } from '../converters/mcp'
import type { ToolConfig } from '../types/config'

/**
 * Antigravity (CLI / App / IDE) 全局配置
 *
 * 路径策略（避免官方多路径叠加与优先级倒挂）：
 * - Skills: 写入官方全端主推的 `~/.gemini/config/skills`，避免 `~/.gemini/antigravity-cli/skills`
 *   在 CLI 中优先级高于项目级 `.agents/skills/` 且 App/IDE 不读的问题
 * - Instructions: 复用 `~/.gemini/GEMINI.md`（与 gemini 共用单文件），避免另写 `~/.gemini/config/GEMINI.md`
 *   导致 Antigravity 累加加载两份相同的全局规则
 * - MCP: 写入 `~/.gemini/config/mcp_config.json`，白名单过滤无关字段并保留本机侧配置
 * - Agents: 写入 `~/.gemini/config/agents`，仅保留 name/description，剥离 Claude 工具名防止 subagent 卡死
 */
export const antigravityConfig: ToolConfig = {
  name: 'Antigravity',
  commands: {},
  skills: {
    source: '.agents/skills',
    target: '~/.gemini/config/skills',
  },
  instructions: {
    source: '.claude/CLAUDE.md',
    target: '~/.gemini/GEMINI.md',
  },
  mcp: {
    source: '.claude.json',
    target: '~/.gemini/config/mcp_config.json',
    transform: convertToAntigravityFormat,
    preserveExisting: preserveAntigravityServerSettings,
  },
  agents: {
    source: '.claude/agents',
    target: '~/.gemini/config/agents',
    transform: convertToUniversalAgent,
  },
  supported: ['skills', 'instructions', 'mcp', 'agents'],
}
