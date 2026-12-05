import type { 应用设置 } from '../../共享/类型'
import { 读取模型 } from '../模型中枢/仓库'

/**
 * 小模型先答路由：只把「短、无附件、无工具意图、上下文很短」的问题交给轻量模型。
 * 轻量模型必须是模型中枢里启用中的云端模型；失败由代理循环切回主模型。
 */

export type 路由级别 = '轻量' | '标准'

export interface 路由判定 {
  适合: boolean
  原因: string
}

export interface 轻量路由结果 extends 路由判定 {
  模型名?: string
  模型id?: string
}

interface 判定缓存项 {
  at: number
  判定: 路由判定
}

const 判定缓存 = new Map<string, 判定缓存项>()
const 判定缓存上限 = 120
const 判定有效毫秒 = 5 * 60 * 1000

const 工具意图 =
  /搜索|搜一下|查找|查询|查一下|帮我查|联网|网页|链接|网址|打开|读取|读一下|文件|目录|文件夹|代码|仓库|程序|运行|执行|命令|安装|部署|下载|上传|写入|写个|写一个|写一份|修改|改成|创建|新建|删除|移动|复制|重命名|表格|excel|word|ppt|pdf|文档|图片|截图|浏览器|定时|提醒|任务|邮件|发送|通知|日志|报错|调试|修复|提交|git|终端|shell|api|数据库|附件|这份|分析|总结这段|长文/i
const 时效意图 = /今天|现在|最新|实时|新闻|天气|股价|汇率|几点|日期|星期几/i

/** 纯判定；不读模型库，便于单测与界面解释 */
export function 判断轻量请求(文本: string, 附件数: number, 历史条数: number, 设置: 应用设置): 路由判定 {
  if (!设置.小模型先答) return { 适合: false, 原因: '未启用小模型先答' }
  if (!String(设置.轻量模型id || '').trim()) return { 适合: false, 原因: '没有选择轻量模型' }
  const 原文 = String(文本 || '').trim()
  if (!原文) return { 适合: false, 原因: '消息为空' }
  if (附件数 > 0) return { 适合: false, 原因: '带附件' }
  if ([...原文].length > 80) return { 适合: false, 原因: '文本超过 80 字' }
  if (原文.split(/\r?\n/).length > 2) return { 适合: false, 原因: '多行输入' }
  if (原文.includes('@') || /```/.test(原文)) return { 适合: false, 原因: '带技能引用或代码块' }
  if (/https?:\/\//i.test(原文) || /(?:^|\s)(?:C:|D:|E:|F):\\|\\\\|\.txt|\.md|\.docx?|\.xlsx?|\.pdf|\.json/i.test(原文)) {
    return { 适合: false, 原因: '带网址或本地路径' }
  }
  if (工具意图.test(原文)) return { 适合: false, 原因: '包含工具意图' }
  if (时效意图.test(原文)) return { 适合: false, 原因: '需要实时信息' }
  if (历史条数 > 6) return { 适合: false, 原因: '会话已有较长上下文' }
  return { 适合: true, 原因: '短问句、无工具意图' }
}

function 可用轻量模型(设置: 应用设置): { ok: true; id: string; 名称: string } | { ok: false; 错误: string } {
  const id = String(设置.轻量模型id || '').trim()
  if (!id) return { ok: false, 错误: '没有选择轻量模型' }
  const 模型 = 读取模型(id)
  if (!模型) return { ok: false, 错误: '轻量模型已不存在' }
  if (!模型.启用) return { ok: false, 错误: `轻量模型「${模型.名称}」已停用` }
  if (模型.来源 !== '云端') return { ok: false, 错误: `轻量模型「${模型.名称}」不是云端模型` }
  return { ok: true, id: 模型.id, 名称: 模型.名称 }
}

/** 判定并产出这次运行的轻量模型；模型不可用时只返回原因，不阻断标准路由 */
export function 选择轻量路由(输入: {
  文本: string
  附件数: number
  历史条数: number
  设置: 应用设置
}): 轻量路由结果 {
  const 设置 = 输入.设置
  const 键 = `${输入.文本.trim().slice(0, 80)}|${输入.附件数}|${输入.历史条数}|${设置.轻量模型id || ''}|${设置.小模型先答 ? 1 : 0}`
  if (设置.推理缓存) {
    const 缓存 = 判定缓存.get(键)
    if (缓存 && Date.now() - 缓存.at <= 判定有效毫秒) {
      if (!缓存.判定.适合) return { ...缓存.判定 }
    }
  }
  const 判定 = 判断轻量请求(输入.文本, 输入.附件数, 输入.历史条数, 设置)
  if (设置.推理缓存) {
    if (判定缓存.size >= 判定缓存上限) {
      const 最旧 = 判定缓存.keys().next().value
      if (最旧) 判定缓存.delete(最旧)
    }
    判定缓存.set(键, { at: Date.now(), 判定 })
  }
  if (!判定.适合) return 判定 as 轻量路由结果

  const 结果 = 可用轻量模型(设置)
  if (!结果.ok) return { 适合: false, 原因: 结果.错误 }
  return { 适合: true, 原因: 判定.原因, 模型id: 结果.id, 模型名: 结果.名称 }
}
