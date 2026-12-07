import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { 含交互协议, 解析交互内容 } from '../../共享/交互协议'

function 围栏(对象: unknown): string {
  return `正文说明\n\`\`\`zhishi-ui\n${JSON.stringify(对象)}\n\`\`\`\n结尾`
}

test('无协议文本原样返回并判断协议存在性', () => {
  assert.equal(含交互协议('普通回答'), false)
  assert.equal(含交互协议(围栏({ type: '主提问' })), true)
  const 结果 = 解析交互内容('  普通回答\n\n\n第二段  ')
  assert.equal(结果.正文, '普通回答\n\n\n第二段')
  assert.equal(结果.主提问, null)
  assert.deepEqual(结果.错误, [])
  assert.deepEqual(解析交互内容(null as unknown as string).错误, [])
})

test('主提问解析、去控制字符、说明和选项上限', () => {
  const 文本 = 围栏({
    type: '主提问',
    question: '先做哪一项？',
    description: '  选择后会填入输入框\u0000  ',
    options: [
      { label: '先修复', value: '先修复问题', description: '最小改动' },
      { label: '先补功能', value: '先补新功能' },
      { label: '', value: '无效选项' },
      { label: '第三项', value: '第三个值' },
      { label: '第四项', value: '第四个值' },
      { label: '第五项', value: '第五个值' }
    ]
  })
  const 结果 = 解析交互内容(文本)
  assert.equal(结果.正文, '正文说明\n\n结尾')
  assert.ok(结果.主提问)
  assert.equal(结果.主提问?.问题, '先做哪一项？')
  assert.equal(结果.主提问?.说明, '选择后会填入输入框')
  assert.equal(结果.主提问?.选项.length, 4)
  assert.equal(结果.主提问?.选项[0].说明, '最小改动')
  assert.equal(结果.主提问?.选项[1].说明, undefined)
})

test('主提问无效时登记错误并移除协议块', () => {
  const 结果 = 解析交互内容(围栏({ type: '主提问', 问题: '', 选项: [{ 标签: 'a', 值: '1' }] }))
  assert.equal(结果.主提问, null)
  assert.ok(结果.错误.includes('主提问缺少问题文本'))
  assert.equal(结果.正文, '正文说明\n\n结尾')
  const 不足 = 解析交互内容(围栏({ type: '主提问', 问题: '选哪个', 选项: [{ 标签: 'a', 值: '1' }] }))
  assert.ok(不足.错误.includes('主提问至少需要两个有效选项'))
  const 非对象 = 解析交互内容(围栏({ type: '主提问', 数据: [] }))
  assert.ok(非对象.错误.includes('主提问缺少对象结构'))
})

test('轮播解析、自动播放与间隔边界', () => {
  const 结果 = 解析交互内容(围栏({
    type: '轮播',
    title: '方案对照',
    autoplay: '否',
    interval: 1000,
    items: [
      { title: '方案一', subtitle: '快', content: '第一段内容' },
      { title: '', content: '第二段内容' }
    ]
  }))
  assert.ok(结果.轮播)
  assert.equal(结果.轮播?.标题, '方案对照')
  assert.equal(结果.轮播?.自动播放, false)
  assert.equal(结果.轮播?.间隔毫秒, 2500)
  assert.equal(结果.轮播?.项[1].标题, '内容 2')
  const 上限 = 解析交互内容(围栏({
    type: '轮播',
    interval: 99999,
    items: [
      { title: 'A', content: 'a' },
      { title: 'B', content: 'b' }
    ]
  }))
  assert.equal(上限.轮播?.间隔毫秒, 15000)
  assert.equal(上限.轮播?.自动播放, true)
})

test('轮播不足两段和数组结构错误', () => {
  const 结果 = 解析交互内容(围栏({ type: '轮播', items: [{ 内容: '只有一段' }] }))
  assert.equal(结果.轮播, null)
  assert.ok(结果.错误.includes('轮播至少需要两段有效内容'))
  const 非对象 = 解析交互内容(围栏({ type: '轮播', 数据: '不是对象' }))
  assert.ok(非对象.错误.includes('轮播缺少对象结构'))
})

test('信息卡解析标签、正文和英文键名', () => {
  const 结果 = 解析交互内容(围栏({
    type: '动态UI',
    component: '信息卡',
    title: '环境说明',
    content: '仅在本机运行',
    tags: ['本机', '', '单用户']
  }))
  assert.equal(结果.动态卡.length, 1)
  assert.equal(结果.动态卡[0].组件, '信息卡')
  assert.equal(结果.动态卡[0].标题, '环境说明')
  assert.deepEqual(结果.动态卡[0].标签, ['本机', '单用户'])
  assert.equal(结果.动态卡[0].指标, undefined)
})

test('指标卡校验指标并清洗变化文本', () => {
  const 结果 = 解析交互内容(围栏({
    type: '动态UI',
    组件: '指标',
    标题: '结果',
    指标: [
      { 标签: '通过', 值: '18/18', 变化: '+2' },
      { 标签: '失败', 值: '' },
      { 标签: '', 值: '无标签' }
    ]
  }))
  assert.ok(结果.动态卡[0].指标)
  assert.equal(结果.动态卡[0].指标?.length, 1)
  assert.equal(结果.动态卡[0].指标?.[0].变化, '+2')
  const 无效 = 解析交互内容(围栏({ type: '动态UI', component: '指标卡', metrics: [] }))
  assert.equal(无效.动态卡.length, 0)
  assert.ok(无效.错误.some((项) => 项.includes('没有有效指标')))
})

test('步骤卡状态映射与上限', () => {
  const 结果 = 解析交互内容(围栏({
    type: '动态UI',
    component: '步骤卡',
    steps: [
      { title: '开始', status: 'completed' },
      { title: '运行', status: '运行中' },
      { title: '失败', status: 'failed' },
      { title: '等待', status: '未知' },
      { title: '', status: '待开始' }
    ]
  }))
  assert.ok(结果.动态卡[0].步骤)
  assert.deepEqual(结果.动态卡[0].步骤?.map((项) => 项.状态), ['已完成', '进行中', '失败', '待开始'])
  const 无效 = 解析交互内容(围栏({ type: '动态UI', component: '步骤卡', steps: [{ title: '' }] }))
  assert.ok(无效.错误.some((项) => 项.includes('没有有效步骤')))
})

test('操作卡支持发送、复制、HTTP 链接并拒绝危险链接', () => {
  const 结果 = 解析交互内容(围栏({
    type: '动态UI',
    component: '操作卡',
    actions: [
      { label: '继续', type: 'send', value: '继续执行' },
      { label: '复制', type: 'copy', value: '复制这段' },
      { label: '打开', type: 'link', value: 'https://example.com/doc' },
      { label: '危险', type: 'link', value: 'javascript:alert(1)' },
      { label: '相对', type: 'link', value: '/local/path' }
    ]
  }))
  assert.ok(结果.动态卡[0].动作)
  assert.deepEqual(结果.动态卡[0].动作?.map((项) => 项.类型), ['发送', '复制', '链接'])
  assert.equal(结果.动态卡[0].动作?.[2].值, 'https://example.com/doc')
  assert.equal(结果.错误.filter((项) => 项.includes('不是 http(s)')).length, 2)
  const 无效 = 解析交互内容(围栏({ type: '动态UI', component: '操作卡', actions: [] }))
  assert.ok(无效.错误.some((项) => 项.includes('没有有效动作')))
})

test('未注册组件、非法 JSON、非对象块和未知类型都降级', () => {
  const 未知组件 = 解析交互内容(围栏({ type: '动态UI', component: '视频卡', title: 'x' }))
  assert.ok(未知组件.错误.some((项) => 项.includes('未注册组件')))
  assert.equal(未知组件.动态卡.length, 0)
  const 坏JSON = 解析交互内容('正文\n```zhishi-ui\n{坏JSON}\n```\n结尾')
  assert.equal(坏JSON.正文, '正文\n\n结尾')
  assert.ok(坏JSON.错误[0].includes('不是合法 JSON'))
  const 数组块 = 解析交互内容('正文\n```zhishi-ui\n[1,2]\n```\n结尾')
  assert.ok(数组块.错误[0].includes('不是对象'))
  const 未知类型 = 解析交互内容(围栏({ type: '神秘卡' }))
  assert.ok(未知类型.错误[0].includes('未知交互块类型'))
})

test('重复主提问、重复轮播和动态卡数量上限', () => {
  const 重复 = 解析交互内容(`${围栏({ type: '主提问', 问题: '一', 选项: [{ 标签: 'A', 值: 'a' }, { 标签: 'B', 值: 'b' }] })}\n${围栏({ type: '主提问', 问题: '二', 选项: [{ 标签: 'C', 值: 'c' }, { 标签: 'D', 值: 'd' }] })}`)
  assert.equal(重复.主提问?.问题, '一')
  assert.ok(重复.错误.some((项) => 项.includes('只能有一个主提问')))
  const 两轮播 = 解析交互内容(`${围栏({ type: '轮播', items: [{ 内容: 'a' }, { 内容: 'b' }] })}\n${围栏({ type: '轮播', items: [{ 内容: 'c' }, { 内容: 'd' }] })}`)
  assert.ok(两轮播.错误.some((项) => 项.includes('只能有一个轮播')))
  const 五卡 = 解析交互内容(Array.from({ length: 5 }, (_, 序) => 围栏({
    type: '动态UI',
    component: '信息卡',
    title: `卡${序 + 1}`,
    content: `内容${序 + 1}`
  })).join('\n'))
  assert.equal(五卡.动态卡.length, 4)
  assert.ok(五卡.错误.some((项) => 项.includes('最多展示四张')))
})

test('协议块之间正文压缩空行并保留可读内容', () => {
  const 结果 = 解析交互内容('开头\n\n\n```zhishi-ui\n{"type":"信息卡"}\n```\n\n\n结尾')
  assert.equal(结果.正文, '开头\n\n结尾')
  assert.ok(结果.错误.length > 0)
})

test('聊天区块导航默认开启并保留显式关闭设置', () => {
  const 模块加载器 = require('node:module') as any
  const 原始加载 = 模块加载器._load
  const 设置仓库文件 = path.join('.测试输出', '主进程', '数据层', '设置仓库.js')
  模块加载器._load = function (请求: string, 父: any, 是否主: boolean): unknown {
    if (String(父?.filename || '').endsWith(设置仓库文件)) {
      if (请求 === './数据库') {
        return {
          获取数据库: () => { throw new Error('归一化测试不应连接数据库') },
          默认工作目录: () => '',
          数据目录: () => ''
        }
      }
      if (请求 === './密钥仓库') {
        return {
          读取密钥: () => '',
          保存密钥: () => {},
          解密密钥材料: () => '',
          删除密钥: () => {},
          密钥键: { 模型: '模型', 搜索: '搜索', 图像: '图像', 视频: '视频' }
        }
      }
    }
    return 原始加载.call(this, 请求, 父, 是否主)
  }

  try {
    const 仓库 = require(path.join(process.cwd(), 设置仓库文件))
    assert.equal(仓库.归一化自有网关设置({}).常规.聊天显示区块导航, true)
    const 关闭 = 仓库.归一化自有网关设置({ 常规: { 聊天显示区块导航: false, 聊天显示跟进推荐: false } })
    assert.equal(关闭.常规.聊天显示区块导航, false)
    assert.equal(关闭.常规.聊天显示跟进推荐, false)
    assert.equal(仓库.归一化自有网关设置({ 常规: { 聊天显示区块导航: '无效' } }).常规.聊天显示区块导航, true)
  } finally {
    模块加载器._load = 原始加载
  }
})
