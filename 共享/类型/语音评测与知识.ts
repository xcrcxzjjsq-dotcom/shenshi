/** 共享类型 · 语音评测与知识（从 共享/类型.ts 拆出，保持原声明顺序） */

/** 本机语音合成的真实状态 */
export interface 语音合成状态 {
  可用: boolean
  引擎: string
  音色: string[]
  默认音色: string
  说明: string
}

/** 一次朗读返回的临时 WAV；音频只在本次调用内有效 */
export interface 语音合成结果 {
  ok: boolean
  message: string
  音频?: string
  /** file:// 地址；渲染层优先用它播放，避免 file:// 页面拒绝 data:/blob: 媒体 */
  音频地址?: string
  mimeType?: string
  音色?: string
  字节?: number
  引擎?: string
}

/** 可自定义的系统级快捷键；Electron accelerator 语法 */
export interface 快捷键设置 {
  主窗口: string
  语音输入: string
  打开设置: string
  快速提问: string
}

export interface 快捷键注册项 {
  名称: keyof 快捷键设置
  键: string
  成功: boolean
  错误: string
}

export interface 工具评测结果 {
  id: string
  用例: string
  提示词: string
  期望: string
  实际: string
  正确: boolean
  耗时: number
  错误: string
  时间: number
  /** 同一次评测共享的批次 id；旧记录为空 */
  批次?: string
  /** 发起评测时的模型配置名 */
  模型?: string
  /** 手动 / 定时 */
  来源?: string
}

/** 一次完整或中断的工具选择评测批次，用于诊断页趋势与历史 */
export interface 工具评测批次 {
  批次: string
  模型: string
  来源: string
  开始时间: number
  结束时间: number
  耗时: number
  通过: number
  总数: number
  完成: boolean
}

/** 文件夹索引进度：只在主进程回调里用，界面按阶段显示 */
export interface 索引进度 {
  阶段: '扫描完成' | '解析中' | '生成向量' | '完成'
  已处理: number
  总数: number
  当前: string
}
