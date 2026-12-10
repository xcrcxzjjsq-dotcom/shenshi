import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { 安装测试内核 } from './测试内核'

test('SkillHub 市场：整站分页、关键词、排序、命名空间与下载安装', async () => {
  const 设置: Record<string, string> = {}
  let 技能页参数 = new URLSearchParams()
  let 插件页参数 = new URLSearchParams()
  let 专家页参数 = new URLSearchParams()
  let 下载参数 = new URLSearchParams()
  const 调用状态: Record<string, { file: string; enabled: boolean }> = {}
  const 恢复内核 = 安装测试内核({
    '数据层.读取设置': () => ({ ...设置 }),
    '数据层.保存设置': (部分: Record<string, string>) => {
      Object.assign(设置, 部分)
      return { ...设置 }
    },
    '数据层.密钥仓库': {
      保存密钥: () => {},
      读取密钥: () => '',
      删除密钥: () => {}
    },
    '专家.个性库': {
      保存专家个性: () => { throw new Error('本测试不应安装客卿') },
      列出专家个性: () => []
    },
    '专家.团库': {
      保存专家团: () => { throw new Error('本测试不应安装客卿团') },
      列出专家团: () => []
    },
    '技能.库': {
      导入技能原文: (原文: string, 文件: string) => ({
        name: 'Deep Research',
        description: '深度检索并整理来源。',
        tags: '',
        content: 原文,
        file: 文件,
        updatedAt: Date.now()
      }),
      导入技能压缩包: () => {
        throw new Error('本测试不应使用 ZIP')
      },
      列出技能: () => [],
      记录技能来源: () => {},
      记录技能图标: () => {},
      保存技能: () => {
        throw new Error('本测试不应重写技能')
      },
      设置技能启用: (文件: string, 启用: boolean) => {
        调用状态.本次启用 = { file: 文件, enabled: 启用 }
        return {
          name: 'Deep Research',
          description: '深度检索并整理来源。',
          tags: '',
          file: 文件,
          updatedAt: Date.now(),
          useCount: 0,
          successCount: 0,
          failCount: 0,
          lastFeedback: '',
          scripts: [],
          installed: true,
          enabled: 启用,
          program: '',
          installedAt: Date.now()
        }
      }
    }
  })
  const 服务 = http.createServer((请求, 响应) => {
    const 地址 = new URL(String(请求.url || ''), 'http://127.0.0.1')
    if (地址.pathname === '/api/skills') {
      技能页参数 = 地址.searchParams
      响应.writeHead(200, { 'Content-Type': 'application/json' })
      响应.end(JSON.stringify({
        code: 0,
        data: {
          total: 45,
          skills: [
            {
              slug: 'deep-research',
              name: 'Deep Research',
              description: '深度检索并整理来源。',
              description_zh: '深度检索并整理来源。',
              namespace: { handle: 'ake', displayName: '阿客' },
              publisher: { name: '阿客实验室', logoUrl: 'https://example.com/logo.png' },
              category: 'dev-programming',
              subCategories: [{ key: 'dev-research', name: '深度研究' }],
              tags: ['研究', '检索'],
              downloads: 1200,
              stars: 37,
              version: '1.2.0',
              homepage: 'https://skillhub.cn/skills/ake/deep-research',
              iconUrl: 'https://example.com/icon.png'
            },
            {
              slug: 'pdf-kit',
              name: 'PDF Kit',
              description_zh: '处理 PDF 文档。',
              namespace: { handle: 'toolbox', displayName: '工具箱' },
              publisher: { name: '工具箱' },
              category: 'office',
              subCategories: null,
              tags: null,
              downloads: 800,
              stars: 12,
              version: '2.0.0',
              homepage: 'https://skillhub.cn/skills/toolbox/pdf-kit',
              iconUrl: ''
            }
          ]
        }
      }))
      return
    }
    if (地址.pathname === '/api/v1/plugins/categories') {
      响应.writeHead(200, { 'Content-Type': 'application/json' })
      响应.end(JSON.stringify({
        items: [
          { key: 'model-inference', displayName: '模型推理' },
          { key: 'client', displayName: '客户端' }
        ]
      }))
      return
    }
    if (地址.pathname === '/api/v1/plugins') {
      插件页参数 = 地址.searchParams
      响应.writeHead(200, { 'Content-Type': 'application/json' })
      响应.end(JSON.stringify({
        total: 30,
        items: [
          {
            fullName: 'alchaincyf/nuwa-skill',
            name: 'nuwa-skill',
            description: '把人物拆成可执行技能。',
            owner: 'alchaincyf',
            categoryKey: 'model-inference',
            topics: ['agent-skills', 'skills'],
            repositoryUrl: 'https://github.com/alchaincyf/nuwa-skill',
            homepage: 'https://skillhub.cn/plugins/alchaincyf/nuwa-skill',
            manifest: { version: '1.0.0' }
          },
          {
            fullName: 'kingcharleslzy-ai/dsh-purge',
            name: 'dsh-purge',
            description: 'DSH 提示词管理插件。',
            owner: 'kingcharleslzy-ai',
            categoryKey: 'client',
            topics: ['dsh-plugin', 'prompt-management'],
            repositoryUrl: 'https://github.com/kingcharleslzy-ai/dsh-purge',
            homepage: 'https://skillhub.cn/plugins/kingcharleslzy-ai/dsh-purge',
            manifest: { version: '2.0.0' }
          }
        ]
      }))
      return
    }
    if (地址.pathname === '/api/v1/skillsets') {
      专家页参数 = 地址.searchParams
      响应.writeHead(200, { 'Content-Type': 'application/json' })
      响应.end(JSON.stringify({
        total: 30,
        skillSets: [
          {
            slug: 'tech-test-automation',
            displayName: '自动化测试专家',
            displayNameEn: 'Test Automation',
            summary: '从测试计划到自动化用例。',
            content: '---\nname: test-automation\n---\n按测试矩阵执行。',
            scene: 'tech',
            subScene: 'test-automation',
            skillSlugs: ['test-plan', 'playwright'],
            downloads: 20,
            stars: 3,
            iconUrl: ''
          }
        ]
      }))
      return
    }
    if (地址.pathname === '/api/v1/download') {
      下载参数 = 地址.searchParams
      响应.writeHead(200, { 'Content-Type': 'text/markdown' })
      响应.end('# Deep Research\n\n检索并整理来源。')
      return
    }
    响应.writeHead(404)
    响应.end()
  })
  await new Promise<void>((完成) => 服务.listen(0, '127.0.0.1', 完成))
  const 根 = `http://127.0.0.1:${(服务.address() as any).port}`

  const 模块加载器 = require('node:module') as any
  const 原始加载 = 模块加载器._load
  const 来自外部市场 = (父: any) =>
    String(父?.filename || '').endsWith(path.join('dist-main', '主进程', '市场', '外部市场.js'))

  模块加载器._load = function (请求: string, 父: any, 是否主: boolean): unknown {
    if (来自外部市场(父)) {
      if (请求 === '../数据层/设置仓库') {
        return {
          读取设置: () => ({ ...设置 }),
          保存设置: (部分: Record<string, string>) => {
            Object.assign(设置, 部分)
            return { ...设置 }
          }
        }
      }
      if (请求 === '../数据层/密钥仓库') {
        return {
          保存密钥: () => {},
          读取密钥: () => '',
          删除密钥: () => {}
        }
      }
      if (请求 === './市场本地化') {
        return {
          本地化市场条目: async (条目: any[]) => 条目.map((项) => ({ ...项, 已本地化: false }))
        }
      }
      if (请求 === '../技能/技能库') {
        return {
          导入技能原文: (原文: string, 文件: string) => ({
            name: 'Deep Research',
            description: '深度检索并整理来源。',
            tags: '',
            content: 原文,
            file: 文件,
            updatedAt: Date.now()
          }),
          导入技能压缩包: () => {
            throw new Error('本测试不应使用 ZIP')
          },
          列出技能: () => [],
          记录技能来源: () => {},
          记录技能图标: () => {},
          保存技能: () => {
            throw new Error('本测试不应重写技能')
          },
          设置技能启用: (文件: string, 启用: boolean) => {
            调用状态.本次启用 = { file: 文件, enabled: 启用 }
            return {
              name: 'Deep Research',
              description: '深度检索并整理来源。',
              tags: '',
              file: 文件,
              updatedAt: Date.now(),
              useCount: 0,
              successCount: 0,
              failCount: 0,
              lastFeedback: '',
              scripts: [],
              installed: true,
              enabled: 启用,
              program: '',
              installedAt: Date.now()
            }
          }
        }
      }
      if (请求 === '../确认管理') {
        // 市场安装确认门禁在测试环境自动放行（真实环境的确认 UX 由 UI 负责）
        return {
          请求用户确认: async () => ({ 同意: true, 范围: '一次' }),
          答复用户确认: () => true,
          取消会话确认: () => 0,
          取消所有确认: () => 0,
          待确认数量: () => 0
        }
      }
      if (请求 === '../专家/专家个性库') {
        return { 保存专家个性: () => { throw new Error('本测试不应安装客卿') }, 列出专家个性: () => [] }
      }
      if (请求 === '../专家/专家团库') {
        return { 保存专家团: () => { throw new Error('本测试不应安装客卿团') }, 列出专家团: () => [] }
      }
      if (请求 === './插件安装') {
        return { 安装本机插件: () => { throw new Error('本测试不应安装法宝') } }
      }
    }
    return 原始加载.call(this, 请求, 父, 是否主)
  }

  try {
    const 市场 = require(path.join(process.cwd(), 'dist-main', '主进程', '市场', '外部市场.js'))
    const 列表 = 市场.保存外部市场({
      名称: 'SkillHub 测试',
      协议: 'SkillHub',
      内容类型: '技能',
      地址: 根,
      令牌: '',
      请求头: '',
      备注: ''
    })
    const 配置 = 列表.find((项: any) => 项.名称 === 'SkillHub 测试')
    assert.ok(配置)

    const 第二页 = await 市场.搜索技能市场(配置.id, '', undefined, { 页码: 2, 排序: '下载量' })
    assert.equal(技能页参数.get('page'), '2')
    assert.equal(技能页参数.get('pageSize'), '20')
    assert.equal(技能页参数.get('sortBy'), 'downloads')
    assert.equal(技能页参数.get('order'), 'desc')
    assert.equal(第二页.总数, 45)
    assert.equal(第二页.页码, 2)
    assert.equal(第二页.下页, 3)
    assert.equal(第二页.条目.length, 2)
    assert.equal(第二页.条目[0].名称, 'Deep Research')
    assert.equal(第二页.条目[0].作者, '阿客实验室')
    assert.equal(第二页.条目[0].id, 'ake/deep-research')
    assert.deepEqual(第二页.条目[0].分类, ['深度研究'])
    assert.equal(第二页.条目[1].分类[0], 'office')

    await 市场.搜索技能市场(配置.id, 'PDF', undefined, { 页码: 1, 排序: '最新' })
    assert.equal(技能页参数.get('keyword'), 'PDF')
    assert.equal(技能页参数.get('sortBy'), 'updatedAt')

    const 安装 = await 市场.安装市场技能(配置.id, 'ake/deep-research')
    assert.equal(下载参数.get('slug'), 'deep-research')
    assert.equal(下载参数.get('namespace'), 'ake')
    assert.equal(下载参数.get('source'), 'dsh')
    assert.equal(安装.enabled, true)
    assert.equal(调用状态.本次启用?.file, 'deep-research.md')
    assert.equal(调用状态.本次启用?.enabled, true)

    const 插件列表 = 市场.保存外部市场({
      名称: 'SkillHub 插件测试',
      协议: 'SkillHub',
      内容类型: '插件',
      地址: 根,
      令牌: '',
      请求头: '',
      备注: ''
    })
    const 专家列表 = 市场.保存外部市场({
      名称: 'SkillHub 专家测试',
      协议: 'SkillHub',
      内容类型: '专家',
      地址: 根,
      令牌: '',
      请求头: '',
      备注: ''
    })
    const 插件配置 = 插件列表.find((项: any) => 项.名称 === 'SkillHub 插件测试')
    assert.ok(插件配置)
    const 插件页 = await 市场.搜索插件市场(插件配置.id, '', '模型推理', { 页码: 1 })
    assert.equal(插件页参数.get('page'), '1')
    assert.equal(插件页参数.get('pageSize'), '24')
    assert.equal(插件页参数.get('category'), 'model-inference')
    assert.equal(插件页.总数, 30)
    assert.equal(插件页.下页, 2)
    assert.deepEqual(插件页.可选分类, ['模型推理', '客户端'])
    assert.equal(插件页.条目[0].分类[0], '模型推理')
    assert.equal(插件页.条目[0].安装形态, '技能')
    assert.equal(插件页.条目[0].可添加, true)
    assert.equal(插件页.条目[1].安装形态, 'DSH')
    assert.equal(插件页.条目[1].可添加, false)
    assert.match(插件页.条目[1].不可添加原因 || '', /dsh/i)

    const 原始fetch = globalThis.fetch
    globalThis.fetch = (async (地址: string | URL | Request) => {
      const 文本地址 = String(地址)
      assert.match(文本地址, /api\.github\.com\/repos\/alchaincyf\/nuwa-skill\/contents\/SKILL\.md/)
      return new Response(JSON.stringify({
        type: 'file',
        encoding: 'base64',
        size: 18,
        content: Buffer.from('# 女娲\n\n拆解人物。').toString('base64')
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    try {
      const 技能安装 = await 市场.安装市场插件(插件配置.id, 插件页.条目[0].id, false, 插件页.条目[0], {
        名称: '女娲视角',
        简介: '拆解人物视角。'
      })
      assert.ok(技能安装.技能)
      assert.equal(技能安装.配置.命令, '')
    } finally {
      globalThis.fetch = 原始fetch
    }

    const 专家配置 = 专家列表.find((项: any) => 项.名称 === 'SkillHub 专家测试')
    assert.ok(专家配置)
    const 专家页 = await 市场.搜索专家市场(专家配置.id, '', '技术研发', { 页码: 1 })
    assert.equal(专家页参数.get('page'), '1')
    assert.equal(专家页参数.get('pageSize'), '24')
    assert.equal(专家页参数.get('scene'), 'tech')
    assert.equal(专家页.总数, 30)
    assert.equal(专家页.下页, 2)
    assert.deepEqual(专家页.条目[0].分类, ['技术研发', '专家包'])
    assert.equal(专家页.条目[0].可安装, true)
    assert.ok(专家页.可选分类?.includes('技术研发'))

    await assert.rejects(() => 市场.安装市场技能(配置.id, 'bad'), /条目标识不合法/)
  } finally {
    模块加载器._load = 原始加载
    恢复内核()
    await new Promise<void>((完成) => 服务.close(() => 完成()))
  }
})
