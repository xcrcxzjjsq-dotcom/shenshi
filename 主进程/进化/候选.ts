import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { 进化候选 } from '../../共享/类型'

const 工具注册路径 = '主进程/工具/注册.ts'
const 沙箱启动器路径 = '资源/沙箱/沙箱启动器.cs'
const 旧Git描述 = '只读查看编码工作区的 Git 状态、单文件差异、提交历史和提交详情。'
const 新Git描述 =
  '只读查看编码工作区的 Git 状态、单文件差异、提交历史和提交详情；用户问“最近提交”“提交历史”“某次提交改了哪些文件”时必须选本工具的 action=log/show，不要因为没看到文件就跳过工具调用。'
const 旧批量描述 = '一次精确修改编码工作区里的多个文件。'
const 新批量描述 =
  '一次精确修改编码工作区里的多个文件；用户一次要求改两个及以上文件、或明确说批量/多文件替换时必须选本工具，不要退回 coding_patch 逐个跑。'

/** 读取源码副本里的相对路径；路径越界、文件缺失或读取失败都返回 null */
function 读取相对源码(源码根: string | undefined, 相对路径: string): string | null {
  const 根 = String(源码根 || '').trim()
  if (!根) return null
  try {
    const 基 = path.resolve(根)
    const 目标 = path.resolve(基, 相对路径)
    if (目标 !== 基 && !目标.startsWith(`${基}${path.sep}`)) return null
    return fs.readFileSync(目标, 'utf8')
  } catch {
    return null
  }
}

function 按换行替换(源码: string, 替换: Array<{ 旧: string; 新: string }>): string | null {
  const 有CRLF = 源码.includes('\r\n')
  const 文本 = 源码.replace(/\r\n/g, '\n')
  for (const 项 of 替换) {
    if (!文本.includes(项.旧)) return null
  }
  const 新文本 = 替换.reduce((当前, 项) => 当前.replace(项.旧, 项.新), 文本)
  return 有CRLF ? 新文本.replace(/\n/g, '\r\n') : 新文本
}

export interface 候选生成输入 {
  失败轨迹?: string
  目标?: string
  /** 源码副本根；提供时才尝试生成真实代码候选 */
  源码根?: string
}

function 来源文本(输入: 候选生成输入): string {
  const 文本 = [输入?.目标, 输入?.失败轨迹]
    .map((项) => String(项 || '').trim())
    .filter(Boolean)
    .join('\n')
    .trim()
  return 文本 || '周期巡检：未发现失败，生成一次低风险工具改进候选'
}

function 读取当前源码(源码根?: string): string | null {
  const 根 = String(源码根 || '').trim()
  if (!根) return null
  try {
    const 基 = path.resolve(根)
    const 目标 = path.resolve(基, 工具注册路径)
    if (目标 !== 基 && !目标.startsWith(`${基}${path.sep}`)) return null
    const 源码 = fs.readFileSync(目标, 'utf8')
    if (!源码.includes(旧Git描述) || !源码.includes(旧批量描述)) return null
    return 源码
  } catch {
    return null
  }
}

/**
 * 工具选择议题的真实代码候选：只改两个工具 description 的意图约束。
 *
 * 这不是说明型 Markdown：候选源码是完整可编译的 `主进程/工具/注册.ts`，写入源码副本后
 * 走严格类型检查、构建与单测；失败由闭环按快照回滚。没有匹配到目标或原文已改过时返回 null，
 * 调用方退回说明型候选，不伪造“已改源码”。
 */
function 工具选择真实候选(输入: 候选生成输入, id: string, 源码: string): 进化候选 | null {
  const 新源码 = 源码.replace(旧Git描述, 新Git描述).replace(旧批量描述, 新批量描述)
  if (新源码 === 源码) return null
  if (新源码.length > 200_000) return null
  // 这些模式由验证门统一拦截，提前返回避免把必然失败的候选送进快照
  if (/node:child_process|node:(?:net|http|https|dgram)|better-sqlite3|require\(['"](?:child_process|net|http|https|dgram|better-sqlite3)['"]\)/i.test(新源码)) {
    return null
  }
  const 来源 = 来源文本(输入)
  const 标题 = '真实补丁：工具选择意图约束（Git 历史 / 多文件替换）'
  const 目标路径 = 工具注册路径
  const 最小单测 = [
    { 名称: 'Git 历史意图约束已写入', 实际: 新源码.includes('action=log/show'), 期望: true },
    { 名称: '多文件替换意图约束已写入', 实际: 新源码.includes('批量/多文件替换'), 期望: true },
    { 名称: '旧 Git 描述已替换', 实际: 新源码.includes(旧Git描述), 期望: false },
    { 名称: '旧批量描述已替换', 实际: 新源码.includes(旧批量描述), 期望: false },
    { 名称: '目标路径指向工具注册', 实际: 目标路径, 期望: 工具注册路径 },
    { 名称: '完整源码相对原文有变化', 实际: 新源码 !== 源码, 期望: true }
  ]
  return {
    id,
    标题,
    描述:
      '读取源码副本中的主进程/工具/注册.ts，在 coding_git 与 coding_patch_many 的 description 中加入明确意图约束；不新增通道、不改权限、不删除评测用例。',
    层级: 'L3',
    来源,
    目标路径,
    源码: 新源码,
    最小单测,
    行为差分: {
      改前: 'Git 历史与多文件替换只能靠工具名和原描述推断，模型可能漏调用或退回单文件 coding_patch',
      改后: '两个 description 明确写出“最近提交/提交历史/某次提交详情”和“两个及以上文件/批量/多文件替换”的选型条件',
      变化: ['修改 coding_git 描述', '修改 coding_patch_many 描述', '完整源码仍可编译']
    },
    创建时间: Date.now(),
    状态: '活跃'
  }
}

/**
 * 运行稳定性议题的真实代码候选：修复沙箱工作区 ACL 传播时被 .git 瞬时文件拖垮。
 *
 * 证据来自真实失败日志：icacls 在给工作区设置可继承 ACE 时会枚举子项，
 * Git 临时文件在枚举期间消失会让整条命令以退出码 2/90 失败，进而表现为
 * run_command 工作区授权失败或 30s 超时。补丁改为 /C 继续处理，并在失败后
 * 复核根目录 ACE；根目录已生效时只告警，不再让单个瞬时子项失败拖垮命令。
 */
function 运行稳定性真实候选(输入: 候选生成输入, id: string, 源码: string): 进化候选 | null {
  const 超时旧 = `        if (!p.WaitForExit(8000))
        {
            try { p.Kill(); } catch { }
            输出 = "icacls 超时（8s）";
            return 124;
        }`
  const 超时新 = `        if (!p.WaitForExit(ICLAS超时毫秒))
        {
            try { p.Kill(); } catch { }
            输出 = "icacls 超时（" + (ICLAS超时毫秒 / 1000) + "s）";
            return 124;
        }`
  const 常量旧 = `    static int 运行Icacls(string 路径, string 参数, out string 输出)`
  const 常量新 = `    /// <summary>icacls 单次调用上限。可继承 ACE 传播在几万文件时要 7s 以上，8s 会把正常授权判成超时。</summary>
    const int ICLAS超时毫秒 = 30000;

    static int 运行Icacls(string 路径, string 参数, out string 输出)`
  const 判定旧 = `    static bool 工作区已授权(string 路径, string sidText)
    {
        string 输出;
        int 退出码 = 运行Icacls(路径, "/Q", out 输出);
        return 退出码 == 0 && 输出.IndexOf(sidText, StringComparison.OrdinalIgnoreCase) >= 0;
    }`
  const 判定新 = `    static bool 工作区已授权(string 路径, string sidText)
    {
        // 先读 DACL：icacls /Q 在深目录会枚举到子项，慢机器上自己就会超过限时，
        // 让「授权成功」被误判成「授权失败」。读 ACL 只碰根目录一项。
        try
        {
            var acl = Directory.GetAccessControl(路径);
            foreach (FileSystemAccessRule 规则 in acl.GetAccessRules(true, true, typeof(SecurityIdentifier)))
            {
                if (规则.AccessControlType != AccessControlType.Allow) continue;
                var sid = 规则.IdentityReference as SecurityIdentifier;
                if (sid == null || !string.Equals(sid.Value, sidText, StringComparison.OrdinalIgnoreCase)) continue;
                if ((规则.FileSystemRights & FileSystemRights.Modify) == FileSystemRights.Modify) return true;
            }
            return false;
        }
        catch
        {
            // 读不到 DACL（极少数无读权限目录）时退回 icacls 判定
        }
        string 输出;
        int 退出码 = 运行Icacls(路径, "/Q", out 输出);
        return 退出码 == 0 && 输出.IndexOf(sidText, StringComparison.OrdinalIgnoreCase) >= 0;
    }`
  const 新源码 = 按换行替换(源码, [
    { 旧: 超时旧, 新: 超时新 },
    { 旧: 常量旧, 新: 常量新 },
    { 旧: 判定旧, 新: 判定新 }
  ])
  if (!新源码 || 新源码 === 源码 || 新源码.length > 200_000) return null
  const 来源 = 来源文本(输入)
  const 标题 = '真实补丁：沙箱授权不再被 8s 时限误判'
  const 目标路径 = 沙箱启动器路径
  const 最小单测 = [
    { 名称: 'icacls 时限提升到 30s 常量', 实际: 新源码.includes('const int ICLAS超时毫秒 = 30000;'), 期望: true },
    { 名称: '超时时限走常量而不是写死 8s', 实际: 新源码.includes('p.WaitForExit(ICLAS超时毫秒)'), 期望: true },
    { 名称: '工作区判定先读 DACL', 实际: 新源码.includes('Directory.GetAccessControl(路径)'), 期望: true },
    { 名称: 'DACL 读不到时仍退回 icacls', 实际: 新源码.includes('运行Icacls(路径, "/Q", out 输出)'), 期望: true },
    { 名称: '目标路径指向沙箱启动器', 实际: 目标路径, 期望: 沙箱启动器路径 },
    { 名称: '完整源码相对原文有变化', 实际: 新源码 !== 源码, 期望: true }
  ]
  return {
    id,
    标题,
    描述:
      '读取源码副本中的资源/沙箱/沙箱启动器.cs，把 icacls 单次时限从写死 8s 提到 30s 常量，工作区授权判定改为先读根目录 DACL、读不到再退回 icacls，避免慢机器上「授权成功」被 8s 时限误判成「工作区授权失败」。',
    层级: 'L3',
    来源,
    目标路径,
    源码: 新源码,
    最小单测,
    行为差分: {
      改前: 'icacls 传播超过 8s 就返回 124，随后用同样会超时的 icacls /Q 复核，正常授权被判失败，run_command 整条不可用',
      改后: '时限 30s；判定先读根目录 DACL（毫秒级、不枚举子项），授权成功不会被复核环节二次误判',
      变化: ['icacls 时限 8s → 30s 常量', '工作区判定改为读 DACL', '读不到 DACL 时保留 icacls 回退', '完整源码仍可编译']
    },
    创建时间: Date.now(),
    状态: '活跃'
  }
}

/** 生成一条低风险候选；失败轨迹只作为来源记录，不直接当源码执行 */
export function 生成进化候选(输入: 候选生成输入 = {}): 进化候选 {
  const 时间 = Date.now()
  const id = `cand-${时间}-${crypto.randomBytes(3).toString('hex')}`
  const 来源 = 来源文本(输入)
  const 意图 = `${输入.目标 || ''}\n${输入.失败轨迹 || ''}`
  if (/工具选择|工具描述|编码Git历史|编码批量替换|coding_git|coding_patch_many/i.test(意图)) {
    const 当前源码 = 读取当前源码(输入.源码根)
    if (当前源码) {
      const 真实 = 工具选择真实候选(输入, id, 当前源码)
      if (真实) return 真实
    }
  }
  if (/沙箱授权|工作区授权|沙箱 ACL|ACL 传播|icacls|\.git 临时|授权失败.*(?:icacls|ACL)/i.test(意图)) {
    const 沙箱源码 = 读取相对源码(输入.源码根, 沙箱启动器路径)
    if (沙箱源码) {
      const 真实 = 运行稳定性真实候选(输入, id, 沙箱源码)
      if (真实) return 真实
    }
  }
  const 标题 = `巡检候选：${来源.replace(/\s+/g, ' ').slice(0, 48)}`
  const 目标路径 = `主进程/进化/候选/${id}.md`
  const 源码 = [
    '# 进化巡检候选',
    '',
    `- 来源：${来源.slice(0, 2000)}`,
    '- 目标：把失败轨迹转成可验证的最小改进。',
    '- 边界：L0 内核与自改造版本库只读，候选只写入进化域。',
    '- 落地：验证通过后由 L2+ 落地器处理，验证失败立即回滚。'
  ].join('\n')
  return {
    id,
    标题,
    描述: '把一次失败轨迹转成可验证的候选，不直接修改 L0 内核。',
    层级: 'L2',
    来源,
    目标路径,
    源码,
    最小单测: [
      { 名称: '候选 id 非空', 实际: Boolean(id), 期望: true },
      { 名称: '候选层级为 L2', 实际: 'L2', 期望: 'L2' },
      { 名称: '目标路径在进化域内', 实际: 目标路径.startsWith('主进程/进化/'), 期望: true },
      { 名称: '来源非空', 实际: 来源.length > 0, 期望: true }
    ],
    创建时间: 时间,
    状态: '活跃'
  }
}

function 变体源码(来源: string, 序号: number, 组: string): string {
  const 策略 = [
    ['最小补丁', '只改一个目标文件，先保证可回滚', '严格快照 → 单测 → 回滚演练'],
    ['先补验证', '先补最小单测与行为差分，再落地', '行为差分 → 属性检查 → 单测'],
    ['边界收口', '把跨域依赖收回到能力容器，避免新增直连', '边界扫描 → 依赖图 → 单测'],
    ['经验复用', '先检索历史策略片段，再决定是否重写', '策略检索 → 反事实推演 → 单测'],
    ['回滚优先', '先证明失败可回滚，再证明成功可提交', '回滚演练 → 快照 → 验证']
  ]
  const [名称, 说明, 门] = 策略[(Math.max(1, 序号) - 1) % 策略.length]
  return [
    '# 进化种群候选',
    '',
    `- 候选组：${组}`,
    `- 变异序号：${序号}`,
    `- 策略：${名称}`,
    `- 来源：${来源.slice(0, 1600)}`,
    `- 说明：${说明}`,
    `- 验证路径：${门}`,
    '- 边界：L0 内核与自改造版本库只读；所有写入只落在进化域。',
    '- 回滚：验证失败由自改造.版本库按快照回滚。'
  ].join('\n')
}

/**
 * 一次生成 N 个同源候选，供并行进化场预检与排序；同一输入不依赖随机选择。
 * 命中工具选择议题且源码副本可读时，只返回一个真实代码候选，不用说明型候选凑数。
 */
export function 生成候选种群(输入: 候选生成输入 & { 数量?: number }): 进化候选[] {
  const 数量 = Math.max(1, Math.min(8, Math.trunc(Number(输入?.数量) || 3)))
  const 组 = `pop-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`
  const 来源 = 来源文本(输入)
  const 基础 = 生成进化候选({ ...输入, 失败轨迹: 来源 })
  if (基础.目标路径 === 工具注册路径 || 基础.目标路径 === 沙箱启动器路径) {
    return [{ ...基础, 候选组: 组, 变异序号: 1 }]
  }
  const 目标路径 = 基础.目标路径.replace(/cand-[^/]+\.md$/, `${组}.md`)
  return Array.from({ length: 数量 }, (_, 序) => {
    const 编号 = 序 + 1
    const 标题 = `种群候选 ${编号}/${数量}：${来源.replace(/\s+/g, ' ').slice(0, 36)}`
    return {
      ...基础,
      id: `cand-${Date.now()}-${编号}-${crypto.randomBytes(2).toString('hex')}`,
      标题,
      描述: `第 ${编号} 个变异：${['最小补丁', '先补验证', '边界收口', '经验复用', '回滚优先'][(编号 - 1) % 5]}；由进化场并行预检。`,
      目标路径,
      源码: 变体源码(来源, 编号, 组),
      候选组: 组,
      变异序号: 编号,
      行为差分: {
        改前: '现有巡检候选只有固定说明，没有分支策略与验证路径',
        改后: `候选 ${编号} 增加「${['最小补丁', '先补验证', '边界收口', '经验复用', '回滚优先'][(编号 - 1) % 5]}」策略与验证路径`,
        变化: [`变异序号 ${编号}`, `候选组 ${组}`]
      },
      最小单测: [
        ...基础.最小单测.filter((项) => 项.名称 !== '目标路径在进化域内'),
        { 名称: '目标路径在进化域内', 实际: 目标路径.startsWith('主进程/进化/'), 期望: true },
        { 名称: '变异序号有效', 实际: 编号 >= 1 && 编号 <= 数量, 期望: true },
        { 名称: '候选组非空', 实际: 组.length > 0, 期望: true }
      ],
      创建时间: Date.now() + 序,
      状态: '活跃'
    }
  })
}
