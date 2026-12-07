import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  超进化基因,
  超进化基因校验,
  超进化基因看板,
  超进化基因适应度,
  超进化记忆块,
  超进化候选,
  超进化策略片段,
  超进化工具,
  超进化验证结果
} from '../../共享/类型'
import { 追加超进化审计 } from './审计'
import { 读超进化JSON, 读超进化JSON目录, 超进化目录, 写超进化JSON } from './数据'

function 密钥目录(): string {
  return 超进化目录('基因')
}

function 确保密钥(): { 私钥: string; 公钥: string } {
  const 目录 = 密钥目录()
  const 私钥文件 = path.join(目录, '私钥.pem')
  const 公钥文件 = path.join(目录, '公钥.pem')
  fs.mkdirSync(目录, { recursive: true })
  if (!fs.existsSync(私钥文件) || !fs.existsSync(公钥文件)) {
    const 对 = crypto.generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' }
    })
    fs.writeFileSync(私钥文件, 对.privateKey, { encoding: 'utf8', mode: 0o600 })
    fs.writeFileSync(公钥文件, 对.publicKey, 'utf8')
  }
  return { 私钥: fs.readFileSync(私钥文件, 'utf8'), 公钥: fs.readFileSync(公钥文件, 'utf8') }
}

function 规范(值: unknown): unknown {
  if (Array.isArray(值)) return 值.map(规范)
  if (值 && typeof 值 === 'object') {
    return Object.keys(值 as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((结果, 键) => {
        结果[键] = 规范((值 as Record<string, unknown>)[键])
        return 结果
      }, {})
  }
  return 值
}

export function 哈希值(值: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(规范(值))).digest('hex')
}

export function 签名值(数据: string): string {
  return crypto.sign(null, Buffer.from(数据), 确保密钥().私钥).toString('base64')
}

export function 验签值(数据: string, 签名: string, 公钥: string): boolean {
  try {
    return crypto.verify(null, Buffer.from(数据), 公钥, Buffer.from(签名, 'base64'))
  } catch {
    return false
  }
}

function 基因数据(基因: 超进化基因): Omit<超进化基因, '签名' | '公钥' | '数据哈希'> {
  const 数据: Omit<超进化基因, '签名' | '公钥' | '数据哈希'> = {
    id: 基因.id,
    标题: 基因.标题,
    摘要: 基因.摘要,
    候选id: 基因.候选id,
    快照id: 基因.快照id,
    验证通过: 基因.验证通过,
    创建时间: 基因.创建时间
  }
  if (基因.来源类型) 数据.来源类型 = 基因.来源类型
  if (基因.工具id) 数据.工具id = 基因.工具id
  if (基因.技能文件) 数据.技能文件 = 基因.技能文件
  return 数据
}

function 记忆文件(): string {
  return path.join(超进化目录('记忆链'), '链.ndjson')
}

function 读记忆(): 超进化记忆块[] {
  try {
    return fs
      .readFileSync(记忆文件(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((行) => JSON.parse(行) as 超进化记忆块)
  } catch {
    return []
  }
}

function 追加记忆(类型: string, 摘要: string, 基因id?: string): 超进化记忆块 {
  const 全部 = 读记忆()
  const 前哈希 = 全部[全部.length - 1]?.本哈希 || '0'.repeat(64)
  const 字段 = {
    序号: 全部.length + 1,
    时间: Date.now(),
    类型,
    摘要: String(摘要 || '').slice(0, 1000),
    基因id: 基因id || '',
    前哈希
  }
  const 本哈希 = 哈希值(字段)
  const 块: 超进化记忆块 = { ...字段, 本哈希, 签名: 签名值(本哈希) }
  fs.mkdirSync(path.dirname(记忆文件()), { recursive: true })
  fs.appendFileSync(记忆文件(), `${JSON.stringify(块)}\n`, 'utf8')
  return 块
}

/* ------------------------------ 适应度与淘汰 ------------------------------ */

function 适应度目录(): string {
  return path.join(超进化目录('基因'), '适应度')
}

function 适应度文件(基因id: string): string {
  return path.join(适应度目录(), `${基因id}.json`)
}

function 默认适应度(基因: 超进化基因): 超进化基因适应度 {
  const 存活毫秒 = Math.max(0, Date.now() - Number(基因.创建时间 || Date.now()))
  return {
    基因id: 基因.id,
    采纳次数: 0,
    回滚次数: 0,
    存活毫秒,
    适应度: Number(Math.min(1, Math.max(0, 0.4 + 存活毫秒 / 86_400_000 * 0.01)).toFixed(3)),
    淘汰: false,
    最近评估时间: Date.now(),
    说明: '新基因，按存活时长建立初始适应度；被采纳/回滚后再调整'
  }
}

function 计算适应度(记录: 超进化基因适应度, 基因: 超进化基因): 超进化基因适应度 {
  const 存活毫秒 = Math.max(记录.存活毫秒, Date.now() - Number(基因.创建时间 || Date.now()))
  const 天数 = 存活毫秒 / 86_400_000
  const 分数 = Math.min(
    1,
    Math.max(
      0,
      0.35 + 记录.采纳次数 * 0.22 + Math.min(0.2, 天数 * 0.01) - 记录.回滚次数 * 0.35
    )
  )
  return {
    ...记录,
    存活毫秒,
    适应度: Number(分数.toFixed(3)),
    最近评估时间: Date.now(),
    淘汰: 记录.淘汰 || (记录.采纳次数 === 0 && 天数 > 30 && 分数 < 0.3),
    说明:
      记录.采纳次数 > 0
        ? `被采纳 ${记录.采纳次数} 次，回滚 ${记录.回滚次数} 次，存活 ${Math.round(天数)} 天`
        : 记录.淘汰
          ? `30 天未被采纳且适应度 ${Number(分数.toFixed(3))}，已归档淘汰`
          : '尚未被采纳；继续观察存活时长'
  }
}

export function 读取基因适应度(基因: 超进化基因): 超进化基因适应度 {
  const 已有 = 读超进化JSON<超进化基因适应度>(适应度文件(基因.id))
  const 记录 = 已有 || 默认适应度(基因)
  const 计算 = 计算适应度(记录, 基因)
  写超进化JSON(适应度文件(基因.id), 计算)
  return 计算
}

/** 基因被闭环采纳：适应度加分；由 进化.ts 在发布基因后调用 */
export function 记录基因采纳(基因id: string): 超进化基因适应度 | null {
  const 基因 = 读超进化JSON<超进化基因>(path.join(密钥目录(), `${基因id}.json`))
  if (!基因) return null
  const 记录 = 读取基因适应度(基因)
  const 更新 = 计算适应度({ ...记录, 采纳次数: 记录.采纳次数 + 1, 淘汰: false }, 基因)
  写超进化JSON(适应度文件(基因id), 更新)
  追加超进化审计('超进化.基因库', 基因id, '采纳', { 采纳次数: 更新.采纳次数, 适应度: 更新.适应度 })
  return 更新
}

/** 回滚关联：只影响适应度，不删除已签名基因 */
export function 记录基因回滚(基因id: string): 超进化基因适应度 | null {
  const 基因 = 读超进化JSON<超进化基因>(path.join(密钥目录(), `${基因id}.json`))
  if (!基因) return null
  const 记录 = 读取基因适应度(基因)
  const 更新 = 计算适应度({ ...记录, 回滚次数: 记录.回滚次数 + 1 }, 基因)
  写超进化JSON(适应度文件(基因id), 更新)
  追加超进化审计('超进化.基因库', 基因id, '回滚关联', { 回滚次数: 更新.回滚次数, 适应度: 更新.适应度 })
  return 更新
}

/** 低适应度自动淘汰：标记归档并移动到 基因/淘汰，不删除签名与内容 */
export function 维护基因库(): { 检查: number; 淘汰: number; 说明: string } {
  const 全部 = 列出全部基因()
  let 淘汰 = 0
  for (const 基因 of 全部) {
    const 记录 = 读取基因适应度(基因)
    if (!记录.淘汰) continue
    const 源 = path.join(密钥目录(), `${基因.id}.json`)
    const 目标 = path.join(超进化目录('基因', '淘汰'), `${基因.id}.json`)
    try {
      fs.mkdirSync(path.dirname(目标), { recursive: true })
      if (fs.existsSync(源)) fs.renameSync(源, 目标)
      淘汰 += 1
    } catch {
      // 移动失败时保留原位，下一次维护再试
    }
  }
  return {
    检查: 全部.length,
    淘汰,
    说明: 淘汰 > 0 ? `已淘汰 ${淘汰} 个低适应度基因并归档` : '没有需要淘汰的基因'
  }
}

/* ------------------------------ 策略片段 ------------------------------ */

function 策略目录(): string {
  return 超进化目录('策略')
}

export function 列出策略片段(): 超进化策略片段[] {
  return 读超进化JSON目录<超进化策略片段>(策略目录()).sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)
}

function 蒸馏策略(候选: 超进化候选, 基因id: string, 验证: 超进化验证结果): 超进化策略片段 {
  const 标题 = `策略：${候选.标题}`.slice(0, 120)
  const 已有 = 列出策略片段().find(
    (项) => 项.标题 === 标题 && 项.目标路径 === 候选.目标路径 && 项.来源基因id === 基因id
  )
  if (已有) return 已有
  const 片段: 超进化策略片段 = {
    id: `策略-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    标题,
    目标路径: 候选.目标路径,
    来源基因id: 基因id,
    来源候选id: 候选.id,
    步骤: [
      '先在世界模型跑反事实三问，确认最深一层风险',
      '创建源码副本快照，再写候选目标文件',
      `跑验证门：${验证.通过数}/${验证.总数}`,
      '失败按快照回滚，成功发布基因并记录审计'
    ],
    适用条件: [
      `目标路径：${候选.目标路径}`,
      `层级：${候选.层级}`,
      `候选标题关键词：${候选.标题.slice(0, 60)}`
    ],
    成功验证: `验证 ${验证.通过数}/${验证.总数} 通过`,
    创建时间: Date.now(),
    引用次数: 0
  }
  写超进化JSON(path.join(策略目录(), `${片段.id}.json`), 片段)
  追加记忆('策略蒸馏', `${片段.标题}（${片段.id}）`, 基因id)
  追加超进化审计('超进化.基因库', 片段.id, '蒸馏', { 基因id, 候选id: 候选.id })
  return 片段
}

/** 新候选推演前检索相似策略；只读，不改变策略内容 */
export function 检索策略片段(候选: 超进化候选, 上限 = 3): 超进化策略片段[] {
  const 词 = new Set(
    `${候选.标题} ${候选.描述} ${候选.目标路径}`
      .toLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fa5]+/)
      .filter((项) => 项.length >= 2)
  )
  return 列出策略片段()
    .map((项) => {
      const 片段词 = new Set(
        `${项.标题} ${项.目标路径} ${项.适用条件.join(' ')}`
          .toLowerCase()
          .split(/[^a-z0-9\u4e00-\u9fa5]+/)
          .filter((值) => 值.length >= 2)
      )
      let 命中 = 0
      for (const 值 of 词) if (片段词.has(值)) 命中 += 1
      return { 项, 命中 }
    })
    .filter((项) => 项.命中 >= 2 || 项.项.目标路径 === 候选.目标路径)
    .sort((甲, 乙) => 乙.命中 - 甲.命中)
    .slice(0, 上限)
    .map((项) => 项.项)
}

/** 基因库看板：只读聚合，供页面显示适应度与淘汰情况 */
export function 汇总基因看板(): 超进化基因看板 {
  const 全部 = 列出全部基因()
  const 适应度 = 全部.map((基因) => 读取基因适应度(基因))
  const 活跃 = 适应度.filter((项) => !项.淘汰)
  const 淘汰 = 适应度.filter((项) => 项.淘汰)
  const 平均 = 适应度.length
    ? Number((适应度.reduce((合计, 项) => 合计 + 项.适应度, 0) / 适应度.length).toFixed(3))
    : 0
  const 最佳 = 适应度.slice().sort((甲, 乙) => 乙.适应度 - 甲.适应度)[0]
  return {
    总数: 全部.length,
    活跃: 活跃.length,
    淘汰: 淘汰.length,
    平均适应度: 平均,
    最佳,
    策略片段数: 列出策略片段().length
  }
}

function 列出全部基因(): 超进化基因[] {
  const 目录 = 密钥目录()
  const 结果: 超进化基因[] = []
  for (const 子目录 of [目录, path.join(目录, '淘汰')]) {
    try {
      for (const 名 of fs.readdirSync(子目录)) {
        if (!名.endsWith('.json')) continue
        const 项 = 读超进化JSON<超进化基因>(path.join(子目录, 名))
        if (项?.id) 结果.push(项)
      }
    } catch {
      // 目录不存在时跳过
    }
  }
  return 结果.sort((甲, 乙) => 乙.创建时间 - 甲.创建时间)
}

export function 发布超进化基因(输入: {
  候选: 超进化候选
  验证: 超进化验证结果
  快照id: string
}): { 基因: 超进化基因; 记忆: 超进化记忆块 } {
  if (!输入.验证?.通过) throw new Error('验证未通过，不能发布基因')
  const 创建时间 = Date.now()
  const id = `gene-${创建时间}-${crypto.randomBytes(3).toString('hex')}`
  const 数据哈希 = 哈希值({
    id,
    标题: 输入.候选.标题,
    摘要: 输入.候选.描述,
    候选id: 输入.候选.id,
    来源类型: '候选',
    快照id: 输入.快照id,
    验证通过: true,
    创建时间
  })
  const 密钥 = 确保密钥()
  const 基因: 超进化基因 = {
    id,
    标题: 输入.候选.标题,
    摘要: 输入.候选.描述,
    候选id: 输入.候选.id,
    来源类型: '候选',
    快照id: 输入.快照id,
    验证通过: true,
    创建时间,
    数据哈希,
    签名: 签名值(数据哈希),
    公钥: 密钥.公钥
  }
  写超进化JSON(path.join(密钥目录(), `${基因.id}.json`), 基因)
  写超进化JSON(适应度文件(基因.id), 默认适应度(基因))
  const 记忆 = 追加记忆('基因发布', `${基因.标题}（${基因.id}）`, 基因.id)
  蒸馏策略(输入.候选, 基因.id, 输入.验证)
  追加超进化审计('超进化.基因库', 基因.id, '发布', { 候选id: 基因.候选id, 数据哈希 })
  return { 基因, 记忆 }
}

/**
 * L3 工具交付后的沉淀路径：工具目录 + 技能说明已经落盘，再签发一条工具基因。
 * 工具基因与候选基因共用同一把 Ed25519 密钥、同一条哈希记忆链，但来源字段区分。
 */
export function 发布超进化工具基因(工具: 超进化工具): { 基因: 超进化基因; 记忆: 超进化记忆块 } {
  if (!工具?.id) throw new Error('工具基因缺少工具 id')
  if (!工具.已入库) throw new Error('工具尚未完成技能入库，不能发布工具基因')
  const 创建时间 = Date.now()
  const id = `gene-${创建时间}-${crypto.randomBytes(3).toString('hex')}`
  const 标题 = `工具基因：${工具.名称}`
  const 摘要 = `${工具.描述}；工具 ${工具.id}，技能 ${工具.技能文件 || '未记录'}`
  const 数据哈希 = 哈希值({
    id,
    标题,
    摘要,
    候选id: '',
    来源类型: '工具',
    工具id: 工具.id,
    ...(工具.技能文件 ? { 技能文件: 工具.技能文件 } : {}),
    验证通过: true,
    创建时间
  })
  const 密钥 = 确保密钥()
  const 基因: 超进化基因 = {
    id,
    标题,
    摘要,
    候选id: '',
    来源类型: '工具',
    工具id: 工具.id,
    技能文件: 工具.技能文件 || '',
    验证通过: true,
    创建时间,
    数据哈希,
    签名: 签名值(数据哈希),
    公钥: 密钥.公钥
  }
  写超进化JSON(path.join(密钥目录(), `${基因.id}.json`), 基因)
  写超进化JSON(适应度文件(基因.id), 默认适应度(基因))
  const 记忆 = 追加记忆('工具基因发布', `${标题}（${基因.id}）`, 基因.id)
  追加超进化审计('超进化.基因库', 基因.id, '发布工具基因', { 工具id: 工具.id, 数据哈希 })
  return { 基因, 记忆 }
}

export function 列出超进化基因(): 超进化基因[] {
  return 列出全部基因().filter((项) => !读取基因适应度(项).淘汰)
}

/** L6：校验基因签名与哈希记忆链；归档淘汰的基因也校验，不能因为移出主目录就跳过 */
export function 校验超进化基因(): 超进化基因校验 {
  const 失败: string[] = []
  const 基因 = 列出全部基因()
  for (const 项 of 基因) {
    if (哈希值(基因数据(项)) !== 项.数据哈希) 失败.push(`基因 ${项.id} 数据哈希不匹配`)
    if (!验签值(项.数据哈希, 项.签名, 项.公钥)) 失败.push(`基因 ${项.id} 签名无效`)
  }
  const 记忆 = 读记忆()
  const 当前公钥 = 确保密钥().公钥
  let 前哈希 = '0'.repeat(64)
  for (let 序 = 0; 序 < 记忆.length; 序 += 1) {
    const 块 = 记忆[序]
    if (块.序号 !== 序 + 1) 失败.push(`记忆块 ${序 + 1} 序号不连续`)
    if (块.前哈希 !== 前哈希) 失败.push(`记忆块 ${块.序号} 前哈希不匹配`)
    const 字段 = { 序号: 块.序号, 时间: 块.时间, 类型: 块.类型, 摘要: 块.摘要, 基因id: 块.基因id || '', 前哈希: 块.前哈希 }
    if (哈希值(字段) !== 块.本哈希) 失败.push(`记忆块 ${块.序号} 内容被改动`)
    if (!验签值(块.本哈希, 块.签名, 当前公钥)) 失败.push(`记忆块 ${块.序号} 签名无效`)
    前哈希 = 块.本哈希
  }
  return {
    通过: 失败.length === 0,
    基因数: 基因.length,
    记忆链长度: 记忆.length,
    说明: 失败.length ? 失败.join('；') : `基因 ${基因.length} 个、记忆块 ${记忆.length} 个全部通过`,
    失败
  }
}

export function 导出超进化基因(id: string): 超进化基因 {
  if (!/^gene-[0-9]+-[a-f0-9]{6}$/.test(String(id || ''))) throw new Error('基因 id 非法')
  const 基因 = 读超进化JSON<超进化基因>(path.join(密钥目录(), `${id}.json`))
  if (!基因) throw new Error('基因不存在')
  return 基因
}

export function 导入超进化基因(基因: 超进化基因): 超进化基因 {
  if (!基因 || !/^gene-[0-9]+-[a-f0-9]{6}$/.test(String(基因.id || ''))) throw new Error('导入基因 id 非法')
  if (哈希值(基因数据(基因)) !== 基因.数据哈希) throw new Error('导入基因数据哈希不匹配')
  if (!验签值(基因.数据哈希, 基因.签名, 基因.公钥)) throw new Error('导入基因签名无效')
  const 目标 = path.join(密钥目录(), `${基因.id}.json`)
  if (!fs.existsSync(目标)) 写超进化JSON(目标, 基因)
  追加记忆('基因导入', `${基因.标题}（${基因.id}）`, 基因.id)
  追加超进化审计('超进化.基因库', 基因.id, '导入', { 数据哈希: 基因.数据哈希 })
  return 基因
}

/** L6 能力入口 */
export function 执行基因动作(输入: {
  动作: '发布' | '发布工具' | '列表' | '校验' | '导出' | '导入' | '采纳' | '回滚关联' | '策略' | '看板' | '维护'
  候选?: 超进化候选
  工具?: 超进化工具
  验证?: 超进化验证结果
  快照id?: string
  id?: string
  基因?: 超进化基因
}):
  | 超进化基因[]
  | 超进化基因校验
  | 超进化基因
  | 超进化基因适应度
  | 超进化策略片段[]
  | 超进化基因看板
  | { 检查: number; 淘汰: number; 说明: string }
  | null
  | { 策略: 超进化策略片段[] }
  | { 基因: 超进化基因; 记忆: 超进化记忆块 } {
  if (输入?.动作 === '发布') {
    if (!输入.候选 || !输入.验证 || !输入.快照id) throw new Error('发布基因缺少候选、验证或快照 id')
    return 发布超进化基因({ 候选: 输入.候选, 验证: 输入.验证, 快照id: 输入.快照id })
  }
  if (输入?.动作 === '发布工具') {
    if (!输入.工具) throw new Error('发布工具基因缺少工具数据')
    return 发布超进化工具基因(输入.工具)
  }
  if (输入?.动作 === '列表') return 列出超进化基因()
  if (输入?.动作 === '校验') return 校验超进化基因()
  if (输入?.动作 === '导出') return 导出超进化基因(String(输入.id || ''))
  if (输入?.动作 === '导入') {
    if (!输入.基因) throw new Error('导入基因缺少数据')
    return 导入超进化基因(输入.基因)
  }
  if (输入?.动作 === '采纳') {
    const 结果 = 记录基因采纳(String(输入.id || ''))
    if (!结果) throw new Error('基因不存在，无法记录采纳')
    return 结果
  }
  if (输入?.动作 === '回滚关联') {
    const 快照id = String(输入.快照id || '')
    const 命中 = 列出全部基因().find((项) => 项.快照id === 快照id)
    if (!命中) return null
    const 结果 = 记录基因回滚(命中.id)
    if (!结果) throw new Error('回滚关联基因不存在')
    return 结果
  }
  if (输入?.动作 === '策略') return { 策略: 列出策略片段() }
  if (输入?.动作 === '看板') return 汇总基因看板()
  if (输入?.动作 === '维护') return 维护基因库()
  throw new Error(`未知基因动作：${String(输入?.动作 || '空')}`)
}

export function 基因数量(): number {
  return 列出超进化基因().length
}

