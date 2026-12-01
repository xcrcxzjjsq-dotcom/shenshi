/** 本机提示词增强：不联网、不调用模型，先把用户原意整理清楚，再给出可选的结构化版本。 */

export interface 提示词增强结果 {
  ok: boolean
  原文: string
  优化文: string
  结构化文: string
  缺失信息: string[]
  变更说明: string[]
  敏感提示: string[]
  耗时毫秒: number
  message: string
}

const 最大输入 = 6000
const 最大输出 = 8000
const 口头语 = /(?:嗯+|呃+|那个|就是(?:说)?|怎么说呢|反正|然后呢|帮我搞一下|麻烦你(?:帮我)?|你看能不能|可不可以帮我)/g
const 多余空白 = /[ \t]+/g
const 空行 = /\n{3,}/g
const 句末 = /[。！？!?；;]$/
const 列表行 = /^\s*(?:\d+[.、)]|[-*]|[一二三四五六七八九十]+[、.])\s*/m

function 清空控制(值: string): string {
  return 值.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
}

function 规范标点(值: string): string {
  return 值
    .replace(/\s*([，。！？；：、])\s*/g, '$1')
    .replace(/[，,]{2,}/g, '，')
    .replace(/[。！？!?]{2,}/g, (匹配) => 匹配.includes('？') || 匹配.includes('?') ? '？' : '。')
}

function 初步清理(原文: string): string {
  let 文本 = 清空控制(原文).replace(/\r\n/g, '\n').trim()
  if (!文本) return ''
  文本 = 文本.replace(口头语, '')
  文本 = 文本.replace(多余空白, ' ').replace(空行, '\n\n')
  文本 = 文本
    .split('\n')
    .map((行) => 行.trim())
    .filter((行, 序, 全部) => 行 || (序 > 0 && 全部[序 - 1]))
    .join('\n')
    .trim()
  文本 = 规范标点(文本)
  if (文本 && !句末.test(文本) && !文本.endsWith('```')) 文本 += '。'
  return 文本
}

function 检测缺失(原文: string): string[] {
  const 结果: string[] = []
  if (!/(文档|表格|清单|代码|方案|报告|ppt|幻灯片|邮件|文案|脚本|图片|视频)/i.test(原文)) {
    结果.push('期望的交付形式（文档 / 表格 / 清单 / 代码 / 方案等）')
  }
  if (!/(今天|明天|本周|下周|截止|之前|月底|日期|时间|分钟|小时|天)/.test(原文)) {
    结果.push('时间要求或截止节点')
  }
  if (!/(面向|受众|读者|客户|团队|同事|领导|用户|给(?!出))/.test(原文)) {
    结果.push('使用对象或受众')
  }
  if (!/(\d+|一|二|三|四|五|六|七|八|九|十)/.test(原文)) {
    结果.push('数量、篇幅或范围')
  }
  return 结果.slice(0, 3)
}

function 收集敏感提示(原文: string): string[] {
  const 提示: string[] = []
  if (/(?:sk|api[_-]?key|token|secret|bearer)[\s:：=]*[A-Za-z0-9_\-]{12,}/i.test(原文)) {
    提示.push('疑似 API Key / Token，请确认已移除或脱敏')
  }
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(原文)) {
    提示.push('疑似邮箱地址，应用前请确认是否需要保留')
  }
  if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(原文)) {
    提示.push('疑似手机号，应用前请确认是否需要保留')
  }
  if (/(?<!\d)\d{17}[\dXx](?!\d)/.test(原文)) {
    提示.push('疑似身份证号，建议脱敏后再使用')
  }
  return 提示.slice(0, 3)
}

function 结构版本(原文: string): string {
  const 已结构化 = /^\s*(?:任务目标|目标|背景|要求|交付|约束)[:：]/m.test(原文)
  if (已结构化) return 原文
  const 段落 = 原文.split(/\n+/).map((项) => 项.trim()).filter(Boolean)
  const 首段 = 段落[0] || 原文
  const 其余 = 段落.slice(1)
  const 行 = [
    '请完成下面这项任务。',
    '',
    `任务目标：${首段}`,
    其余.length ? `补充信息：\n${其余.map((项) => `- ${项}`).join('\n')}` : '',
    '',
    '执行要求：',
    '1. 先确认关键约束，再给可验证的结果；不要编造未提供的事实。',
    '2. 先给结论或交付物，再列必要依据和后续步骤。',
    '3. 若缺少关键信息，只问一个最影响结果的问题，并给出默认方案。'
  ]
  return 行.filter((项) => 项 !== '').join('\n').trim().slice(0, 最大输出)
}

/** 输入长度、空值、控制字符和输出长度全部在本机校验，不向任何外部端点发送原文。 */
export function 增强提示词(原文输入: unknown): 提示词增强结果 {
  const 开始 = Date.now()
  const 原文 = 清空控制(String(原文输入 ?? ''))
  if (!原文.trim()) {
    return { ok: false, 原文: '', 优化文: '', 结构化文: '', 缺失信息: [], 变更说明: [], 敏感提示: [], 耗时毫秒: Date.now() - 开始, message: '请输入要优化的提示词' }
  }
  if (原文.length > 最大输入) {
    return { ok: false, 原文: 原文.slice(0, 最大输入), 优化文: '', 结构化文: '', 缺失信息: [], 变更说明: [], 敏感提示: [], 耗时毫秒: Date.now() - 开始, message: `提示词超过 ${最大输入} 字，请精简后再试` }
  }
  const 清理后 = 初步清理(原文)
  if (清理后.length < 2) {
    return { ok: false, 原文, 优化文: '', 结构化文: '', 缺失信息: [], 变更说明: [], 敏感提示: [], 耗时毫秒: Date.now() - 开始, message: '有效内容太短，请补充具体要做什么' }
  }
  const 优化文 = 清理后.slice(0, 最大输出)
  const 结构化文 = 结构版本(优化文)
  const 缺失信息 = 检测缺失(优化文)
  const 敏感提示 = 收集敏感提示(优化文)
  const 变更说明: string[] = []
  if (原文 !== 优化文) 变更说明.push('清理了口头语、重复空白与多余标点')
  if (列表行.test(优化文)) 变更说明.push('保留了你原有的分点结构')
  if (结构化文 !== 优化文) 变更说明.push('补充了目标、约束、执行与缺失信息提示')
  if (缺失信息.length) 变更说明.push(`标出 ${缺失信息.length} 项可能需要补充的信息`)
  if (!变更说明.length) 变更说明.push('原文已经清晰，仅做了格式归一')
  return {
    ok: true,
    原文,
    优化文,
    结构化文,
    缺失信息,
    变更说明,
    敏感提示,
    耗时毫秒: Date.now() - 开始,
    message: 敏感提示.length ? '已在本机完成优化；检测到敏感信息，请确认后再应用' : '已在本机完成优化'
  }
}
