## 项目概览

`ai-sync` 是一个基于 TypeScript 的 CLI 工具，用于在不同 AI 工具（如 Cursor、Claude Code、OpenCode 等）之间迁移 AI 配置（Commands、Skills、Rules、MCP）

- **技术栈**: TypeScript、Node.js (ESM)、pnpm、Vitest、Oxlint、dprint、tsup
- **核心逻辑**: 位于 `src/lib/`，包含迁移器和转换器

## 文件结构

- `src/index.ts`: CLI 入口点
- `src/lib/configs/`: 工具特定配置
- `src/lib/converters/`: 数据格式转换逻辑（例如 Markdown 到 TOML）
- `src/lib/migrators/`: 每个工具的高级迁移逻辑
- `src/lib/utils/`: 共享工具函数（文件 I/O、Logger 等）
- `tests/`: Vitest 测试套件

## 特殊说明

- 添加新工具支持时，更新 `src/lib/configs/` 并实现必要的迁移器/转换器
- 参考 `docs/sync-rules.md` 了解特定工具配置路径和转换逻辑
- 如果在代码中发现 `// @TODO` 或 `// FIXME`，在任务范围内解决它们

---

## CLI 交互规则

- 支持交互式选择和命令行参数两种模式
- 无参数时进入完全交互式选择
- 有参数时快速执行，跳过交互
- 工具选择支持多选，逗号分隔
- 支持 -s 指定源目录、-t 指定目标工具、-y 自动覆盖等参数

## 配置加载规则

- 自动查找家目录或指定目录中的 ai-sync.config.js 配置文件
- 支持 CommonJS 和 ESM 格式
- 支持 package.json 中的 ai-sync 字段配置
- 自定义配置与默认配置合并，自定义配置优先级更高

## Rules 优先级规则

同步时按以下顺序优先选择规则源：
`~.claude/{CLAUDE.md,AGENTS.md}`

> 注意：不再向 Cursor 迁移 Rules，因为 Cursor 已支持自动检测 `~/.claude/CLAUDE.md`

## Commands 转换总结对比

| 特性        | Gemini CLI           | Cursor                | Claude Code                         | CodeBuddy                           | OpenCode                       | Codex CLI                          |
| ----------- | -------------------- | --------------------- | ----------------------------------- | ----------------------------------- | ------------------------------ | ---------------------------------- |
| 文件格式    | TOML                 | Markdown              | Markdown                            | Markdown                            | Markdown / JSON                | TOML / YAML                        |
| 项目位置    | `.gemini/commands/`  | `.cursor/commands/`   | `.claude/commands/`                 | `.codebuddy/commands/`              | `.opencode/commands/`          | `.codex/prompts/`                  |
| 全局位置    | `~/.gemini/commands` | `~/.cursor/commands/` | `~/.claude/commands/`               | `~/.codebuddy/commands/`            | `~/.config/opencode/commands/` | `~/.codex/prompts/`                |
| 参数语法    | `{{args}}`           | 无特殊语法            | `$ARGUMENTS`, `$1`, `$2`            | `$ARGUMENTS`, `$1`, `$2`            | `$ARGUMENTS`, `$1`, `$2`       | `$ARGUMENTS`, `$1`, `$2`, 命名参数 |
| Shell执行   | `!{command}`         | 不支持                | `!`command`` (需声明 allowed-tools) | `!`command`` (需声明 allowed-tools) | `!`command`` (无需声明)        | 配置文件白名单                     |
| 文件引用    | `@{filepath}`        | 不支持                | `@filename`                         | `@filename`                         | `@filename`                    | `@filename`                        |
| 命名空间    | 子目录               | 子目录                | 子目录                              | 子目录                              | 子目录                         | 子目录                             |
| Frontmatter | 不支持               | 不支持                | 支持                                | 支持                                | 支持                           | 支持                               |

## Skills

各家基本一致，都是符合 Claude Code 技能模块规范的 Markdown 文件

默认从 `~/.agents/skills/` 读取（`-s` 时读指定根目录的 `.agents/skills/`），只在所选工具的目标路径空闲时创建链接。正确链接直接跳过；同名文件、目录、其他链接和断链保留，`-y` 也不覆盖。目标和源是同一目录时跳过

旧 Claude 技能由用户手动迁移。已指回旧 Claude 源或目标目录的源条目跳过，不反向建立链接

配置 `tools.<tool>.skills.symlink: false` 回退复制模式时会自动解除遗留链接，避免沿链接写穿源（Windows 上目录使用 junction，无需管理员权限）

## MCP

### 优先级规则

同步时按以下顺序优先选择 MCP 源：
`~/.claude.json`（Claude Code MCP 配置文件，默认）

### OpenCode

`~/.config/opencode/opencode.jsonc`

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "context7-mcp": {
      "type": "local",
      "command": [
        "npx",
        "-y",
        "@upstash/context7-mcp"
      ],
      "environment": {
        "CONTEXT7_API_KEY": "{env:CONTEXT7_API_KEY}"
      },
      "enabled": true
    },
    "figma-mcp": {
      "type": "remote",
      "url": "https://mcp.figma.com/mcp",
      "enabled": true
    },
    "apifox-mcp": {
      "type": "local",
      "command": [
        "npx",
        "apifox-mcp-server",
        "--project-id=xxx",
        "{env:APIFOX_ACCESS_TOKEN}"
      ],
      "enabled": true
    }
  }
}
```

### Claude Code

`~/.claude.json`

```json
{
  "mcpServers": {
    "lsp-mcp": {
      "type": "http",
      "url": "http://127.0.0.1:9527/mcp"
    },
    "context7-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "@upstash/context7-mcp"
      ],
      "env": {
        "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY}"
      }
    }
  }
}
```

### Gemini

`~/.gemini/settings.json`

```json
{
  "mcpServers": {
    "context7-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "@upstash/context7-mcp"
      ],
      "env": {
        "CONTEXT7_API_KEY": "$CONTEXT7_API_KEY"
      }
    },
    "lsp-mcp": {
      "httpUrl": "http://127.0.0.1:9527/mcp",
      "type": "streamable-http"
    }
  }
}
```

### IFlow

同 Gemini，目录换成 `~/.iflow/settings.json`

### CodeX

`~/.codex/config.toml`

```toml
[mcp_servers.context7-mcp]
command = "npx"
args = [
  "-y",
  "@upstash/context7-mcp",
]
env_vars = ["CONTEXT7_API_KEY"]

[mcp_servers.figma]
url = "https://mcp.figma.com/mcp"
http_headers = { X-Figma-Region = "us-east-1" }
```

### Cursor

`~/.cursor/mcp.json`

```json
{
  "mcpServers": {
    "context7-mcp": {
      "command": "npx",
      "args": [
        "@upstash/context7-mcp"
      ]
    },
    "figma-mcp": {
      // sse 直接写 url
      "url": "http://192.168.5.176:3845/sse"
    },
    "ref-mcp": {
      // HTTPStreamable
      "type": "http",
      "url": "https://api.ref.tools/mcp?apiKey=ref-73eda307015b69d3e6d9"
    }
  }
}
```

### CodeBuddy

`~/.codebuddy/.mcp.json`

```json
{
  "mcpServers": {
    "lsp-mcp": {
      "type": "http",
      "url": "http://127.0.0.1:9527/mcp"
    },
    "context7-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "@upstash/context7-mcp"
      ],
      "env": {
        "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY}"
      }
    }
  }
}
```

> **注意**: CodeBuddy 的配置与 Claude Code 完全一致，包括 Hooks 支持。配置文件路径为 `~/.codebuddy/.mcp.json` 或项目级别的 `.codebuddy/.mcp.json`

### ZCode

`~/.zcode/cli/config.json`（注意比其他工具多一层 `cli/` 子目录），使用 `mcp.servers` 两层嵌套而非 `mcpServers`

```json
{
  "mcp": {
    "servers": {
      "context7-mcp": {
        "command": "npx",
        "args": [
          "-y",
          "@upstash/context7-mcp"
        ],
        "env": {
          "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY}"
        }
      },
      "figma-mcp": {
        "type": "http",
        "url": "https://mcp.figma.com/mcp"
      }
    }
  }
}
```

> **注意**: ZCode 的本地/远程 server 字段与 Claude Code 基本一致，仅外层结构不同；远程配置的 `httpUrl` 需归一化为 `url`。兼容回退位置为 `~/.agents/mcp.json`（`mcpServers` 结构），但同一作用域下 `.zcode` 有配置时 `.agents` 会被整体跳过

### Pi

Pi（pi-mono）0.99+ 内置原生 MCP；subagents 由第三方插件提供；路径原则是「有跨工具标准的用标准目录，pi 专属的用 `~/.pi/agent/`」：

| 类型         | 路径                    | 说明                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP          | `~/.pi/agent/mcp.json`  | pi 原生 MCP 仅读此文件（及项目级 `.pi/mcp.json`），不读 `~/.config/mcp/mcp.json`；`mcpServers` 结构与 Claude Code 一致，仅为 `mcp.figma.com` 注入 `oauth.clientName: "Claude Code"`（Figma 只接受知名客户端注册）；同步时保留已有条目里的 `exposure/toolExposure/enabled/description/timeout/cwd/oauth/auth`（`/mcp`、`pi mcp add` 里改的设置）。安装 `pi-mcp-adapter` 会整体替换内置 MCP，须从 pi packages 移除 |
| Skills       | `~/.agents/skills/`     | pi 原生读取的 Agent Skills 标准目录（跨工具共享），也可用 `~/.pi/agent/skills/`                                                                                                                                                                                                                                                                                                                                  |
| Commands     | `~/.pi/agent/prompts/`  | prompt template，Markdown + frontmatter（`description`、`argument-hint`），参数语法 `$ARGUMENTS` / `$1` / `${1:-default}` 是 Claude 语法的超集；转换时丢弃 `allowed-tools`、`model` 等 Claude 专属字段                                                                                                                                                                                                           |
| Instructions | `~/.pi/agent/AGENTS.md` | pi 全局 context 文件                                                                                                                                                                                                                                                                                                                                                                                             |
| Agents       | `~/.pi/agent/agents/`   | pi-subagents 插件的 agent 定义（YAML frontmatter + 系统提示）；转换时工具名映射（`Glob` → `find`，无法映射的丢弃），`model` 仅保留完整模型 ID、别名（`sonnet` 等）丢弃后继承默认模型                                                                                                                                                                                                                             |

> **注意**: Pi 的 subagents 行为配置位于 `~/.pi/agent/extensions/subagent/config.json`，属于本机行为设置，不参与同步

### Antigravity

Antigravity（CLI / App / IDE）统一使用 `~/.gemini/config/` 作为主推全局目录，路径选择同时避开多文件叠加与优先级倒挂：

| 类型         | 路径                               | 说明                                                                                                                                                                                                                                                       |
| ------------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP          | `~/.gemini/config/mcp_config.json` | 唯一全局 MCP 路径（不读 `~/.gemini/settings.json`）；远程字段用 `serverUrl`，`enabled` 转为 `disabled`，按官方 schema 白名单过滤无关字段，并保留本机侧 `tools`/`timeoutSeconds`/`enabledTools`/`disabledTools`/`oauth`/`authProviderType`/`cwd`/`disabled` |
| Skills       | `~/.gemini/config/skills/`         | 官方主推且 CLI / App / IDE 通用，优先级低于项目级 `.agents/skills/`（避免 `~/.gemini/antigravity-cli/skills/` 与 `~/.gemini/skills/` 在 CLI 中反压项目级技能）                                                                                             |
| Instructions | `~/.gemini/GEMINI.md`              | 与 Gemini CLI 共用同一文件；Antigravity 会累加所有全局规则文件，不另写 `~/.gemini/config/GEMINI.md` 以防双份注入                                                                                                                                           |
| Agents       | `~/.gemini/config/agents/`         | 使用通用转换仅保留 `name`/`description`，剥离 Claude `tools`/`model`（Antigravity 官方文档明确指出未映射工具名会导致 subagent 卡死）                                                                                                                       |

> **注意**: Antigravity 无独立 `commands/` 目录（Skills 自动暴露为 `/<skill-name>`）；`~/.gemini/antigravity-cli/settings.json` 为本机设置、`~/.gemini/config/hooks.json` 事件与工具协议独立，均不参与同步

## 注意事项规则

- OpenCode 对 Claude Skills 兼容性有限，某些高级字段会被忽略
- 路径处理需正确处理 `~` 展开和跨平台路径分隔符
- 默认使用家目录 `~` 作为配置源探测目录
- MCP 配置统一使用 Claude Code 的 `~/.claude.json` 作为源配置名
- OpenCode MCP 配置的 `command` 字段需转换为数组格式
- Gemini/IFlow 的远程 MCP 需使用 `httpUrl` 字段而非 `url`
- OpenCode MCP 配置需添加 `type` 和 `enabled` 字段
- 环境变量传递方式在不同工具间存在差异，需注意转换规则
- **CodeBuddy 与 Claude Code 配置完全兼容**，支持所有 Claude Code 的特性（Commands、Skills、Rules、MCP、Hooks）
- CodeBuddy 的配置目录为 `~/.codebuddy`，Rule 文件为 `CODEBUDDY.md`，MCP 配置为 `.mcp.json`
- **ZCode 的 Commands / Skills / Agents 与 Claude Code 格式兼容**，直接复制即可；指令文件为 `~/.zcode/AGENTS.md`
- ZCode 用户级 MCP/Hooks 配置位于 `~/.zcode/cli/config.json`（多一层 `cli/` 子目录），MCP 使用 `mcp.servers` 嵌套结构
- ZCode Hooks 需包装为 `hooks.events` 结构并显式 `hooks.enabled: true`，仅迁移双方兼容的事件（SessionStart / UserPromptSubmit / PreToolUse / PermissionRequest / PostToolUse / PostToolUseFailure / Stop 的交集），Claude 专属事件（PreCompact / Notification / SubagentStop）与 permissions 不迁移
