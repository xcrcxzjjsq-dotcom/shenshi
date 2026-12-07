/**
 * 本地 HNSW 向量索引（知识库语义检索专用）。
 *
 * 纯 TypeScript 实现，不引入原生扩展；索引与归一化向量一起持久化到
 * 数据目录，启动时校验数据库签名后直接加载，不再全量扫描 SQLite 向量表。
 */
import fs from 'node:fs'
import path from 'node:path'

export interface 索引条目 {
  id: number
  向量: Float32Array
}

export interface 检索命中 {
  id: number
  相似度: number
}

interface 图节点 {
  id: number
  层: number
  邻居: number[][]
}

interface 堆项 {
  i: number
  d: number
}

/** 小顶堆：距离越小越先出 */
class 小顶堆 {
  数据: 堆项[] = []
  get 长度(): number {
    return this.数据.length
  }
  推(项: 堆项): void {
    const 表 = this.数据
    表.push(项)
    let 位 = 表.length - 1
    while (位 > 0) {
      const 父 = (位 - 1) >> 1
      if (表[父].d <= 表[位].d) break
      ;[表[父], 表[位]] = [表[位], 表[父]]
      位 = 父
    }
  }
  弹(): 堆项 | null {
    const 表 = this.数据
    if (表.length === 0) return null
    const 顶 = 表[0]
    const 尾 = 表.pop() as 堆项
    if (表.length > 0) {
      表[0] = 尾
      let 位 = 0
      for (;;) {
        const 左 = 位 * 2 + 1
        const 右 = 左 + 1
        let 小 = 位
        if (左 < 表.length && 表[左].d < 表[小].d) 小 = 左
        if (右 < 表.length && 表[右].d < 表[小].d) 小 = 右
        if (小 === 位) break
        ;[表[位], 表[小]] = [表[小], 表[位]]
        位 = 小
      }
    }
    return 顶
  }
  看(): 堆项 | null {
    return this.数据[0] || null
  }
}

/** 大顶堆：距离越大越先出，用来保留最近的 ef 个候选 */
class 大顶堆 {
  数据: 堆项[] = []
  get 长度(): number {
    return this.数据.length
  }
  推(项: 堆项): void {
    const 表 = this.数据
    表.push(项)
    let 位 = 表.length - 1
    while (位 > 0) {
      const 父 = (位 - 1) >> 1
      if (表[父].d >= 表[位].d) break
      ;[表[父], 表[位]] = [表[位], 表[父]]
      位 = 父
    }
  }
  弹(): 堆项 | null {
    const 表 = this.数据
    if (表.length === 0) return null
    const 顶 = 表[0]
    const 尾 = 表.pop() as 堆项
    if (表.length > 0) {
      表[0] = 尾
      let 位 = 0
      for (;;) {
        const 左 = 位 * 2 + 1
        const 右 = 左 + 1
        let 大 = 位
        if (左 < 表.length && 表[左].d > 表[大].d) 大 = 左
        if (右 < 表.length && 表[右].d > 表[大].d) 大 = 右
        if (大 === 位) break
        ;[表[位], 表[大]] = [表[大], 表[位]]
        位 = 大
      }
    }
    return 顶
  }
  看(): 堆项 | null {
    return this.数据[0] || null
  }
}

export function 归一化向量(值: Float32Array): Float32Array {
  let 平方 = 0
  for (let i = 0; i < 值.length; i += 1) 平方 += 值[i] * 值[i]
  const 范 = Math.sqrt(平方)
  if (!Number.isFinite(范) || 范 === 0) return new Float32Array(值.length)
  const 输出 = new Float32Array(值.length)
  for (let i = 0; i < 值.length; i += 1) 输出[i] = 值[i] / 范
  return 输出
}

function 点积(甲: Float32Array, 乙: Float32Array): number {
  let 甲和 = 0
  let 乙和 = 0
  let 丙和 = 0
  let 丁和 = 0
  const 长 = 甲.length
  let i = 0
  for (; i + 3 < 长; i += 4) {
    甲和 += 甲[i] * 乙[i]
    乙和 += 甲[i + 1] * 乙[i + 1]
    丙和 += 甲[i + 2] * 乙[i + 2]
    丁和 += 甲[i + 3] * 乙[i + 3]
  }
  for (; i < 长; i += 1) 甲和 += 甲[i] * 乙[i]
  return 甲和 + 乙和 + 丙和 + 丁和
}

export interface 构建选项 {
  /** 每个节点每层的最大连接数 */
  M?: number
  /** 构建时保留的候选数 */
  ef构建?: number
}

export class HNSW索引 {
  readonly 维度: number
  readonly M: number
  readonly ef构建: number
  节点: 图节点[] = []
  向量: Float32Array[] = []
  入口 = -1
  最大层 = -1
  private 访问表 = new Int32Array(0)
  private 访问轮次 = 0

  constructor(维度: number, 选项: 构建选项 = {}) {
    this.维度 = 维度
    this.M = Math.max(4, Math.round(选项.M || 12))
    this.ef构建 = Math.max(this.M, Math.round(选项.ef构建 || 64))
  }

  get 节点数(): number {
    return this.节点.length
  }

  /** 复用访问标记数组，避免每次层内搜索都分配并清零 O(节点数) 内存 */
  private 新访问轮次(): number {
    if (this.访问表.length < this.节点.length) this.访问表 = new Int32Array(this.节点.length)
    if (this.访问轮次 >= 0x7ffffffe) {
      this.访问表.fill(0)
      this.访问轮次 = 0
    }
    this.访问轮次 += 1
    return this.访问轮次
  }

  private 随机层(): number {
    const 乘 = 1 / Math.log(this.M)
    return Math.floor(-Math.log(Math.max(1e-12, Math.random())) * 乘)
  }

  private 层内搜索(查询: Float32Array, 入口: number[], 层: number, ef: number): Array<堆项 & { i: number }> {
    const 轮次 = this.新访问轮次()
    const 访问 = this.访问表
    const 候选 = new 小顶堆()
    const 结果 = new 大顶堆()
    for (const 起 of 入口) {
      if (起 < 0 || 起 >= this.节点.length || 访问[起] === 轮次) continue
      访问[起] = 轮次
      const d = 1 - 点积(查询, this.向量[起])
      候选.推({ i: 起, d })
      结果.推({ i: 起, d })
    }
    while (候选.长度 > 0) {
      const 当前 = 候选.弹() as 堆项
      const 最差 = 结果.看()
      if (结果.长度 >= ef && 最差 && 当前.d > 最差.d) break
      const 邻居 = this.节点[当前.i]?.邻居[层] || []
      for (const 下一个 of 邻居) {
        if (下一个 < 0 || 下一个 >= this.节点.length || 访问[下一个] === 轮次) continue
        访问[下一个] = 轮次
        const d = 1 - 点积(查询, this.向量[下一个])
        const 边界 = 结果.看()
        if (结果.长度 < ef || !边界 || d < 边界.d) {
          候选.推({ i: 下一个, d })
          结果.推({ i: 下一个, d })
          if (结果.长度 > ef) 结果.弹()
        }
      }
    }
    return 结果.数据.slice().sort((甲, 乙) => 甲.d - 乙.d) as Array<堆项 & { i: number }>
  }

  private 选邻居(目标: number, 候选: number[], 上限: number): number[] {
    const 向量 = this.向量[目标]
    const 排序 = 候选
      .filter((i, 序) => i !== 目标 && 候选.indexOf(i) === 序)
      .map((i) => ({ i, d: 1 - 点积(向量, this.向量[i]) }))
      .sort((甲, 乙) => 甲.d - 乙.d)
    return 排序.slice(0, 上限).map((项) => 项.i)
  }

  /** 插入单个向量；向量应已归一化 */
  插入(id: number, 向量: Float32Array): void {
    if (向量.length !== this.维度) throw new Error(`向量维度不一致：期望 ${this.维度}，实际 ${向量.length}`)
    const 新 = this.节点.length
    const 层 = this.随机层()
    this.向量.push(向量)
    this.节点.push({ id, 层, 邻居: Array.from({ length: 层 + 1 }, () => []) })
    if (this.入口 < 0) {
      this.入口 = 新
      this.最大层 = 层
      return
    }
    let 当前 = this.入口
    for (let 层号 = this.最大层; 层号 > 层; 层号 -= 1) {
      const 结果 = this.层内搜索(向量, [当前], 层号, 1)
      if (结果.length > 0) 当前 = 结果[0].i
    }
    const 起点 = [当前]
    for (let 层号 = Math.min(层, this.最大层); 层号 >= 0; 层号 -= 1) {
      const 候选 = this.层内搜索(向量, 起点, 层号, this.ef构建)
      const 邻居 = this.选邻居(新, 候选.map((项) => 项.i), this.M)
      this.节点[新].邻居[层号] = 邻居
      for (const 邻居位 of 邻居) {
        const 表 = this.节点[邻居位].邻居[层号] || []
        表.push(新)
        this.节点[邻居位].邻居[层号] = this.选邻居(邻居位, 表, this.M)
      }
      if (候选.length > 0) {
        起点.length = 0
        起点.push(候选[0].i)
      }
    }
    if (层 > this.最大层) {
      this.最大层 = 层
      this.入口 = 新
    }
  }

  查询(查询向量: Float32Array, 上限: number, ef搜索 = 0): 检索命中[] {
    if (this.节点.length === 0 || 查询向量.length !== this.维度) return []
    const 目标 = Math.max(1, Math.round(上限))
    const ef = Math.max(目标, Math.round(ef搜索 || Math.max(64, 目标 * 8)))
    let 当前 = this.入口
    for (let 层号 = this.最大层; 层号 > 0; 层号 -= 1) {
      const 结果 = this.层内搜索(查询向量, [当前], 层号, 1)
      if (结果.length > 0) 当前 = 结果[0].i
    }
    const 结果 = this.层内搜索(查询向量, [当前], 0, ef).slice(0, 目标)
    return 结果.map((项) => ({ id: this.节点[项.i].id, 相似度: Math.round((1 - 项.d) * 1e6) / 1e6 }))
  }

  /** 打包成可持久化对象：归一化向量 + 图 */
  导出(): {
    维度: number
    M: number
    节点: Array<{ id: number; 层: number; 邻居: number[][] }>
    向量: Float32Array[]
    入口: number
    最大层: number
  } {
    return {
      维度: this.维度,
      M: this.M,
      节点: this.节点.map((项) => ({ id: 项.id, 层: 项.层, 邻居: 项.邻居 })),
      向量: this.向量,
      入口: this.入口,
      最大层: this.最大层
    }
  }
}

const 魔数 = 'SSHNSW01'

export interface 索引文件头 {
  维度: number
  节点数: number
  M: number
}

/** 读取索引文件头，不做完整加载；文件不存在或损坏返回 null */
export function 读取索引头(文件: string): 索引文件头 | null {
  try {
    const 缓冲 = fs.readFileSync(文件)
    if (缓冲.length < 28) return null
    if (缓冲.subarray(0, 8).toString('utf8') !== 魔数) return null
    const 版本 = 缓冲.readUInt32LE(8)
    if (版本 !== 1) return null
    return { 维度: 缓冲.readUInt32LE(12), 节点数: 缓冲.readUInt32LE(16), M: 缓冲.readUInt16LE(20) }
  } catch {
    return null
  }
}

export function 保存索引(文件: string, 索引: HNSW索引): void {
  const 包 = 索引.导出()
  const 头长 = 32
  const 图长 = 4 + 包.节点.reduce((和, 项) => 和 + 4 + 2 + 项.邻居.reduce((小和, 表) => 小和 + 4 + 表.length * 4, 0), 0)
  const 向量长 = 包.节点.length * 包.维度 * 4
  const 缓冲 = Buffer.allocUnsafe(头长 + 图长 + 向量长)
  缓冲.write(魔数, 0, 'utf8')
  缓冲.writeUInt32LE(1, 8)
  缓冲.writeUInt32LE(包.维度, 12)
  缓冲.writeUInt32LE(包.节点.length, 16)
  缓冲.writeUInt16LE(包.M, 20)
  缓冲.writeInt32LE(包.入口, 22)
  缓冲.writeInt32LE(包.最大层, 26)
  let 位 = 头长
  缓冲.writeUInt32LE(包.节点.length, 位)
  位 += 4
  for (const 节点 of 包.节点) {
    缓冲.writeInt32LE(节点.id, 位)
    位 += 4
    缓冲.writeUInt16LE(节点.层, 位)
    位 += 2
    for (const 表 of 节点.邻居) {
      缓冲.writeUInt32LE(表.length, 位)
      位 += 4
      for (const 邻居 of 表) {
        缓冲.writeInt32LE(邻居, 位)
        位 += 4
      }
    }
  }
  for (const 向量 of 包.向量) {
    for (let i = 0; i < 包.维度; i += 1) {
      缓冲.writeFloatLE(向量[i], 位)
      位 += 4
    }
  }
  const 临时 = `${文件}.tmp-${process.pid}`
  fs.writeFileSync(临时, 缓冲)
  fs.renameSync(临时, 文件)
}

export function 加载索引(文件: string): HNSW索引 | null {
  try {
    const 缓冲 = fs.readFileSync(文件)
    if (缓冲.length < 32 || 缓冲.subarray(0, 8).toString('utf8') !== 魔数) return null
    if (缓冲.readUInt32LE(8) !== 1) return null
    const 维度 = 缓冲.readUInt32LE(12)
    const 节点数 = 缓冲.readUInt32LE(16)
    const M = 缓冲.readUInt16LE(20)
    const 入口 = 缓冲.readInt32LE(22)
    const 最大层 = 缓冲.readInt32LE(26)
    if (维度 <= 0 || 维度 > 8192 || 节点数 < 0) return null
    const 索引 = new HNSW索引(维度, { M })
    索引.入口 = 入口
    索引.最大层 = 最大层
    let 位 = 32
    if (缓冲.readUInt32LE(位) !== 节点数) return null
    位 += 4
    for (let i = 0; i < 节点数; i += 1) {
      if (位 + 6 > 缓冲.length) return null
      const id = 缓冲.readInt32LE(位)
      位 += 4
      const 层 = 缓冲.readUInt16LE(位)
      位 += 2
      const 邻居: number[][] = []
      for (let 层号 = 0; 层号 <= 层; 层号 += 1) {
        if (位 + 4 > 缓冲.length) return null
        const 数 = 缓冲.readUInt32LE(位)
        位 += 4
        if (位 + 数 * 4 > 缓冲.length) return null
        const 表: number[] = []
        for (let k = 0; k < 数; k += 1) {
          表.push(缓冲.readInt32LE(位))
          位 += 4
        }
        邻居.push(表)
      }
      索引.节点.push({ id, 层, 邻居 })
    }
    for (let i = 0; i < 节点数; i += 1) {
      if (位 + 维度 * 4 > 缓冲.length) return null
      const 向量 = new Float32Array(维度)
      for (let k = 0; k < 维度; k += 1) {
        向量[k] = 缓冲.readFloatLE(位)
        位 += 4
      }
      索引.向量.push(向量)
    }
    return 索引
  } catch {
    return null
  }
}

/** 从一批条目构建索引；返回 null 表示没有可用向量 */
export function 构建索引(条目: 索引条目[], 维度: number, 选项: 构建选项 = {}): HNSW索引 | null {
  if (条目.length === 0) return null
  const 索引 = new HNSW索引(维度, 选项)
  for (const 项 of 条目) {
    if (项.向量.length !== 维度) continue
    const 归一 = 归一化向量(项.向量)
    if (归一.every((值) => 值 === 0)) continue
    索引.插入(项.id, 归一)
  }
  return 索引.节点数 > 0 ? 索引 : null
}

export function 索引文件路径(目录: string, 模型键: string): string {
  const 安全 = String(模型键 || '默认').replace(/[^0-9A-Za-z\u4e00-\u9fa5_-]+/g, '_').slice(0, 80)
  return path.join(目录, `知识向量-${安全}.hnsw`)
}
