import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { 安装测试内核 } from './测试内核'

test('客卿市场：标准 JSON 搜索、安装即启用，且不被当成功法或法宝市场', async () => {
  const 设置: Record<string, string> = {}
  const 密钥 = new Map<string, string>()
  let 已保存: any[] = []
  let 请求路径 = ''
  const 恢复内核 = 安装测试内核({
    '数据层.读取设置': () => ({ ...设置 }),
    '数据层.保存设置': (部分: Record<string, string>) => {
      Object.assign(设置, 部分)
      return { ...设置 }
    },
    '数据层.密钥仓库': {
      保存密钥: (键: string, 值: string) => { 密钥.set(键, 值) },
      读取密钥: (键: string) => 密钥.get(键) || '',
      删除密钥: (键: string) => { 密钥.delete(键) }
    },
    '专家.个性库': {
      保存专家个性: (输入: any) => {
        const 项 = { id: `专家_${已保存.length + 1}`, ...输入, 启用: Boolean(输入.启用) }
        已保存.push(项)
        return 项
      },
      列出专家个性: () => 已保存
    },
    '专家.团库': {
      保存专家团: () => {
        throw new Error('本测试不应安装客卿团')
      },
      列出专家团: () => []
    },
    '技能.库': {
      导入技能原文: () => { throw new Error('本测试不应导入功法') },
      导入技能压缩包: () => { throw new Error('本测试不应导入功法') },
      列出技能: () => [],
      设置技能启用: () => { throw new Error('本测试不应启用功法') }
    }
  })
  const 服务 = http.createServer((请求, 响应) => {
    请求路径 = String(请求.url || '')
    响应.writeHead(200, { 'Content-Type': 'application/json' })
    响应.end(JSON.stringify({
      experts: [
        {
          id: 'contract-reviewer',
          name: '合同审阅客卿',
          description: '先列风险条款，再给修改建议。',
          prompt: '你是严谨的合同审阅客卿。',
          category: ['法务'],
          tags: ['合同', '风险'],
          icon: '⚖️',
          downloads: 12,
          stars: 5,
          version: '1.0.0'
        }
      ]
    }))
  })
  await new Promise<void>((完成) => 服务.listen(0, '127.0.0.1', 完成))
  const 地址 = `http://127.0.0.1:${(服务.address() as any).port}/experts`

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
          保存密钥: (键: string, 值: string) => { 密钥.set(键, 值) },
          读取密钥: (键: string) => 密钥.get(键) || '',
          删除密钥: (键: string) => { 密钥.delete(键) }
        }
      }
      if (请求 === '../技能/技能库') {
        return {
          导入技能原文: () => { throw new Error('本测试不应导入功法') },
          导入技能压缩包: () => { throw new Error('本测试不应导入功法') },
          列出技能: () => [],
          设置技能启用: () => { throw new Error('本测试不应启用功法') }
        }
      }
      if (请求 === '../专家/专家个性库') {
        return {
          保存专家个性: (输入: any) => {
            const 项 = { id: `专家_${已保存.length + 1}`, ...输入, 启用: Boolean(输入.启用) }
            已保存.push(项)
            return 项
          },
          列出专家个性: () => 已保存
        }
      }
      if (请求 === '../专家/专家团库') {
        return {
          保存专家团: () => {
            throw new Error('本测试不应安装客卿团')
          },
          列出专家团: () => []
        }
      }
      if (请求 === './插件安装') {
        return {
          安装本机插件: () => { throw new Error('本测试不应安装法宝') }
        }
      }
    }
    return 原始加载.call(this, 请求, 父, 是否主)
  }

  try {
    const 市场 = require(path.join(process.cwd(), 'dist-main', '主进程', '市场', '外部市场.js'))
    const 结果 = 市场.保存外部市场({
      名称: '客卿测试市场',
      协议: '标准 JSON',
      内容类型: '专家',
      地址,
      令牌: '',
      请求头: '',
      备注: ''
    })
    const 配置 = 结果.find((项: any) => 项.名称 === '客卿测试市场')
    assert.ok(配置, '市场应保存成功')

    const 搜索 = await 市场.搜索专家市场(配置.id, '合同')
    assert.equal(请求路径, '/experts')
    assert.equal(搜索.条目.length, 1)
    assert.equal(搜索.条目[0].名称, '合同审阅客卿')
    assert.equal(搜索.条目[0].可安装, true)
    assert.deepEqual(搜索.条目[0].分类, ['法务'])

    const 安装 = await 市场.安装市场专家(配置.id, 搜索.条目[0].id)
    assert.equal(安装.名称, '合同审阅客卿')
    assert.equal(安装.启用, true)
    assert.equal(安装.提示词, '你是严谨的合同审阅客卿。')
    assert.equal(已保存.length, 1)

    await assert.rejects(() => 市场.安装市场专家(配置.id, 搜索.条目[0].id), /已在库中/)
    await assert.rejects(() => 市场.搜索技能市场(配置.id, '合同'), /不是功法市场/)
    await assert.rejects(() => 市场.搜索插件市场(配置.id, '合同'), /客卿市场，不能搜索法宝/)

    assert.throws(
      () => 市场.保存外部市场({
        名称: '错误协议',
        协议: 'MCP Registry',
        内容类型: '专家',
        地址: 'https://registry.example',
        令牌: '',
        请求头: '',
        备注: ''
      }),
      /标准 JSON/
    )
  } finally {
    模块加载器._load = 原始加载
    恢复内核()
    await new Promise<void>((完成) => 服务.close(() => 完成()))
  }
})
