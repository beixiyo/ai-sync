#!/usr/bin/env node

/**
 * IDE Rules 迁移脚本主入口
 * 支持将 Claude/Cursor 的配置迁移到其他 AI 工具
 */

import chalk from 'chalk'
import inquirer from 'inquirer'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { ConfigType, ToolConfig, ToolKey } from './lib/config'
import { getToolChoiceList, INTERNAL_CONFIG, isConfigTypeSupported } from './lib/config'
import { loadUserConfig, mergeConfigs } from './lib/customConfig'
import { AgentsMigrator } from './lib/migrators/agents'
import type { BaseMigrator } from './lib/migrators/base'
import { CommandsMigrator } from './lib/migrators/commands'
import { InstructionsMigrator } from './lib/migrators/instructions'
import { MCPMigrator } from './lib/migrators/mcp'
import { SettingsMigrator } from './lib/migrators/settings'
import { SkillsMigrator } from './lib/migrators/skills'
import {
  expandHome,
  getAgentsSourcePath,
  getCommandsSourcePath,
  getInstructionsSourcePath,
  getMCPSourcePath,
  getSettingsSourcePath,
  getSkillsSourcePath,
  resolveSourceDir,
} from './lib/path'
import { removeBrokenSymlinks } from './lib/utils/file'
import type { MigrationResults } from './lib/utils/logger'
import { Logger } from './lib/utils/logger'

/**
 * 打印帮助信息
 */
function printHelp(): void {
  console.log(chalk.cyan('AI Config 迁移脚本 (AI Config Migration)\n'))
  console.log('用法 (Usage): pnpm migrate [options]\n')
  console.log('选项 (Options):')
  console.log('  -s, --source <dir>     源根目录 (Source root)（默认：~；Skills 读取 <dir>/.agents/skills）')
  console.log('  -t, --target <tools>   目标工具 (Target tools)，逗号分隔（如：cursor,claude,opencode）')
  console.log('  --type <types>         配置类型 (Config types)，逗号分隔（如：commands,skills,mcp,settings）')
  console.log('  -c, --config <path>    指定配置文件 (Specify config file)')
  console.log('  -y, --yes              自动覆盖 (Auto overwrite)（Skills 软链接模式从不覆盖）')
  console.log('  -h, --help             显示帮助信息 (Show help)')
  console.log('  --interactive          强制交互模式 (Force interactive mode)（默认）\n')
  console.log('支持的工具 (Supported tools):')
  console.log('  cursor')
  console.log('  claude')
  console.log('  codebuddy')
  console.log('  opencode')
  console.log('  gemini')
  console.log('  iflow')
  console.log('  codex')
  console.log('  zcode')
  console.log('  pi')
  console.log('  antigravity\n')
  console.log('示例 (Examples):')
  console.log('  pnpm migrate                    # 交互式模式 (Interactive mode)')
  console.log('  pnpm migrate -t cursor          # 迁移到 Cursor (Migrate to Cursor)')
  console.log('  pnpm migrate -t cursor,claude   # 迁移到多个工具 (Migrate to multiple tools)\n')
}

/**
 * 交互式模式
 */
async function interactiveMode(tools: Record<ToolKey, ToolConfig> = INTERNAL_CONFIG.tools as Record<ToolKey, ToolConfig>): Promise<CommandLineOptions> {
  const logger = new Logger()

  logger.section('IDE Rules 迁移向导 (IDE Rules Migration Wizard)')

  const { sourceDir } = await inquirer.prompt<InteractiveAnswers>([
    {
      type: 'input',
      name: 'sourceDir',
      message: '源配置目录 (Source Directory):',
      default: '~',
    },
  ])

  const toolChoices = getToolChoiceList(tools)
  const { tools: selectedTools } = await inquirer.prompt<InteractiveAnswers>([
    {
      type: 'checkbox',
      name: 'tools',
      message: '请选择要迁移的目标工具 (默认全选，可取消勾选不需要的工具) [Select target tools (uncheck to skip)]:',
      choices: toolChoices,
      default: toolChoices.map((c) => c.value),
    },
  ])

  if (selectedTools.length === 0) {
    console.log(chalk.yellow('未选择任何工具，退出。(No tools selected, exiting.)'))
    process.exit(0)
  }

  const { configTypes: selectedTypes } = await inquirer.prompt<InteractiveAnswers>([
    {
      type: 'checkbox',
      name: 'configTypes',
      message: '选择要迁移的配置类型 [Select configuration types to migrate]:',
      choices: [
        { name: 'Commands (命令/提示词)', value: 'commands' },
        { name: 'Skills (技能/工具)', value: 'skills' },
        { name: 'Agents (智能体/代理)', value: 'agents' },
        { name: 'Instructions (指令文件 CLAUDE.md → GEMINI.md/AGENTS.md)', value: 'instructions' },
        { name: 'MCP (模型上下文协议)', value: 'mcp' },
        { name: 'Settings (设置/Hooks/权限)', value: 'settings' },
      ],
      default: ['commands', 'skills', 'agents', 'instructions', 'mcp', 'settings'],
    },
  ])

  if (selectedTypes.length === 0) {
    console.log(chalk.yellow('未选择任何配置类型，退出。(No config types selected, exiting.)'))
    process.exit(0)
  }

  const { overwrite } = await inquirer.prompt<InteractiveAnswers>([
    {
      type: 'confirm',
      name: 'overwrite',
      message: '覆盖已有文件？(Overwrite existing files?)（Skills 默认软链接模式不受此影响 / not applied to Skills symlink mode）',
      default: true,
    },
  ])

  return {
    tools: selectedTools,
    configTypes: selectedTypes,
    autoOverwrite: overwrite,
    sourceDir,
  }
}

/**
 * 解析命令行参数
 */
async function parseCommandLineArgs(): Promise<ParsedCommandLine> {
  const { values, positionals } = parseArgs({
    options: {
      source: { type: 'string', short: 's' },
      target: { type: 'string', short: 't' },
      type: { type: 'string' },
      config: { type: 'string', short: 'c' },
      yes: { type: 'boolean', short: 'y' },
      help: { type: 'boolean', short: 'h' },
      interactive: { type: 'boolean' },
    },
    allowPositionals: true,
  })

  if (values.help) {
    printHelp()
    process.exit(0)
  }

  if (values.interactive || (!values.target && !values.source)) {
    return {
      options: null,
      config: values.config,
    }
  }

  let tools: ToolKey[] = []
  if (values.target) {
    /** 处理空格或逗号分隔的工具列表 */
    tools = (values.target as string).split(/[\s,]+/).filter((t) => t).map((t) => t.trim().toLowerCase()) as ToolKey[]
  }

  let configTypes: ConfigType[] | undefined
  if (values.type) {
    configTypes = (values.type as string).split(/[\s,]+/).filter((t) => t).map((t) => t.trim().toLowerCase()) as ConfigType[]
  }

  const autoOverwrite = values.yes || false
  const sourceDir = values.source
    ? resolve(expandHome(values.source))
    : undefined
  return {
    options: {
      tools,
      configTypes,
      autoOverwrite,
      sourceDir,
    },
    config: values.config,
  }
}

/**
 * 主函数
 */
async function main(): Promise<void> {
  const logger = new Logger()

  const parsed = await parseCommandLineArgs()
  let options = parsed.options

  /** 加载用户配置 */
  const userConfig = await loadUserConfig(process.cwd(), parsed.config)

  /** 合并配置 */
  const mergedConfigs = mergeConfigs(INTERNAL_CONFIG, userConfig)
  const toolsConfig = mergedConfigs.tools as Record<ToolKey, ToolConfig>

  if (options === null) {
    options = (await interactiveMode(toolsConfig)) as CommandLineOptions
  }

  /** 探测源目录 */
  let sourceDir: string
  try {
    const defaultConfigDir = userConfig.global?.defaultConfigDir || expandHome('~/.claude')
    sourceDir = await resolveSourceDir(options.sourceDir, defaultConfigDir)
  }
  catch (error) {
    console.error(chalk.red(
      error instanceof Error
        ? error.message
        : 'Unknown path error',
    ))
    process.exit(1)
  }

  logger.section('开始迁移 (Start Migration)')
  console.log(chalk.cyan(`源目录 (Source directory): ${sourceDir}`))
  console.log(chalk.cyan(`目标工具 (Target tools): ${options.tools.map((t) => mergedConfigs.tools?.[t]?.name || t).join(', ')}`))
  console.log(chalk.cyan(`自动覆盖 (Auto overwrite): ${
    options.autoOverwrite
      ? '是 (Yes)'
      : '否 (No)'
  }`))
  console.log('')

  const results: MigrationResults = {
    success: 0,
    skipped: 0,
    error: 0,
    errors: [],
    tools: options.tools.map((t) => mergedConfigs.tools?.[t]?.name || t),
  }

  const configTypes: ConfigType[] = options.configTypes || ['commands', 'skills', 'agents', 'instructions', 'mcp', 'settings']

  for (const configType of configTypes) {
    const supportedTools = options.tools.filter((supportedTool) => isConfigTypeSupported(supportedTool, configType, toolsConfig))

    if (supportedTools.length === 0) {
      continue
    }

    const spinner = logger.start(`迁移 ${configType}... (Migrating ${configType}...)`)

    try {
      let migrator: BaseMigrator

      switch (configType) {
        case 'commands': {
          const commandsPath = await getCommandsSourcePath(sourceDir)
          migrator = new CommandsMigrator(commandsPath, supportedTools, options, toolsConfig)
          break
        }
        case 'skills': {
          const skillsPath = await getSkillsSourcePath(sourceDir)
          migrator = new SkillsMigrator(skillsPath, supportedTools, {
            ...options,
            skills: mergedConfigs.global?.skills,
            legacySkillsDir: resolve(sourceDir, '.claude/skills'),
          }, toolsConfig)
          break
        }
        case 'agents': {
          const agentsPath = await getAgentsSourcePath(sourceDir)
          migrator = new AgentsMigrator(agentsPath, supportedTools, options, toolsConfig)
          break
        }
        case 'instructions': {
          const instructionsPath = await getInstructionsSourcePath(sourceDir)
          migrator = new InstructionsMigrator(instructionsPath, supportedTools, options, toolsConfig)
          break
        }
        case 'mcp': {
          const mcpPath = await getMCPSourcePath(sourceDir)
          migrator = new MCPMigrator(mcpPath, supportedTools, options, toolsConfig)
          break
        }
        case 'settings': {
          const settingsPath = await getSettingsSourcePath(sourceDir)
          migrator = new SettingsMigrator(settingsPath, supportedTools, options, toolsConfig)
          break
        }
        default:
          throw new Error(`不支持的配置类型 (Unsupported config type): ${configType}`)
      }

      const typeResults = await migrator.migrate()
      results.success += typeResults.success
      results.skipped += typeResults.skipped
      results.error += typeResults.error
      results.errors.push(...typeResults.errors)

      spinner.succeed(chalk.green(`迁移 ${configType} 完成 (Migrated ${configType} successfully)`))

      if (migrator instanceof SkillsMigrator) {
        await promptRemoveBrokenSkillSymlinks(migrator)
      }
    }
    catch (error) {
      spinner.fail(chalk.red(`迁移 ${configType} 失败 (Failed to migrate ${configType})`))
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unknown error'
      console.error(chalk.red(errorMessage))
      results.error++
      results.errors.push({ file: configType, error: errorMessage })
    }
  }

  logger.summary(results)
}

/**
 * 同步 Skills 后检测目标目录中的失效软链接，并在交互终端提示是否删除
 */
async function promptRemoveBrokenSkillSymlinks(migrator: SkillsMigrator): Promise<void> {
  const brokenLinks = await migrator.findBrokenSkillSymlinks()
  if (brokenLinks.length === 0) return

  console.log('')
  console.log(chalk.yellow(`检测到 ${brokenLinks.length} 个失效的 Skill 软链接 (Found ${brokenLinks.length} broken skill symlink(s)):`))
  for (const item of brokenLinks) {
    console.log(chalk.dim(`  - [${item.toolName}] ${item.path} -> ${item.target}`))
  }

  /** 非交互终端不阻塞等待输入，仅列出清单提示手动处理 */
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log(chalk.yellow('当前为非交互终端，已保留失效软链接，请确认后手动删除。'))
    return
  }

  const { shouldDelete } = await inquirer.prompt<{ shouldDelete: boolean }>([
    {
      type: 'confirm',
      name: 'shouldDelete',
      message: `是否删除以上 ${brokenLinks.length} 个失效软链接？(Remove these ${brokenLinks.length} broken symlink(s)?)`,
      default: true,
    },
  ])

  if (!shouldDelete) {
    console.log(chalk.dim('已保留失效软链接。(Kept broken symlinks.)'))
    return
  }

  const cleanup = await removeBrokenSymlinks(brokenLinks.map((item) => item.path))
  if (cleanup.removed > 0) {
    console.log(chalk.green(`✓ 已删除 ${cleanup.removed} 个失效软链接 (Removed ${cleanup.removed} broken symlink(s))`))
  }
  for (const err of cleanup.errors) {
    console.error(chalk.red(`✗ 删除失效软链接失败: ${err.file}: ${err.error}`))
  }
}

main().catch((error) => {
  console.error(chalk.red('迁移失败 (Migration failed):'), error)
  process.exit(1)
})

/** 类型定义 */
/**
 * 命令行选项
 */
interface CommandLineOptions {
  tools: ToolKey[]
  configTypes?: ConfigType[]
  autoOverwrite: boolean
  sourceDir: string | undefined
}

/**
 * 解析后的命令行状态
 */
interface ParsedCommandLine {
  options: CommandLineOptions | null
  config?: string
}

/**
 * 交互式答案
 */
interface InteractiveAnswers {
  tools: ToolKey[]
  configTypes: ConfigType[]
  overwrite: boolean
  sourceDir?: string
}
