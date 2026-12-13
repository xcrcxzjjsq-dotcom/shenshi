/** 共享类型 · 默认值（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 上下文收据 } from '../认知'
import type { 消息 } from './对话与任务视图'
import type { 认知设置, 进化设置 } from './进化与发布'
import type { 自有网关设置 } from './设置与网关'

/** 默认自有网关同构设置；文件夹由设置仓库按本机用户目录补齐 */
export const 默认自有网关设置: 自有网关设置 = {
  常规: {
    自动启动: false,
    全局热键: true,
    显示通知: true,
    通知声音: '默认',
    通知分类: {
      健康: true,
      紧急: true,
      提醒: true,
      邮件: true,
      日历: true,
      构建: true,
      股票: true,
      信息: true,
      聊天回复: true
    },
    桌面伙伴: false,
    桌面伙伴缩放: 100,
    桌面伙伴形象: '脑波团子',
    使用网关聊天: true,
    网关自动路由: true,
    聊天显示工具调用: true,
    聊天显示思考: true,
    聊天聚合过程: true,
    聊天显示跟进推荐: true,
    聊天每轮跟进推荐: true,
    多条消息跟进: '队列',
    AI划词工具栏: true,
    AI划词动作: ['解释', '翻译', '总结', '改写', '追问', '复制'],
    AI划词处理: '填输入框',
    AI划词字数上限: 4000,
    启用诊断: true
  },
  网关: {
    模式: '本地',
    自动启动本地网关: true,
    名称: '神识自有网关',
    地址: 'http://127.0.0.1:18790',
    令牌: '',
    节点模式: true,
    节点能力: {
      画布: true,
      屏幕: true,
      摄像头: false,
      位置: false,
      浏览器: false,
      系统命令: true,
      语音转文字: true,
      文字转语音: true,
      共享Ollama: false,
      MCP服务器: false
    },
    捕获同意超时秒: 120
  },
  权限: {
    MCP服务器: false
  },
  沙盒: {
    操作系统沙箱: true,
    文件夹: [],
    剪贴板: '禁止',
    命令超时毫秒: 30000,
    最大输出字节: 4194304,
    最大传输字节: 52428800
  },
  语音: {
    模型大小: 'base',
    语言: 'zh',
    静音超时秒: 1.5,
    朗读响应: false,
    音频反馈: true,
    使用网关语音: false,
    提供商: 'windows',
    朗读音色: 'Microsoft Huihui Desktop',
    朗读语速: 0,
    朗读音量: 100,
    Kokoro语音: 'af_maple',
    MiniMax模型: 'speech-2.8-hd',
    MiniMax区域: 'global_en',
    Piper语音: 'zh_CN-huayan-medium'
  }
}

export const 默认进化设置: 进化设置 = {
  启用: true,
  自动快照: true,
  验证严格度: '严格',
  沙箱网络: false,
  候选预算: 3,
  回写源码根: false,
  发布自治: '建议',
  发布观察秒: 600,
  发布每日预算: 3,
  发布自动回滚: true,
  发布根: '',
  发布源码根: ''
}

export const 默认认知设置: 认知设置 = {
  记忆启用: true,
  自动摘要: true,
  自动验证: true,
  上下文收据: true,
  最大记忆条数: 80
}
