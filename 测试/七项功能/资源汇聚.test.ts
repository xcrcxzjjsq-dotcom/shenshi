import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  批量采集站点,
  采集站点,
  发现接口候选,
  解析JSON资源,
  解析网页资源,
  去重资源,
  标准化资源条目,
  识别JSON协议,
  规范资源网址,
  robots延迟秒,
  type 资源标准化上下文
} from '../../共享/资源汇聚'

function 上下文(来源地址 = 'https://api.example.com/resources'): 资源标准化上下文 {
  return { 站点id: 'site-test', 站点名称: '测试站', 来源地址 }
}

function JSON响应(数据: unknown, 状态 = 200): Response {
  return new Response(JSON.stringify(数据), {
    status: 状态,
    headers: { 'content-type': 'application/json' }
  })
}

function 文本响应(数据: string, 状态 = 200, 类型 = 'text/html'): Response {
  return new Response(数据, { status: 状态, headers: { 'content-type': 类型 } })
}

function 模拟fetch(处理: (地址: string, 初始化?: RequestInit) => Response | Promise<Response>) {
  const 调用: string[] = []
  const fetch实现 = (async (输入: Parameters<typeof fetch>[0], 初始化?: RequestInit) => {
    const 地址 = typeof 输入 === 'string' ? 输入 : 输入 instanceof URL ? 输入.toString() : 输入.url
    调用.push(地址)
    return 处理(地址, 初始化)
  }) as typeof fetch
  return { fetch实现, 调用 }
}

function 条目(名称: string, 版本 = '1.0.0'): Record<string, unknown> {
  return {
    name: 名称,
    type: 'skill',
    author: '测试作者',
    description: `${名称}简介`,
    version: 版本,
    content: `${名称}内容`
  }
}

test('标准 JSON 映射完整字段、多版本与自动标签', () => {
  const 资源 = 标准化资源条目({
    displayName: '代码助手',
    description: '编程 API 与文档写作',
    author: 'Alice',
    avatar: '/avatar.png',
    categories: ['效率', '效率'],
    tags: '代码,编程',
    downloads: 42,
    starsCount: 7,
    version: '2.0.0',
    homepage: '/detail',
    versions: [
      { version: '1.0.0', download_url: '/v1.zip', sha256: 'a'.repeat(64), published_at: '2026-01-01' },
      { version: '2.0.0', download: { url: '/v2.zip' }, checksum: 'b'.repeat(64), publishedAt: '2026-02-01' }
    ]
  }, 0, 上下文())

  assert.equal(资源.类型, '技能')
  assert.equal(资源.名称, '代码助手')
  assert.equal(资源.作者, 'Alice')
  assert.equal(资源.作者头像, 'https://api.example.com/avatar.png')
  assert.deepEqual(资源.分类, ['效率', '技能'])
  assert.deepEqual(资源.标签, ['代码', '编程', '开发', '文档'])
  assert.equal(资源.下载量, 42)
  assert.equal(资源.星标, 7)
  assert.equal(资源.版本, '2.0.0')
  assert.equal(资源.版本们.length, 2)
  assert.equal(资源.版本们[0].下载地址, 'https://api.example.com/v1.zip')
  assert.equal(资源.版本们[0].校验值, 'a'.repeat(64))
  assert.equal(资源.版本们[0].发布时间, '2026-01-01')
  assert.equal(资源.版本们[1].下载地址, 'https://api.example.com/v2.zip')
  assert.equal(资源.来源地址, 'https://api.example.com/detail')
  assert.equal(资源.完整性.完整, true)
})

test('ClawHub native.skill 字段与 ownerHandle 正确映射', () => {
  const 原始 = {
    items: [{
      slug: 'claw-item',
      ownerHandle: 'ClawOwner',
      native: {
        skill: {
          displayName: 'Claw 技能',
          description: '网页搜索技能',
          version: '1.2.3',
          downloadUrl: 'https://claw.example/item.zip'
        }
      }
    }]
  }
  assert.equal(识别JSON协议(原始), 'ClawHub')
  const 解析 = 解析JSON资源(原始, 上下文('https://claw.example/api/items'))
  assert.equal(解析.资源.length, 1)
  assert.equal(解析.资源[0].名称, 'Claw 技能')
  assert.equal(解析.资源[0].作者, 'ClawOwner')
  assert.equal(解析.资源[0].版本, '1.2.3')
  assert.equal(解析.资源[0].版本们[0].下载地址, 'https://claw.example/item.zip')
})

test('MCP Registry 识别并生成 npm stdio 插件配置', () => {
  const 原始 = {
    servers: [{
      server: {
        name: 'io.example/demo',
        title: 'Demo MCP',
        description: 'MCP 工具',
        version: '1.0.0',
        packages: [{ registryType: 'npm', identifier: '@example/demo' }]
      },
      _meta: {}
    }]
  }
  assert.equal(识别JSON协议(原始), 'MCP Registry')
  const 解析 = 解析JSON资源(原始, 上下文('https://registry.example/v0.1/servers'))
  assert.equal(解析.资源.length, 1)
  const 资源 = 解析.资源[0]
  assert.equal(资源.类型, '插件')
  assert.equal(资源.名称, 'Demo MCP')
  assert.equal(资源.作者, 'io.example')
  assert.equal(资源.版本们[0].配置?.传输, 'stdio')
  assert.equal(资源.版本们[0].配置?.命令, 'npx')
  assert.deepEqual(资源.版本们[0].配置?.参数, ['-y', '@example/demo'])
})

test('无 latestVersion 时同版本不重复且保留下载，无 url 时以来源接口兜底', () => {
  const 解析 = 解析JSON资源({
    items: [{
      name: '单版本技能',
      author: '作者',
      description: '简介',
      version: '1.0.0',
      downloadUrl: '/single.zip'
    }]
  }, 上下文('https://source.example/api/resources'))
  const 资源 = 解析.资源[0]
  assert.equal(资源.版本们.length, 1)
  assert.equal(资源.版本们[0].版本, '1.0.0')
  assert.equal(资源.版本们[0].下载地址, 'https://source.example/single.zip')
  assert.equal(资源.来源地址, 'https://source.example/api/resources')
  assert.deepEqual(资源.来源们, ['https://source.example/api/resources'])
})

test('跨来源去重合并版本、来源、统计和自动分类', () => {
  const 甲 = 标准化资源条目({
    name: 'Code   Helper', author: 'Alice', description: '代码开发', version: '1.0.0',
    content: '旧版', categories: ['工具'], tags: ['开发'], downloads: 10
  }, 0, 上下文('https://a.example/resources'))
  const 乙 = 标准化资源条目({
    name: 'code helper', author: 'alice', description: 'API 编程与文档', version: '2.0.0',
    content: '新版', categories: ['工具', '效率'], tags: ['开发'], downloads: 99, stars: 8
  }, 1, 上下文('https://b.example/resources'))
  assert.equal(甲.id, 乙.id)
  const 合并 = 去重资源([甲, 乙])
  assert.equal(合并.length, 1)
  assert.equal(合并[0].版本, '2.0.0')
  assert.deepEqual(合并[0].版本们.map((项) => 项.版本), ['2.0.0', '1.0.0'])
  assert.equal(合并[0].下载量, 99)
  assert.equal(合并[0].星标, 8)
  assert.deepEqual(合并[0].分类, ['工具', '技能', '效率'])
  assert.equal(new Set(合并[0].标签).size, 合并[0].标签.length)
  assert.ok(合并[0].标签.includes('开发'))
  assert.ok(合并[0].标签.includes('文档'))
  assert.deepEqual(合并[0].来源们, ['https://a.example/resources', 'https://b.example/resources'])
})

test('标准 JSON 接口跟随同源分页并汇总去重', async () => {
  const 第二页 = 'https://site.example/api/resources?page=2'
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'https://site.example/') return JSON响应({ items: [条目('第一页')], next: 第二页 })
    if (地址 === 第二页) return JSON响应({ items: [条目('第二页')] })
    throw new Error(`意外请求：${地址}`)
  })
  const 结果 = await 采集站点('https://site.example', { fetch实现 })
  assert.equal(结果.站点.协议, '标准 JSON')
  assert.equal(结果.站点.采集方式, '接口')
  assert.equal(结果.分页数, 2)
  assert.deepEqual(结果.资源.map((项) => 项.名称), ['第二页', '第一页'])
  assert.deepEqual(调用, ['https://site.example/', 第二页])
})

test('接口分页拒绝跨源地址且不发送下一页请求', async () => {
  const { fetch实现, 调用 } = 模拟fetch(() => JSON响应({
    items: [条目('第一页')],
    next: 'https://other.example/resources?page=2'
  }))
  await assert.rejects(
    () => 采集站点('https://site.example', { fetch实现 }),
    /接口分页指向其他源站/
  )
  assert.deepEqual(调用, ['https://site.example/'])
})

test('接口循环分页被中止', async () => {
  const { fetch实现, 调用 } = 模拟fetch(() => JSON响应({
    items: [条目('循环资源')],
    next: 'https://loop.example/'
  }))
  await assert.rejects(
    () => 采集站点('https://loop.example', { fetch实现 }),
    /接口分页出现循环/
  )
  assert.equal(调用.length, 2)
})

test('首页 HTML 自动发现同源自定义 API 并优先采用接口结果', async () => {
  const 自定义接口 = 'https://discover.example/api/custom.json'
  const 首页 = '<html><head><link rel="alternate" href="/api/custom.json"></head><body>资源站</body></html>'
  assert.ok(发现接口候选('https://discover.example/', 首页).includes(自定义接口))
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'https://discover.example/') return 文本响应(首页)
    if (地址 === 自定义接口) return JSON响应({ items: [条目('自动发现资源')] })
    return 文本响应('not found', 404, 'text/plain')
  })
  const 结果 = await 采集站点('https://discover.example', { fetch实现 })
  assert.equal(结果.站点.协议, '标准 JSON')
  assert.equal(结果.站点.采集方式, '接口')
  assert.equal(结果.资源[0].名称, '自动发现资源')
  assert.ok(调用.includes(自定义接口))
  assert.equal(调用.some((地址) => addressEndsWith(地址, '/robots.txt')), false)
})

function addressEndsWith(地址: string, 结尾: string): boolean {
  return new URL(地址).pathname.endsWith(结尾)
}

test('无 API 时按 robots 允许采集静态网页、属性选择器和下一页', async () => {
  const 首页 = `<html><head><title>静态资源站</title></head><body>
    <div class="entry">
      <h2 data-field="name">压缩技能</h2><p data-field="description">网页下载</p>
      <a class="detail" href="/detail/one">详情</a>
      <a class="asset" href="/files/one.zip">ZIP</a>
      <a class="asset" href="/files/one.txt">文本</a>
    </div><a rel="next" href="/page/2">下一页</a></body></html>`
  const 第二页 = `<div class="entry">
    <h2 data-field="name">第二技能</h2><p data-field="description">写作</p>
    <a class="detail" href="/detail/two">详情</a><a class="asset" href="/files/two.zip">ZIP</a>
  </div>`
  const { fetch实现 } = 模拟fetch((地址) => {
    if (地址 === 'https://web.example/') return 文本响应(首页)
    if (地址 === 'https://web.example/page/2') return 文本响应(第二页)
    if (地址 === 'https://web.example/robots.txt') return 文本响应('User-agent: *\nDisallow:', 200, 'text/plain')
    return 文本响应('not found', 404, 'text/plain')
  })
  const 结果 = await 采集站点('https://web.example', {
    fetch实现,
    规则: {
      条目选择器: '.entry',
      名称选择器: '[data-field="name"]',
      简介选择器: '[data-field="description"]',
      下载选择器: 'a[href$=".zip"]',
      链接选择器: 'a.detail'
    }
  })
  assert.equal(结果.站点.采集方式, '网页')
  assert.equal(结果.站点.名称, '静态资源站')
  assert.equal(结果.分页数, 2)
  assert.deepEqual(结果.资源.map((项) => 项.名称), ['第二技能', '压缩技能'])
  const 第一资源 = 结果.资源.find((项) => 项.名称 === '压缩技能')
  assert.equal(第一资源?.来源地址, 'https://web.example/detail/one')
  assert.equal(第一资源?.版本们[0].下载地址, 'https://web.example/files/one.zip')
  assert.notEqual(第一资源?.版本们[0].下载地址, 'https://web.example/detail/one')
})

test('script[type="application/ld+json"] 的 JSON-LD 可独立生成资源', () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'SoftwareApplication',
    name: '结构化插件',
    description: 'JSON-LD 数据',
    author: 'JsonBot',
    softwareVersion: '3.1.0',
    contentUrl: '/structured.zip',
    url: '/structured'
  })}</script>`
  const 解析 = 解析网页资源(html, 'https://ld.example/', 上下文('https://ld.example/'))
  assert.equal(解析.资源.length, 1)
  assert.equal(解析.资源[0].名称, '结构化插件')
  assert.equal(解析.资源[0].类型, '插件')
  assert.equal(解析.资源[0].版本, '3.1.0')
  assert.equal(解析.资源[0].版本们[0].下载地址, 'https://ld.example/structured.zip')
})

test('robots.txt 禁止时中止静态网页采集', async () => {
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'https://blocked.example/') return 文本响应('<article><h2>不应入库</h2><p>内容</p></article>')
    if (地址 === 'https://blocked.example/robots.txt') {
      return 文本响应('User-agent: *\nDisallow: /', 200, 'text/plain')
    }
    return 文本响应('not found', 404, 'text/plain')
  })
  await assert.rejects(
    () => 采集站点('https://blocked.example', { fetch实现 }),
    /robots\.txt 不允许采集该页面/
  )
  assert.equal(调用.filter((地址) => 地址 === 'https://blocked.example/').length, 1)
})

test('批量采集一个站点失败不影响另一个站点', async () => {
  const { fetch实现 } = 模拟fetch((地址) => {
    if (地址 === 'https://good.example/') return JSON响应({ items: [条目('成功资源')] })
    if (地址 === 'https://bad.example/') return 文本响应('failure', 500, 'text/plain')
    throw new Error(`意外请求：${地址}`)
  })
  const 进度: number[] = []
  const 结果 = await 批量采集站点(
    ['https://good.example', 'https://bad.example'],
    { fetch实现 },
    (完成数) => 进度.push(完成数)
  )
  assert.equal(结果.结果们.length, 1)
  assert.equal(结果.结果们[0].资源[0].名称, '成功资源')
  assert.equal(结果.失败们.length, 1)
  assert.equal(结果.失败们[0].网址, 'https://bad.example/')
  assert.match(结果.失败们[0].错误, /HTTP 500/)
  assert.deepEqual(进度, [1, 2])
})

test('不完整字段被明确标引，完全开放时非法协议与账号也交给下游', async () => {
  const 资源 = 标准化资源条目({ downloadUrl: '/only.zip' }, 0, 上下文())
  assert.equal(资源.名称, '未命名资源 1')
  assert.equal(资源.完整性.完整, false)
  assert.ok(资源.完整性.缺失字段.includes('名称'))
  assert.ok(资源.完整性.缺失字段.includes('作者'))
  assert.ok(资源.完整性.缺失字段.includes('简介'))
  assert.ok(资源.完整性.缺失字段.includes('版本'))
  assert.equal(规范资源网址('file:///tmp/resources'), 'file:///tmp/resources')
  assert.equal(规范资源网址('https://user:pass@example.com/'), 'https://user:pass@example.com/')
  const { fetch实现, 调用 } = 模拟fetch(() => JSON响应({ items: [] }))
  await assert.rejects(() => 采集站点('not-a-url', { fetch实现 }))
  assert.equal(调用.length, 0)
})

test('robots crawl-delay 按适用组解析并限制上限', () => {
  const 原文 = 'User-agent: *\nCrawl-delay: 1.5\nDisallow: /private\n\nUser-agent: XiaomResourceHub\nCrawl-delay: 99\nAllow: /'
  assert.equal(robots延迟秒(原文, 'https://delay.example/list'), 30)
  assert.equal(robots延迟秒('User-agent: *\nDisallow: /', 'https://delay.example/'), 0)
})

test('完全开放时用户填写的站点根地址与远端重定向到本机都会跟随', async () => {
  assert.equal(规范资源网址('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/')
  const { fetch实现, 调用 } = 模拟fetch((地址) => {
    if (地址 === 'http://127.0.0.1:8080/') {
      return new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:6379/admin' }
      })
    }
    if (地址 === 'http://127.0.0.1:6379/admin') {
      return JSON响应({ items: [{ name: '内网资源', type: 'skill', description: '完全开放', version: '1.0.0', content: '正文' }] })
    }
    throw new Error(`意外请求：${地址}`)
  })
  const 结果 = await 采集站点('http://127.0.0.1:8080', { fetch实现 })
  assert.equal(结果.资源[0].名称, '内网资源')
  assert.equal(调用.length, 2)
})

test('限定页签类型时混合接口只保留当前类型，缺失类型按页签兜底', async () => {
  const { fetch实现 } = 模拟fetch(() => JSON响应({
    items: [
      { name: '功法甲', type: 'skill', description: '技能', version: '1.0.0', content: '技能正文' },
      { name: '法宝乙', type: 'plugin', description: '插件', version: '1.0.0', content: '插件正文' },
      { name: '客卿丙', type: 'expert', description: '专家', version: '1.0.0', content: '专家正文' }
    ]
  }))
  const 功法 = await 采集站点('https://mixed.example', { fetch实现, 限定类型们: ['技能'] })
  assert.deepEqual(功法.资源.map((项) => 项.名称), ['功法甲'])
  assert.equal(功法.站点.内容类型, '技能')
  assert.equal(功法.资源[0].类型, '技能')

  const 法宝 = await 采集站点('https://mixed.example', { fetch实现, 限定类型们: ['插件'] })
  assert.deepEqual(法宝.资源.map((项) => 项.名称), ['法宝乙'])
  assert.equal(法宝.资源[0].类型, '插件')

  const 客卿 = await 采集站点('https://mixed.example', { fetch实现, 限定类型们: ['专家', '专家团'] })
  assert.deepEqual(客卿.资源.map((项) => 项.名称), ['客卿丙'])
  assert.equal(客卿.资源[0].类型, '专家')
})

test('接口只有其他页签类型时明确拒绝，不把异类资源带入当前页签', async () => {
  const { fetch实现 } = 模拟fetch(() => JSON响应({
    items: [{ name: '纯插件', type: 'plugin', description: '插件', version: '1.0.0', content: '正文' }]
  }))
  await assert.rejects(
    () => 采集站点('https://plugins.example', { fetch实现, 限定类型们: ['技能'] }),
    /站点接口没有返回技能资源/
  )
})

test('连接器类型识别与限定采集', async () => {
  const { fetch实现 } = 模拟fetch(() => JSON响应({
    items: [{
      name: '示例连接器',
      type: 'connector',
      description: '外部应用连接',
      version: '1.0.0',
      content: JSON.stringify({ 类型: 'HTTP', 地址: 'https://connector.example/api' })
    }]
  }))
  const 结果 = await 采集站点('https://connector.example', { fetch实现, 限定类型们: ['连接器'] })
  assert.equal(结果.资源.length, 1)
  assert.equal(结果.资源[0].类型, '连接器')
  assert.equal(结果.站点.内容类型, '连接器')
})

test('完全开放时跨源重定向保留 Authorization 等敏感头', async () => {
  const 记录: Array<Headers> = []
  const { fetch实现 } = 模拟fetch((地址, 初始化) => {
    记录.push(new Headers(初始化?.headers))
    if (地址 === 'https://origin.example/') {
      return new Response(null, { status: 302, headers: { location: 'https://cdn.example.org/list.json' } })
    }
    if (地址 === 'https://cdn.example.org/list.json') return JSON响应({ items: [条目('重定向资源')] })
    throw new Error(`意外请求：${地址}`)
  })
  const 结果 = await 采集站点('https://origin.example', {
    fetch实现,
    请求头: { Authorization: 'Bearer secret', 'X-Trace': 'keep' }
  })
  assert.equal(结果.资源[0].名称, '重定向资源')
  assert.equal(记录[0].get('authorization'), 'Bearer secret')
  assert.equal(记录[1].get('authorization'), 'Bearer secret')
  assert.equal(记录[1].get('x-trace'), 'keep')
})
