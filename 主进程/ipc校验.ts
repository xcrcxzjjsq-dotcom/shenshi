/**
 * 高风险 IPC 通道的统一参数校验（纯函数，便于单测）。
 *
 * 不是全部 393 个通道的完整 schema，而是优先覆盖会写盘、执行、改设置、
 * 打开文件或删除数据的入口；其余通道仍由各自 handler 兜底。
 */

export type 通道校验器 = (参数: unknown[]) => void

function 对象(值: unknown, 名: string): Record<string, unknown> {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) throw new Error(`参数不合法：${名} 必须是对象`)
  return 值 as Record<string, unknown>
}

function 文本(值: unknown, 名: string, 最大: number, 允许空 = true): string {
  if (typeof 值 !== 'string') throw new Error(`参数不合法：${名} 必须是字符串`)
  if (值.length > 最大) throw new Error(`参数不合法：${名} 超过 ${最大} 字符`)
  if (值.includes('\u0000')) throw new Error(`参数不合法：${名} 包含非法字符`)
  if (!允许空 && !值.trim()) throw new Error(`参数不合法：${名} 不能为空`)
  return 值
}

function 可选文本(值: unknown, 名: string, 最大: number): void {
  if (值 === undefined || 值 === null) return
  文本(值, 名, 最大)
}

function 枚举(值: unknown, 名: string, 允许: readonly string[]): string {
  const 结果 = 文本(值, 名, 200)
  if (!允许.includes(结果)) throw new Error(`参数不合法：${名} 不在允许范围`)
  return 结果
}

function 数字(值: unknown, 名: string): number {
  if (typeof 值 !== 'number' || !Number.isFinite(值)) throw new Error(`参数不合法：${名} 必须是数字`)
  return 值
}

function 可选数字(值: unknown, 名: string): void {
  if (值 === undefined || 值 === null) return
  数字(值, 名)
}

const 密钥字段 = ['apiKey', 'searchApiKey', '图像ApiKey', '视频ApiKey'] as const
const 询问级别 = ['始终', '按需', '全部', 'ROOT'] as const

const 校验表: Record<string, 通道校验器> = {
  '设置:保存': ([部分]) => {
    const 补丁 = 对象(部分, '设置补丁')
    for (const 键 of 密钥字段) 可选文本(补丁[键], 键, 20000)
    if (补丁.操作询问级别 !== undefined) 枚举(补丁.操作询问级别, '操作询问级别', 询问级别)
    if (补丁.defaultPermission !== undefined) 枚举(补丁.defaultPermission, 'defaultPermission', ['只读', '标准', '高权限'])
    if (补丁.workingDir !== undefined) 文本(补丁.workingDir, 'workingDir', 1000)
    if (补丁.推理服务令牌 !== undefined) 文本(补丁.推理服务令牌, '推理服务令牌', 200)
    if (补丁.推理MCP配置 !== undefined) 文本(补丁.推理MCP配置, '推理MCP配置', 262144)
    if (补丁.外部市场配置 !== undefined) 文本(补丁.外部市场配置, '外部市场配置', 262144)
  },
  '设置:清除密钥': ([键]) => {
    枚举(键, '密钥字段', 密钥字段)
  },
  '模型中枢:设置可执行': ([路径]) => {
    文本(路径, '路径', 1000)
  },
  '办公:打开窗口': ([路径]) => {
    文本(路径, '路径', 1000, false)
  },
  '办公:系统打开': ([路径]) => {
    文本(路径, '路径', 1000, false)
  },
  '办公:提问': ([路径, 问题]) => {
    文本(路径, '路径', 1000, false)
    文本(问题, '问题', 20000, false)
  },
  '浏览器:打开下载文件': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '编码:保存': ([相对路径, 内容, 修订]) => {
    文本(相对路径, '相对路径', 2000, false)
    文本(内容, '内容', 50 * 1024 * 1024)
    可选数字(修订, '修订')
  },
  '编码:新建': ([相对路径, 内容]) => {
    文本(相对路径, '相对路径', 2000, false)
    文本(内容, '内容', 50 * 1024 * 1024)
  },
  '会话:重命名': ([id, 标题]) => {
    文本(id, 'id', 200, false)
    文本(标题, '标题', 200)
  },
  '任务:删除': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '记忆:新增': ([内容, 分类, 标签]) => {
    文本(内容, '内容', 100000, false)
    可选文本(分类, '分类', 100)
    可选文本(标签, '标签', 500)
  }
}

/** 未登记的高风险通道直接放行，保持现有行为；登记过的通道参数不合法时抛出中文错误 */
export function 校验通道参数(通道: string, 参数: unknown[]): void {
  const 校验 = 校验表[通道]
  if (校验) 校验(参数)
}
