/**
 * 历史残留清理
 *
 * 只处理三类东西：代码已确认不再读写、且能证明数据已经在新位置的。
 * 判据不成立就原样保留，不猜、不试、不做「大概应该删」。
 *
 * 1. 死表：代码里零引用、建表语句已删的表，老库里还躺着就删掉。
 * 2. 旧影子预演目录：影子预演能力已整层删除，旧数据根下的「预演」不再有人读写。
 * 3. 旧数据根：新版把数据搬到「安装目录\设置」，旧版 AppData 下的「数据」
 *    只是在首次升级时被复制过去，代码只复制不删。这里补上删除，
 *    但必须先证明新库真的存在且不比旧库小——否则说明迁移没成功，
 *    旧目录可能就是唯一的数据来源，不能动。
 */

import fs from 'node:fs'
import path from 'node:path'
import { 获取数据库 } from './数据库'
import { 数据根目录, 旧版数据根目录 } from '../基础/数据根'

export interface 清理结果 {
  已删表: string[]
  已删目录: string[]
  跳过: string[]
  失败: string[]
}

/** 代码已无任何读写、且建表语句已移除的表 */
const 死表清单 = ['网关用量表']

function 清理死表(结果: 清理结果): void {
  for (const 表 of 死表清单) {
    try {
      const 连接 = 获取数据库()
      const 存在 = 连接
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(表)
      if (!存在) {
        结果.跳过.push(`${表}：本来就不存在`)
        continue
      }
      连接.exec(`DROP TABLE IF EXISTS "${表}"`)
      结果.已删表.push(表)
    } catch (错误) {
      结果.失败.push(`${表}：${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }
}

/** 新库里已有的主库路径；找不到返回空串 */
function 找新主库(新根: string): string {
  const 候选 = [path.join(新根, '数据', '小M.db'), path.join(新根, '小M.db')]
  return 候选.find((项) => fs.existsSync(项)) ?? ''
}

function 清理旧数据根(结果: 清理结果): void {
  let 新根 = ''
  let 旧根 = ''
  try {
    新根 = 数据根目录()
    旧根 = 旧版数据根目录()
  } catch (错误) {
    结果.失败.push(`旧数据根：取路径失败 ${错误 instanceof Error ? 错误.message : String(错误)}`)
    return
  }

  if (path.resolve(新根) === path.resolve(旧根)) {
    结果.跳过.push('旧数据根：当前就落在旧目录')
    return
  }
  const 旧库 = path.join(旧根, '小M.db')
  if (!fs.existsSync(旧库)) {
    结果.跳过.push('旧数据根：没有旧库，无需处理')
    return
  }

  const 新库 = 找新主库(新根)
  if (!新库) {
    结果.跳过.push('旧数据根：新根没有数据库，当前可能处于回退模式')
    return
  }
  try {
    if (fs.statSync(新库).size < fs.statSync(旧库).size) {
      结果.跳过.push('旧数据根：新库比旧库小，迁移可能不完整')
      return
    }
  } catch {
    结果.跳过.push('旧数据根：无法比较库体积')
    return
  }

  try {
    fs.rmSync(旧根, { recursive: true, force: true })
    结果.已删目录.push(旧根)
  } catch (错误) {
    结果.失败.push(`旧数据根：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

function 清理旧预演目录(结果: 清理结果): void {
  let 目录 = ''
  try {
    目录 = path.join(数据根目录(), '预演')
  } catch (错误) {
    结果.失败.push(`旧预演目录：取路径失败 ${错误 instanceof Error ? 错误.message : String(错误)}`)
    return
  }
  if (!fs.existsSync(目录)) {
    结果.跳过.push('旧预演目录：本来就不存在')
    return
  }
  try {
    fs.rmSync(目录, { recursive: true, force: true })
    结果.已删目录.push(目录)
  } catch (错误) {
    结果.失败.push(`旧预演目录：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 启动时调用一次；任何一项失败都不影响启动 */
export function 清理历史残留(): 清理结果 {
  const 结果: 清理结果 = { 已删表: [], 已删目录: [], 跳过: [], 失败: [] }
  清理死表(结果)
  清理旧预演目录(结果)
  清理旧数据根(结果)
  return 结果
}
