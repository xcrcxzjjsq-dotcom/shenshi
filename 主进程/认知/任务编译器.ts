/**
 * 任务合同与预演：执行前的「先想清楚再动手」。
 *
 * 这里只做确定性的规则推演，不调用模型。原因有两个：
 * 1. 预演本身不能成为新的 token 消耗黑洞；
 * 2. 任务在最早期还没有模型输出，仍要能给出可解释的风险与边界。
 *
 * 真正的行动结果仍以代理循环的工具步骤为准，预演只是第一层护栏。
 */
import type { 任务合同, 任务预演, 任务预演计划项, 任务风险等级, 任务验收标准 } from '../../共享/认知'
import type { 任务计划项 } from '../../共享/类型'

export interface 合同生成输入 {
  目标: string
  说明?: string
  来源?: string
  /** 是否带附件；带附件时验收标准需要包含回读附件 */
  有附件?: boolean
  /** 当前工作目录；用于假设与影响范围，不写入敏感路径以外的内容 */
  工作目录?: string
}

export interface 预演输入 {
  合同: 任务合同
  计划?: 任务计划项[]
  步骤?: Array<{ title?: string; tool?: string; input?: string }>
}

const 高风险词 = /删除|清空|格式化|覆盖|注册表|系统目录|安装|卸载|密码|密钥|令牌|token|api.?key|rm\s+-rf|format\s+[a-z]:|drop\s+table|truncate\s+table/i
const 中风险词 = /写入|修改|修复|补丁|重构|迁移|构建|编译|回归|执行|运行|命令|下载|上传|联网|浏览|数据库|git|部署|发布|重启/i
const 写工具 = /^(write_file|append_file|create_directory|coding_write|coding_patch|coding_patch_many|coding_move|delete_file|coding_delete)$/i
const 执行工具名 = /^(run_command|coding_exec|shell|terminal|process)$/i
const 网络工具 = /^(web_search|web_fetch|search_web|browser|fetch_url|download)$/i

function 截断(值: string, 长度: number): string {
  return String(值 || '').replace(/\s+/g, ' ').trim().slice(0, 长度)
}

function 风险等级(文本: string, 基础: 任务风险等级 = '低'): 任务风险等级 {
  if (高风险词.test(文本)) return '高'
  if (中风险词.test(文本)) return '中'
  return 基础
}

function 需要文件验收(文本: string): boolean {
  // 邮件、日程、消息是外部动作，不是本地文件产物；除非同一目标明确还要生成文档/附件
  const 外部动作 = /邮件|发信|日程|日历|事件|会议|提醒|消息/.test(文本)
  const 明确文件 = /文件|文档|表格|清单|PDF|Word|Excel|PPT|附件|导出|保存到|生成[^，。；]{0,8}报告|写[^，。；]{0,8}报告|报告(?:文件|文档)/.test(文本)
  if (外部动作 && !明确文件) return false
  const 读取任务 = /读取|查看|打开|解析|提取|总结|汇总|分析|比较|核对|审阅|读一下|看看/.test(文本)
  const 写动作 = /写|创建|生成|保存|导出|新建|修改|修复|补|替换|更新|重命名|移动|删除|整理|转换|制作|输出|产出/.test(文本)
  if (!读取任务) return /写|创建|生成|保存|导出|文件|文档|表格|代码|补丁|修复|补|修改/.test(文本)
  const 产物名词 = /文件|文档|表格|报告|清单|PDF|Word|Excel|PPT|图片|视频|代码|脚本|补丁|附件|产物|配置|设置|源码/.test(文本)
  return 写动作 && 产物名词
}

function 推断验收标准(目标: string, 有附件?: boolean): 任务验收标准[] {
  const 文本 = String(目标 || '')
  const 标准: 任务验收标准[] = []
  if (/修复|bug|报错|异常|测试|test|build|构建|编译|typecheck|类型检查|回归/i.test(文本)) {
    标准.push({ 类型: '测试', 内容: '相关测试、类型检查或构建通过，且没有新增失败', 必达: true })
  }
  if (需要文件验收(文本)) {
    标准.push({ 类型: '文件', 内容: '目标文件存在、内容可读，并给出变更位置或产物路径', 必达: true })
  }
  if (/网页|页面|浏览器|网站|前端|UI|界面/i.test(文本)) {
    标准.push({ 类型: '页面', 内容: '目标页面可打开，核心交互可用，无阻断性错误', 必达: true })
  }
  if (有附件) {
    标准.push({ 类型: '文本', 内容: '已读取并核对附件内容，结论能对应到附件中的具体信息', 必达: true })
  }
  if (标准.length === 0) {
    标准.push({ 类型: '文本', 内容: '回答覆盖目标中的全部要求，并给出可核验的依据或结果', 必达: true })
  }
  return 标准.slice(0, 4)
}

function 推断预算(目标: string, 风险: 任务风险等级): { token: number; 分钟: number; 步数: number } {
  const 长度 = String(目标 || '').length
  const 基础 = 风险 === '高' ? 72_000 : 风险 === '中' ? 48_000 : 28_000
  return {
    token: Math.min(160_000, Math.max(12_000, 基础 + Math.min(48_000, 长度 * 12))),
    分钟: 风险 === '高' ? 30 : 风险 === '中' ? 20 : 12,
    步数: 风险 === '高' ? 18 : 风险 === '中' ? 14 : 10
  }
}

export function 生成任务合同(输入: 合同生成输入): 任务合同 {
  const 目标 = 截断(输入.目标, 4000)
  const 说明 = 截断(输入.说明 || '', 1200)
  const 风险 = 风险等级(`${目标} ${说明}`)
  const 来源 = 截断(输入.来源 || '对话', 40)
  return {
    目标,
    验收标准: 推断验收标准(目标, 输入.有附件),
    约束: [
      '只围绕目标产生必要副作用，不扩展未要求的任务',
      '不删除用户未明确指定的文件；高风险动作先在预演中标注',
      '产物和结论必须可回溯到步骤或文件路径'
    ],
    假设: [
      输入.工作目录 ? `工作目录为 ${截断(输入.工作目录, 260)}` : '工作目录使用当前会话或全局设置',
      输入.有附件 ? '附件可读且与目标相关' : '没有额外附件时，以对话上下文和本机可访问资料为准'
    ],
    风险,
    可回滚: 风险 !== '高',
    预算: 推断预算(目标, 风险),
    自主: 风险 === '高' ? '确认执行' : 风险 === '中' ? '建议' : '自动执行',
    必需工具: [],
    禁止效果: ['把密钥、令牌、密码写入任务记录或技能参数', '删除未在目标中明确指定的数据'],
    来源,
    创建时间: Date.now()
  }
}

function 工具副作用(工具: string): '只读' | '写' | '网络' | '执行' {
  if (写工具.test(工具)) return '写'
  if (执行工具名.test(工具)) return '执行'
  if (网络工具.test(工具)) return '网络'
  return '只读'
}

function 从参数取影响(文本: string): string[] {
  const 影响: string[] = []
  try {
    const 值 = JSON.parse(文本 || '{}') as Record<string, unknown>
    for (const 键 of ['path', 'file', 'directory', 'dir', 'to', 'url', 'query', 'pattern']) {
      const 项 = 值[键]
      if (typeof 项 === 'string' && 项.trim()) 影响.push(`${键}: ${截断(项, 160)}`)
    }
  } catch {
    // 参数不是 JSON 时不猜内容，预演只保留工具名和标题
  }
  return 影响.slice(0, 6)
}

function 取预演计划(输入: 预演输入): 任务预演计划项[] {
  const 计划 = (输入.计划 || []).map((项) => ({
    步骤: 截断(项.步骤, 220),
    工具: '',
    风险: 风险等级(`${项.步骤} ${项.验收 || ''}`),
    可回滚: !高风险词.test(项.步骤),
    说明: 项.验收 ? `验收：${截断(项.验收, 180)}` : '按计划执行并记录结果'
  }))
  if (计划.length > 0) return 计划.slice(0, 12)
  const 步骤 = (输入.步骤 || []).map((项) => {
    const 工具 = String(项.tool || '')
    const 副作用 = 工具副作用(工具)
    return {
      步骤: 截断(项.title || 工具 || '执行步骤', 220),
      工具,
      风险: (副作用 === '执行' || 副作用 === '写' ? '中' : 风险等级(String(项.input || ''))) as 任务风险等级,
      可回滚: 副作用 !== '执行' && !高风险词.test(String(项.input || '')),
      说明: `副作用：${副作用}`
    }
  })
  if (步骤.length > 0) return 步骤.slice(0, 12)
  return [{ 步骤: '先读取目标与可用材料，再决定行动', 工具: '', 风险: '低', 可回滚: true, 说明: '尚未产生计划，预演按最小行动估算' }]
}

export function 预演任务(输入: 预演输入): 任务预演 {
  const 合同 = 输入.合同
  const 计划 = 取预演计划(输入)
  const 风险词 = `${合同.目标} ${合同.约束.join(' ')} ${计划.map((项) => `${项.步骤} ${项.工具} ${项.说明}`).join(' ')}`
  const 基础分 = 合同.风险 === '高' ? 68 : 合同.风险 === '中' ? 42 : 22
  const 高风险步骤 = 计划.filter((项) => 项.风险 === '高').length
  const 写步骤 = 计划.filter((项) => 工具副作用(项.工具) === '写').length
  const 执行步骤 = 计划.filter((项) => 工具副作用(项.工具) === '执行').length
  const 风险分 = Math.min(98, Math.round(基础分 + 高风险步骤 * 8 + 写步骤 * 3 + 执行步骤 * 5 + (高风险词.test(风险词) ? 8 : 0)))
  const 风险等级值: 任务风险等级 = 风险分 >= 70 ? '高' : 风险分 >= 40 ? '中' : '低'
  const 影响范围 = Array.from(
    new Set([
      ...(输入.步骤 || []).flatMap((项) => 从参数取影响(String(项.input || ''))),
      ...计划.filter((项) => 项.工具).map((项) => `工具：${项.工具}`),
      ...合同.假设
    ])
  ).slice(0, 10)
  const 预计步数 = Math.max(1, 计划.length)
  const 预计token = Math.min(合同.预算.token, Math.max(4_000, Math.round(合同.预算.token * (0.35 + Math.min(0.5, 预计步数 * 0.04)))))
  return {
    风险分,
    风险等级: 风险等级值,
    预计步数,
    预计token,
    预计分钟: Math.max(1, Math.round(合同.预算.分钟 * (0.4 + Math.min(0.5, 预计步数 * 0.05)))),
    影响范围,
    计划,
    建议:
      风险等级值 === '高'
        ? '先缩小影响范围或把操作拆成只读检查；高风险步骤需要人工确认后再执行'
        : 风险等级值 === '中'
          ? '按计划执行，写操作后立即核对产物；失败时先回滚再重试'
          : '风险较低，按最小步骤执行并保留结果即可',
    置信度: 输入.计划?.length ? 0.72 : 输入.步骤?.length ? 0.62 : 0.42,
    创建时间: Date.now()
  }
}
