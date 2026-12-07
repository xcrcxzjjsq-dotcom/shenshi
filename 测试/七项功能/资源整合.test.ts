import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { 安装测试内核 } from './测试内核'

async function 等待任务(整合: any, 任务id: string): Promise<any> {
  const 截止 = Date.now() + 8000
  while (Date.now() < 截止) {
    const 任务 = 整合.资源汇聚概览().任务.find((项: any) => 项.id === 任务id)
    if (任务 && ['完成', '失败', '已取消'].includes(任务.状态)) return 任务
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('等待资源采集任务结束超时')
}

test('主进程资源任务、去重、规则、取消与安装校验全链路', async (上下) => {
  const 临时 = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xiaom-resource-main-'))
  const 设置: Record<string, string> = { 推理MCP配置: '{"servers":[]}' }
  const 技能导入: Array<{ 类型: string; 名称: string; 内容: string }> = []
  const 技能删除: string[] = []
  const 专家导入: any[] = []
  const 鉴权: string[] = []
  const 技能原文 = '# 汇聚技能\n\n用于主进程安装链路测试。'
  const 技能摘要 = createHash('sha256').update(技能原文).digest('hex')
  let 根地址 = ''
  const 恢复内核 = 安装测试内核({
    '数据层.读取设置': () => ({ ...设置 }),
    '数据层.保存设置': (部分: Record<string, string>) => {
      Object.assign(设置, 部分)
      return { ...设置 }
    },
    '数据层.密钥仓库': {
      读取密钥: (键: string) => 密钥表.get(键) || '',
      保存密钥: (键: string, 值: string) => {
        if (String(值 || '').trim()) 密钥表.set(键, String(值))
      },
      删除密钥: (键: string) => {
        密钥表.delete(键)
      }
    },
    '数据层.技能版本仓库': {
      记录技能版本: () => undefined
    },
    '技能.库': {
      读取技能: () => null,
      导入技能原文: (原文: string, 名称: string) => {
        技能导入.push({ 类型: '原文', 名称, 内容: 原文 })
        return { file: 名称 }
      },
      导入技能压缩包: async (名称: string, 数据: Uint8Array) => {
        技能导入.push({ 类型: '压缩包', 名称, 内容: Buffer.from(数据).toString('utf-8') })
        return { file: 名称.replace(/\.zip$/i, '.md') }
      },
      设置技能启用: (文件: string, 启用: boolean) => ({ file: 文件, installed: true, enabled: 启用 }),
      保存技能: () => ({ file: 'restored.md', installed: true }),
      删除技能: (文件: string) => {
        技能删除.push(文件)
      },
      技能脚本目录: (文件: string) => path.join(临时, '技能', `${path.basename(文件, '.md')}.scripts`),
      技能源目录: () => path.join(临时, '技能库')
    },
    '专家.个性库': {
      保存专家个性: (输入: any) => {
        专家导入.push(输入)
        return { ...输入, id: 'expert-test' }
      },
      列出专家个性: () => [],
      删除专家个性: () => undefined
    },
    '专家.团库': {
      保存专家团: (输入: any) => ({ ...输入, id: 'team-test' }),
      删除专家团: () => undefined,
      列出专家团: () => []
    },
    '推理后端.MCP': {
      重载MCP: async () => ({})
    }
  })

  const 服务器 = http.createServer((请求, 响应) => {
    const 地址 = new URL(请求.url || '/', 根地址)
    鉴权.push(`${地址.pathname}:${String(请求.headers.authorization || '')}`)
    if (地址.pathname === '/skill.md') {
      响应.writeHead(200, { 'content-type': 'text/markdown', 'content-length': Buffer.byteLength(技能原文) })
      响应.end(技能原文)
      return
    }
    if (地址.pathname === '/slow') {
      const 计时 = setTimeout(() => {
        响应.writeHead(200, { 'content-type': 'application/json' })
        响应.end('{"items":[]}')
      }, 1000)
      计时.unref()
      return
    }
    if (地址.pathname === '/') {
      响应.writeHead(200, { 'content-type': 'application/json' })
      响应.end(JSON.stringify({
        items: [
          { name: '下载技能', type: 'skill', description: '下载安装用例', author: '测试', version: '1.0.0', downloadUrl: `${根地址}/skill.md`, sha256: 技能摘要 },
          { name: '远程专家', type: 'expert', description: '专家安装用例', author: '测试', version: '2.0.0', versions: [{ version: '1.0.0', content: '旧版提示词。' }, { version: '2.0.0', content: '新版提示词。' }] },
          { name: '远程插件', type: 'plugin', description: 'MCP 安装用例', author: '测试', version: '3.0.0', config: { transport: 'stdio', command: 'npx', args: ['-y', 'demo-plugin'] } },
          { name: '远程连接器', type: 'connector', description: '应用连接器安装用例', author: '测试', version: '1.0.0', config: { transport: 'http', url: 'https://connector.example.com' } },
          { name: '校验失败技能', type: 'skill', description: '坏摘要不得安装', author: '测试', version: '1.0.0', downloadUrl: `${根地址}/skill.md`, sha256: '0'.repeat(64) }
        ]
      }))
      return
    }
    响应.writeHead(404)
    响应.end()
  })
  await new Promise<void>((resolve) => 服务器.listen(0, '127.0.0.1', resolve))
  const 监听 = 服务器.address()
  if (!监听 || typeof 监听 === 'string') throw new Error('测试服务器启动失败')
  根地址 = `http://127.0.0.1:${监听.port}`

  const 模块加载器 = require('node:module') as any
  const 原始加载 = 模块加载器._load
  const 密钥表 = new Map<string, string>()
  const 来自整合 = (父: any) => String(父?.filename || '').endsWith(path.join('dist-main', '主进程', '市场', '资源整合.js'))
  const 来自插件安装 = (父: any) => String(父?.filename || '').endsWith(path.join('dist-main', '主进程', '市场', '插件安装.js'))
  模块加载器._load = function (请求: string, 父: any, 是否主: boolean): unknown {
    if (来自插件安装(父)) {
      if (请求 === '../数据层/设置仓库') {
        return {
          读取设置: () => ({ ...设置 }),
          保存设置: (部分: Record<string, string>) => {
            Object.assign(设置, 部分)
            return { ...设置 }
          }
        }
      }
      if (请求 === '../推理后端/MCP') return { 重载MCP: async () => ({}) }
      if (请求 === '../设置窗口') return { 广播设置变更: () => undefined }
    }
    if (来自整合(父)) {
      if (请求 === '../基础/路径') return { 数据目录: () => 临时 }
      if (请求 === '../数据层/数据库') return { 数据目录: () => 临时 }
      if (请求 === '../数据层/密钥仓库') {
        return {
          读取密钥: (键: string) => 密钥表.get(键) || '',
          保存密钥: (键: string, 值: string) => { if (String(值 || '').trim()) 密钥表.set(键, String(值)) },
          删除密钥: (键: string) => { 密钥表.delete(键) }
        }
      }
      if (请求 === '../数据层/设置仓库') {
        return {
          读取设置: () => ({ ...设置 }),
          保存设置: (部分: Record<string, string>) => {
            Object.assign(设置, 部分)
            return { ...设置 }
          }
        }
      }
      if (请求 === '../数据层/技能版本仓库') return { 记录技能版本: () => undefined }
      if (请求 === '../技能/技能库') {
        return {
          读取技能: () => null,
          导入技能原文: (原文: string, 名称: string) => {
            技能导入.push({ 类型: '原文', 名称, 内容: 原文 })
            return { file: 名称 }
          },
          导入技能压缩包: async (名称: string, 数据: Uint8Array) => {
            技能导入.push({ 类型: '压缩包', 名称, 内容: Buffer.from(数据).toString('utf-8') })
            return { file: 名称.replace(/\.zip$/i, '.md') }
          },
          设置技能启用: (文件: string, 启用: boolean) => ({ file: 文件, installed: true, enabled: 启用 }),
          保存技能: () => ({ file: 'restored.md', installed: true }),
          删除技能: (文件: string) => { 技能删除.push(文件) },
          技能脚本目录: (文件: string) => path.join(临时, '技能', `${path.basename(文件, '.md')}.scripts`),
          技能源目录: () => path.join(临时, '技能库')
        }
      }
      if (请求 === '../专家/专家个性库') {
        return {
          保存专家个性: (输入: any) => {
            专家导入.push(输入)
            return { ...输入, id: 'expert-test' }
          },
          列出专家个性: () => [],
          删除专家个性: () => undefined
        }
      }
    }
    return 原始加载.call(this, 请求, 父, 是否主)
  }
  let 整合: any
  try {
    整合 = require(path.resolve(__dirname, '../../../dist-main/主进程/市场/资源整合.js'))
  } finally {
    模块加载器._load = 原始加载
  }

  上下.after(async () => {
    服务器.closeAllConnections()
    await new Promise<void>((resolve) => 服务器.close(() => resolve()))
    await fs.promises.rm(临时, { recursive: true, force: true })
    恢复内核()
  })

  const 输入 = { 网址们: [根地址, `${根地址}/missing`], 令牌: 'secret-token', 请求头: { 'X-Test': 'resource-hub' } }
  const 首次 = await 等待任务(整合, 整合.开始资源采集(输入).id)
  assert.equal(首次.状态, '完成', JSON.stringify(首次))
  assert.equal(首次.完成站点数, 1)
  assert.equal(首次.错误们.length, 1)
  assert.equal(首次.入库数, 5)
  assert.equal(首次.重复数, 0)
  let 概览 = 整合.资源汇聚概览()
  assert.equal(概览.资源.length, 5)
  assert.equal(概览.站点.length, 1)
  assert.equal(JSON.stringify(概览).includes('secret-token'), false)
  assert.equal(鉴权[0], '/:Bearer secret-token')

  const 第二次 = await 等待任务(整合, 整合.开始资源采集(输入).id)
  assert.equal(第二次.状态, '完成')
  assert.equal(第二次.发现数, 5)
  assert.equal(第二次.入库数, 0)
  assert.equal(第二次.重复数, 5)
  assert.equal(整合.资源汇聚概览().资源.length, 5)

  const 站点 = 整合.资源汇聚概览().站点[0]
  const 新站点 = 整合.保存资源爬取规则(站点.id, { 条目选择器: '.resource-card', 名称选择器: 'h2' })
  assert.equal(新站点.规则.条目选择器, '.resource-card')
  assert.equal(新站点.规则.名称选择器, 'h2')

  概览 = 整合.资源汇聚概览()
  const 按名称 = (名称: string) => 概览.资源.find((项: any) => 项.名称 === 名称)
  const 技能结果 = await 整合.安装汇聚资源(按名称('下载技能').id)
  assert.equal(技能结果.ok, true)
  assert.equal(技能结果.本地标识, '下载技能.md')
  assert.equal(技能结果.资源.安装.校验值, 技能摘要)
  assert.equal(技能导入.length, 1)
  assert.equal(技能导入[0].内容, 技能原文)

  const 专家结果 = await 整合.安装汇聚资源(按名称('远程专家').id, '1.0.0')
  assert.equal(专家结果.本地标识, 'expert-test')
  assert.equal(专家结果.资源.安装.版本, '1.0.0')
  assert.equal(专家导入[0].提示词, '旧版提示词。')
  assert.equal(专家导入[0].启用, true)
  const 专家新版 = await 整合.安装汇聚资源(按名称('远程专家').id, '2.0.0')
  assert.equal(专家新版.资源.安装.版本, '2.0.0')
  assert.equal(专家导入[1].id, 'expert-test')
  assert.equal(专家导入[1].提示词, '新版提示词。')

  const 插件结果 = await 整合.安装汇聚资源(按名称('远程插件').id)
  assert.equal(插件结果.本地标识, '远程插件')
  const MCP = JSON.parse(设置.推理MCP配置)
  assert.equal(MCP.servers.length, 1)
  assert.equal(MCP.servers[0].名称, '远程插件')
  assert.equal(MCP.servers[0].命令, 'npx')
  assert.equal(MCP.servers[0].启用, false)

  const 连接器资源 = 按名称('远程连接器')
  assert.equal(连接器资源.类型, '连接器')
  assert.equal(连接器资源.版本们[0].配置?.传输, 'http')

  await assert.rejects(() => 整合.安装汇聚资源(按名称('校验失败技能').id), /SHA-256 校验不一致/)
  概览 = 整合.资源汇聚概览()
  assert.equal(概览.资源.find((项: any) => 项.名称 === '校验失败技能').安装, undefined)
  assert.equal(鉴权.some((项) => 项 === '/skill.md:Bearer secret-token'), true)

  const 慢任务 = 整合.开始资源采集({ 网址们: [`${根地址}/slow`] })
  await new Promise((resolve) => setTimeout(resolve, 30))
  整合.取消资源采集(慢任务.id)
  const 已取消 = await 等待任务(整合, 慢任务.id)
  assert.equal(已取消.状态, '已取消')

  概览 = 整合.资源汇聚概览()
  const 已装专家 = 概览.资源.find((项: any) => 项.名称 === '远程专家')
  assert.equal(已装专家.安装.版本, '2.0.0')
  assert.throws(() => 整合.删除汇聚资源(已装专家.id), /已安装.*卸载/)
  const 未装资源 = 概览.资源.find((项: any) => 项.名称 === '校验失败技能')
  const 删除后 = 整合.删除汇聚资源(未装资源.id)
  assert.equal(删除后.资源.some((项: any) => 项.id === 未装资源.id), false)
  const 移除站点后 = 整合.删除资源站点(站点.id)
  assert.equal(移除站点后.站点.length, 0)

  // 故障注入：安装成功但资源库最终写入失败时，必须回滚刚写入的技能。
  const 原始写文件 = fs.writeFileSync
  let 注入一次 = true
  ;(fs as any).writeFileSync = function (文件: any, ...参数: any[]) {
    if (注入一次 && String(文件).endsWith('资源库.json.tmp')) {
      注入一次 = false
      throw new Error('注入：资源库写入失败')
    }
    return (原始写文件 as any).call(fs, 文件, ...参数)
  }
  try {
    await assert.rejects(() => 整合.安装汇聚资源(按名称('下载技能').id), /注入：资源库写入失败/)
  } finally {
    ;(fs as any).writeFileSync = 原始写文件
  }
  assert.equal(技能删除.includes('下载技能.md'), true)
})
