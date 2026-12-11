import { lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolConfig, ToolKey } from '../../src/lib/config'
import { SkillsMigrator } from '../../src/lib/migrators/skills'
import { findBrokenSymlinks, removeBrokenSymlinks } from '../../src/lib/utils/file'

const tempDirs: string[] = []

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ai-sync-broken-links-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('失效软链接检测与清理', () => {
  it('findBrokenSymlinks 仅检出失效软链接，不误报有效软链与普通文件/目录', async () => {
    const root = await createTempDir()
    const sourceDir = join(root, 'source')
    const externalDir = join(root, 'external')
    const targetDir = join(root, 'target')
    await mkdir(join(sourceDir, 'alive-skill'), { recursive: true })
    await mkdir(join(sourceDir, 'removed-skill'), { recursive: true })
    await mkdir(join(externalDir, 'external-removed'), { recursive: true })
    await mkdir(join(targetDir, 'real-dir'), { recursive: true })
    await writeFile(join(targetDir, 'real-file.md'), 'hello', 'utf-8')

    await symlink(join(sourceDir, 'alive-skill'), join(targetDir, 'alive-skill'))
    await symlink(join(sourceDir, 'removed-skill'), join(targetDir, 'removed-skill'))
    await symlink(join(externalDir, 'external-removed'), join(targetDir, 'external-removed'))

    /** 删除源目录中的对应条目，制造失效软链接 */
    await rm(join(sourceDir, 'removed-skill'), { recursive: true, force: true })
    await rm(join(externalDir, 'external-removed'), { recursive: true, force: true })

    const allBroken = await findBrokenSymlinks(targetDir)
    expect(allBroken.map((item) => item.name).sort()).toEqual(['external-removed', 'removed-skill'])

    const sourceOnly = await findBrokenSymlinks(targetDir, { sourceDir })
    expect(sourceOnly.map((item) => item.name)).toEqual(['removed-skill'])
  })

  it('removeBrokenSymlinks 仅删除失效软链接，保护有效链接与普通文件，并保持幂等', async () => {
    const root = await createTempDir()
    const sourceDir = join(root, 'source')
    const targetDir = join(root, 'target')
    await mkdir(join(sourceDir, 'alive'), { recursive: true })
    await mkdir(join(sourceDir, 'dead'), { recursive: true })
    await mkdir(targetDir, { recursive: true })
    await writeFile(join(targetDir, 'normal.txt'), 'keep', 'utf-8')

    const aliveLink = join(targetDir, 'alive')
    const deadLink = join(targetDir, 'dead')
    const normalFile = join(targetDir, 'normal.txt')

    await symlink(join(sourceDir, 'alive'), aliveLink)
    await symlink(join(sourceDir, 'dead'), deadLink)
    await rm(join(sourceDir, 'dead'), { recursive: true, force: true })

    const first = await removeBrokenSymlinks([deadLink, aliveLink, normalFile])
    expect(first).toEqual({ removed: 1, skipped: 2, errors: [] })

    expect(await lstat(deadLink).catch(() => null)).toBeNull()
    expect(await lstat(aliveLink)).not.toBeNull()
    expect(await lstat(normalFile)).not.toBeNull()

    /** 重复调用应幂等跳过 */
    const second = await removeBrokenSymlinks([deadLink])
    expect(second).toEqual({ removed: 0, skipped: 1, errors: [] })
  })

  it('SkillsMigrator.findBrokenSkillSymlinks 跨工具汇总断链，跳过同源目录与非软链接模式工具', async () => {
    const root = await createTempDir()
    const sourceDir = join(root, '.agents/skills')
    const claudeDir = join(root, '.claude/skills')
    const geminiDir = join(root, '.gemini/skills')
    const copyDir = join(root, '.cursor/skills')

    await mkdir(join(sourceDir, 'markcraft'), { recursive: true })
    await mkdir(join(sourceDir, 'answer-with-html'), { recursive: true })
    await mkdir(claudeDir, { recursive: true })
    await mkdir(geminiDir, { recursive: true })
    await mkdir(copyDir, { recursive: true })

    await symlink(join(sourceDir, 'answer-with-html'), join(claudeDir, 'answer-with-html'))
    await symlink(join(sourceDir, 'answer-with-html'), join(geminiDir, 'answer-with-html'))
    await symlink(join(sourceDir, 'answer-with-html'), join(copyDir, 'answer-with-html'))
    await rm(join(sourceDir, 'answer-with-html'), { recursive: true, force: true })

    const tools = {
      claude: { name: 'Claude Code', skills: { source: '.agents/skills', target: claudeDir }, supported: ['skills'] },
      gemini: { name: 'Gemini CLI', skills: { source: '.agents/skills', target: geminiDir }, supported: ['skills'] },
      pi: { name: 'Pi', skills: { source: '.agents/skills', target: sourceDir }, supported: ['skills'] },
      cursor: { name: 'Cursor', skills: { source: '.agents/skills', target: copyDir, symlink: false }, supported: ['skills'] },
    } as unknown as Record<ToolKey, ToolConfig>

    class TestSkillsMigrator extends SkillsMigrator {
      protected override async getTargetDir(tool: ToolKey): Promise<string> {
        return String(tools[tool].skills.target)
      }
    }

    const migrator = new TestSkillsMigrator(
      sourceDir,
      ['claude', 'gemini', 'pi', 'cursor'],
      { autoOverwrite: false },
      tools,
    )

    await migrator.migrate()
    const broken = await migrator.findBrokenSkillSymlinks()

    expect(broken.map((item) => ({ tool: item.tool, name: item.name }))).toEqual([
      { tool: 'claude', name: 'answer-with-html' },
      { tool: 'gemini', name: 'answer-with-html' },
    ])
  })
})
