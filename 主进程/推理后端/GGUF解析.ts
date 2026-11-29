import fs from 'node:fs'
import path from 'node:path'
import type { 模型档案 } from '../../共享/推理'

const GB = 1024 ** 3

/** 量化名 → 每 1B 参数占用字节（含少量对齐开销，用于按文件大小反推参数量） */
const 每参数字节: Array<[RegExp, number]> = [
  [/IQ1/i, 0.24],
  [/Q2_K/i, 0.3],
  [/IQ3/i, 0.36],
  [/Q3_K/i, 0.39],
  [/IQ4_XS/i, 0.51],
  [/Q4_0|Q4_1/i, 0.45],
  [/Q4_K/i, 0.55],
  [/Q5_K/i, 0.64],
  [/Q6_K/i, 0.75],
  [/Q8_0/i, 0.95],
  [/F16|BF16/i, 2.0],
  [/F32/i, 4.0]
]

export function 识别量化(文件名: string): string {
  const 名 = 文件名.toUpperCase()
  const 候选 = ['IQ1_S', 'IQ1_M', 'IQ2_XXS', 'IQ2_XS', 'IQ2_S', 'IQ2_M', 'IQ3_XXS', 'IQ3_XS', 'IQ3_S', 'IQ3_M', 'IQ4_XS', 'IQ4_NL', 'Q2_K', 'Q3_K_S', 'Q3_K_M', 'Q3_K_L', 'Q4_0', 'Q4_1', 'Q4_K_S', 'Q4_K_M', 'Q5_0', 'Q5_1', 'Q5_K_S', 'Q5_K_M', 'Q6_K', 'Q8_0', 'F16', 'BF16', 'F32']
  for (const 项 of 候选) if (名.includes(项)) return 项
  const 匹配 = 名.match(/[IQ][Q0-9][A-Z0-9_]*/) || 名.match(/Q[0-9]_[A-Z]/)
  return 匹配 ? 匹配[0] : '未识别'
}

function 每参数字节数(量化: string): number {
  for (const [匹配, 值] of 每参数字节) if (匹配.test(量化)) return 值
  return 0.55
}

type 元数据值 = string | number | boolean | null

/** 只读 GGUF 头部元数据（不加载张量）。返回字段字典，截断或版本不支持时返回 null */
function 解析GGUF头(缓冲: Buffer): { 字段: Map<string, 元数据值>; 版本: number } | null {
  let 位置 = 0
  const 读32 = () => {
    if (位置 + 4 > 缓冲.length) throw new Error('越界')
    const 值 = 缓冲.readUInt32LE(位置)
    位置 += 4
    return 值
  }
  const 读64 = () => {
    if (位置 + 8 > 缓冲.length) throw new Error('越界')
    const 值 = Number(缓冲.readBigUInt64LE(位置))
    位置 += 8
    return 值
  }
  const 读文本 = () => {
    const 长 = 读64()
    // chat_template 等字符串动辄几千到上万字节，上限只防非法头，不按「短字符串」卡
    if (长 < 0 || 长 > 8 * 1024 * 1024) throw new Error('字符串长度异常')
    if (位置 + 长 > 缓冲.length) throw new Error('越界')
    const 值 = 缓冲.toString('utf8', 位置, 位置 + 长)
    位置 += 长
    return 值
  }

  try {
    const 魔数 = 缓冲.toString('ascii', 0, 4)
    if (魔数 !== 'GGUF') return null
    位置 = 4
    const 版本 = 读32()
    if (版本 < 2 || 版本 > 4) return null
    const 张量数 = 读64()
    const 键值数 = 读64()
    if (张量数 > 1e6 || 键值数 > 1e5) return null

    const 字段 = new Map<string, 元数据值>()
    for (let i = 0; i < 键值数; i += 1) {
      const 键 = 读文本()
      const 类型 = 读32()
      let 值: 元数据值 = null
      switch (类型) {
        case 0:
          值 = 缓冲[位置]
          位置 += 1
          break
        case 1:
          值 = 缓冲.readInt8(位置)
          位置 += 1
          break
        case 2:
          值 = 缓冲.readUInt16LE(位置)
          位置 += 2
          break
        case 3:
          值 = 缓冲.readInt16LE(位置)
          位置 += 2
          break
        case 4:
          值 = 读32()
          break
        case 5: {
          位置 += 4 // 跳过，类型区分不重要
          值 = 缓冲.readInt32LE(位置 - 4)
          break
        }
        case 6: {
          值 = 缓冲.readFloatLE(位置)
          位置 += 4
          break
        }
        case 7:
          值 = 缓冲[位置] === 1
          位置 += 1
          break
        case 8:
          值 = 读文本()
          break
        case 10:
          值 = 读64()
          break
        case 11: {
          const 低 = 读32()
          const 高 = 缓冲.readInt32LE(位置)
          值 = 低 + 高 * 4294967296
          位置 += 4
          break
        }
        case 12: {
          值 = 缓冲.readDoubleLE(位置)
          位置 += 8
          break
        }
        case 9: {
          const 元素类型 = 读32()
          const 元素数 = 读64()
          // 词表 24 万条、merge 24 万条都属正常，上限只挡异常头；真正的边界由缓冲长度兜底
          if (元素数 > 8e6) throw new Error('数组过长')
          if (元素类型 === 8) {
            for (let j = 0; j < 元素数; j += 1) 读文本()
          } else if (元素类型 >= 0 && 元素类型 <= 12) {
            const 步长 = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8][元素类型] || 0
            位置 += 步长 * 元素数
            if (位置 > 缓冲.length) throw new Error('越界')
          } else {
            throw new Error('未知数组类型')
          }
          值 = null
          break
        }
        default:
          return null
      }
      字段.set(键, 值)
      if (位置 > 缓冲.length) throw new Error('越界')
    }
    return { 字段, 版本 }
  } catch {
    return null
  }
}

/** 读取模型档案：GGUF 解析失败也给出文件级结论（大小、量化），不让上层崩 */
export function 读取模型档案(文件: string): 模型档案 {
  const 基础: 模型档案 = {
    路径: 文件,
    文件名: path.basename(文件),
    大小GB: 0,
    架构: '',
    层数: 0,
    注意力头: 0,
    注意力头KV: 0,
    隐藏维度: 0,
    训练上下文: 0,
    专家数: 0,
    是否MoE: false,
    量化: 识别量化(path.basename(文件)),
    可解析: false,
    说明: []
  }
  try {
    const 状态 = fs.statSync(文件)
    基础.大小GB = Math.round((状态.size / GB) * 100) / 100
  } catch {
    基础.说明.push('文件不存在或不可读')
    return 基础
  }

  const 头长 = Math.min(96 * 1024 * 1024, fs.statSync(文件).size)
  let 缓冲: Buffer
  try {
    缓冲 = Buffer.alloc(头长)
    const 句柄 = fs.openSync(文件, 'r')
    fs.readSync(句柄, 缓冲, 0, 头长, 0)
    fs.closeSync(句柄)
  } catch {
    基础.说明.push('无法读取文件头')
    return 基础
  }

  const 解析 = 解析GGUF头(缓冲)
  if (!解析) {
    基础.说明.push('GGUF 元数据不可解析（可能不是 GGUF、版本过新或头部结构异常），仅按文件大小与量化名估算')
    return 基础
  }

  const 字段 = 解析.字段
  const 架构 = String(字段.get('general.architecture') || '')
  const 前缀 = 架构 ? `${架构}.` : ''
  const 层数 = Number(字段.get(`${前缀}block_count`) || 0)
  const 头数 = Number(字段.get(`${前缀}attention.head_count`) || 0)
  const 头数KV = Number(字段.get(`${前缀}attention.head_count_kv`) || 头数)
  const 隐藏 = Number(字段.get(`${前缀}embedding_length`) || 0)
  const 上下文 = Number(字段.get(`${前缀}context_length`) || 0)
  const 专家数 = Number(字段.get(`${前缀}expert_count`) || 0)
  const 文件类型 = Number(字段.get('general.file_type') ?? -1)

  基础.架构 = 架构 || '未知'
  基础.层数 = Number.isFinite(层数) ? 层数 : 0
  基础.注意力头 = Number.isFinite(头数) ? 头数 : 0
  基础.注意力头KV = Number.isFinite(头数KV) ? 头数KV : 0
  基础.隐藏维度 = Number.isFinite(隐藏) ? 隐藏 : 0
  基础.训练上下文 = Number.isFinite(上下文) ? 上下文 : 0
  基础.专家数 = Number.isFinite(专家数) ? 专家数 : 0
  基础.是否MoE = 基础.专家数 > 0
  基础.可解析 = 基础.层数 > 0
  if (文件类型 >= 0) 基础.说明.push(`GGUF 文件类型编号 ${文件类型}`)
  基础.说明.push(
     `${基础.架构}｜${基础.层数} 层｜头 ${基础.注意力头}/${基础.注意力头KV} KV｜隐藏 ${基础.隐藏维度}｜训练上下文 ${基础.训练上下文}`
  )
  if (基础.是否MoE) 基础.说明.push(`MoE 模型：${基础.专家数} 个专家（专家层可交给 CPU 以省显存）`)
  return 基础
}

/** 按文件大小与量化反推参数量（B）。这是估算值，界面需标注「估算」 */
export function 估算参数量(档案: 模型档案): number {
  if (档案.大小GB <= 0) return 0
  const 每参 = 每参数字节数(档案.量化)
  return Math.round((档案.大小GB / 每参) * 10) / 10
}

