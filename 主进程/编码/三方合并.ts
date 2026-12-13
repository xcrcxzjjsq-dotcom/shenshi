import { diff3Merge } from 'node-diff3'
import type { 编码Git冲突块 } from '../../共享/类型/浏览器与编码'

export interface 三方合并计算 {
  块: 编码Git冲突块[]
  自动结果: string
  冲突数: number
}

function 结尾符(...文本们: string[]): string {
  return 文本们.every((文本) => 文本.includes('\r\n')) ? '\r\n' : '\n'
}

function 拆行(文本: string): string[] {
  return 文本.replace(/\r\n/g, '\n').split('\n')
}

function 冲突标记(我方: string, 对方: string, 换行: string): string {
  return `<<<<<<< 我方${换行}${我方}${换行}=======${换行}${对方}${换行}>>>>>>> 对方`
}

/**
 * 计算 base/ours/theirs 的三方合并块。
 *
 * 只做纯文本 diff3，不写文件、不碰 Git 状态；调用方负责把用户选择后的
 * 结果写回并 `git add`。二进制和超大文件由调用方提前拦截。
 */
export function 计算三方合并(基准: string, 我方: string, 对方: string): 三方合并计算 {
  const 换行 = 结尾符(基准, 我方, 对方)
  const 区域 = diff3Merge(拆行(我方), 拆行(基准), 拆行(对方), {
    excludeFalseConflicts: true
  })
  const 块: 编码Git冲突块[] = []
  const 自动行: string[] = []
  let 冲突数 = 0
  let 序号 = 0
  for (const 项 of 区域) {
    if ('ok' in 项 && Array.isArray(项.ok)) {
      const 文本 = 项.ok.join(换行)
      块.push({
        id: `块-${序号++}`,
        类型: '自动',
        基准: '',
        我方: '',
        对方: '',
        结果: 文本
      })
      自动行.push(...项.ok)
      continue
    }
    const 冲突 = 项.conflict
    if (!冲突) continue
    冲突数 += 1
    const 我方文本 = 冲突.a.join(换行)
    const 对方文本 = 冲突.b.join(换行)
    const 基准文本 = 冲突.o.join(换行)
    const 标记 = 冲突标记(我方文本, 对方文本, 换行)
    块.push({
      id: `块-${序号++}`,
      类型: '冲突',
      基准: 基准文本,
      我方: 我方文本,
      对方: 对方文本,
      结果: 标记
    })
    自动行.push('<<<<<<< 我方', ...冲突.a, '=======', ...冲突.b, '>>>>>>> 对方')
  }
  return {
    块,
    自动结果: 自动行.join(换行),
    冲突数
  }
}
