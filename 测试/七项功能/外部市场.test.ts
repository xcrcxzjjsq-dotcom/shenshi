import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { 安装测试内核 } from './测试内核'

test('市场令牌与请求头只存密钥库，旧设置自动迁移并在删除时清理', () => {
  const 设置: Record<string, string> = {}
  const 密钥 = new Map<string, string>()
  const 恢复内核 = 安装测试内核({
    '数据层.读取设置': () => ({ ...设置 }),
    '数据层.保存设置': (部分: Record<string, string>) => {
      Object.assign(设置, 部分)
      return { ...设置 }
    },
    '数据层.密钥仓库': {
      保存密钥: (键: string, 值: string) => {
        密钥.set(键, 值)
      },
      读取密钥: (键: string) => 密钥.get(键) || '',
      删除密钥: (键: string) => {
        密钥.delete(键)
      }
    },
    '技能.库': {
      导入技能原文: () => { throw new Error('本测试不应导入技能') },
      导入技能压缩包: () => { throw new Error('本测试不应导入技能') },
      列出技能: () => [],
      设置技能启用: () => { throw new Error('本测试不应启用技能') }
    },
    '专家.个性库': {
      保存专家个性: () => { throw new Error('本测试不应安装客卿') },
      列出专家个性: () => []
    },
    '专家.团库': {
      保存专家团: () => { throw new Error('本测试不应安装客卿团') },
      列出专家团: () => []
    }
  })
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
          保存密钥: (键: string, 值: string) => {
            密钥.set(键, 值)
          },
          读取密钥: (键: string) => 密钥.get(键) || '',
          删除密钥: (键: string) => {
            密钥.delete(键)
          }
        }
      }
      if (请求 === '../技能/技能库') {
        return {
          导入技能原文: () => {
            throw new Error('本测试不应导入技能')
          },
          导入技能压缩包: () => {
            throw new Error('本测试不应导入技能')
          },
          列出技能: () => [],
          设置技能启用: () => {
            throw new Error('本测试不应启用技能')
          }
        }
      }
      if (请求 === '../专家/专家个性库') {
        return {
          保存专家个性: () => {
            throw new Error('本测试不应安装客卿')
          },
          列出专家个性: () => []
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
          安装本机插件: () => {
            throw new Error('本测试不应安装插件')
          }
        }
      }
    }
    return 原始加载.call(this, 请求, 父, 是否主)
  }

  try {
    const 市场 = require(path.join(process.cwd(), 'dist-main', '主进程', '市场', '外部市场.js'))
    const 结果 = 市场.保存外部市场({
      名称: '私有市场',
      协议: '标准 JSON',
      内容类型: '插件',
      地址: 'https://market.example/api',
      令牌: 'tok-123',
      请求头: '{"X-Api-Key":"header-secret"}',
      备注: '测试'
    })
    const 私有 = 结果.find((项: any) => 项.名称 === '私有市场')
    assert.equal(私有.令牌, 市场.市场密钥占位)
    assert.equal(私有.请求头, 市场.市场密钥占位)
    assert.equal(设置.外部市场配置.includes('tok-123'), false)
    assert.equal(设置.外部市场配置.includes('header-secret'), false)
    assert.equal(密钥.get('外部市场.令牌.' + 私有.id), 'tok-123')
    assert.equal(密钥.get('外部市场.请求头.' + 私有.id), '{"X-Api-Key":"header-secret"}')

    const 列出 = 市场.列出外部市场()
    assert.equal(列出.find((项: any) => 项.id === 私有.id).令牌, 市场.市场密钥占位)
    assert.equal(列出.find((项: any) => 项.id === 私有.id).请求头, 市场.市场密钥占位)

    // 只改备注、凭据保持占位时，不能把已保存的密钥覆盖掉。
    市场.保存外部市场({
      id: 私有.id,
      名称: 私有.名称,
      协议: 私有.协议,
      内容类型: 私有.内容类型,
      地址: 私有.地址,
      令牌: 市场.市场密钥占位,
      请求头: 市场.市场密钥占位,
      备注: '只改备注'
    })
    assert.equal(密钥.get('外部市场.令牌.' + 私有.id), 'tok-123')
    assert.equal(密钥.get('外部市场.请求头.' + 私有.id), '{"X-Api-Key":"header-secret"}')

    const 旧配置 = JSON.parse(设置.外部市场配置)
    旧配置.push({
      id: 'legacy',
      名称: '旧市场',
      协议: '标准 JSON',
      内容类型: '插件',
      地址: 'https://legacy.example/api',
      令牌: 'legacy-token',
      请求头: '{"Authorization":"Custom legacy"}',
      备注: '',
      创建时间: 1
    })
    设置.外部市场配置 = JSON.stringify(旧配置)
    const 迁移后 = 市场.列出外部市场().find((项: any) => 项.id === 'legacy')
    assert.equal(迁移后.令牌, 市场.市场密钥占位)
    assert.equal(迁移后.请求头, 市场.市场密钥占位)
    assert.equal(JSON.parse(设置.外部市场配置).some((项: any) => 项.id === 'legacy' && (项.令牌 || 项.请求头)), false)
    assert.equal(密钥.get('外部市场.令牌.legacy'), 'legacy-token')

    市场.删除外部市场(私有.id)
    assert.equal(密钥.has('外部市场.令牌.' + 私有.id), false)
    assert.equal(密钥.has('外部市场.请求头.' + 私有.id), false)
  } finally {
    模块加载器._load = 原始加载
    恢复内核()
  }
})

test('外部图标只接受数据与公网图片，拒绝内网、非图片协议和空地址', async () => {
  const 图标 = require(path.resolve(__dirname, '../../../dist-main/主进程/市场/市场图标.js'))
  assert.equal(await 图标.读取市场图标('data:image/png;base64,AA=='), 'data:image/png;base64,AA==')
  assert.equal(await 图标.读取市场图标('file:///C:/secret.png'), '')
  assert.equal(await 图标.读取市场图标('http://127.0.0.1:9333/icon.png'), '')
  assert.equal(await 图标.读取市场图标('javascript:alert(1)'), '')
  assert.equal(await 图标.读取市场图标(''), '')
})
