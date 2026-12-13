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

function 文本数组(值: unknown, 名: string, 最大项: number, 单项最大: number): string[] {
  if (!Array.isArray(值)) throw new Error(`参数不合法：${名} 必须是数组`)
  if (值.length > 最大项) throw new Error(`参数不合法：${名} 最多 ${最大项} 项`)
  return 值.map((项) => 文本(项, `${名}项`, 单项最大, false))
}

function 可选数字(值: unknown, 名: string): void {
  if (值 === undefined || 值 === null) return
  数字(值, 名)
}

function 可选布尔(值: unknown, 名: string): void {
  if (值 === undefined || 值 === null) return
  if (typeof 值 !== 'boolean') throw new Error(`参数不合法：${名} 必须是布尔值`)
}

const 密钥字段 = ['apiKey', 'searchApiKey', '图像ApiKey', '视频ApiKey'] as const

const 校验表: Record<string, 通道校验器> = {
  '设置:保存': ([部分]) => {
    const 补丁 = 对象(部分, '设置补丁')
    for (const 键 of 密钥字段) 可选文本(补丁[键], 键, 20000)
    if (补丁.workingDir !== undefined) 文本(补丁.workingDir, 'workingDir', 1000)
    if (补丁.推理服务令牌 !== undefined) 文本(补丁.推理服务令牌, '推理服务令牌', 200)
    if (补丁.推理MCP配置 !== undefined) 文本(补丁.推理MCP配置, '推理MCP配置', 262144)
    if (补丁.外部市场配置 !== undefined) 文本(补丁.外部市场配置, '外部市场配置', 262144)
    if (补丁.进化 !== undefined) {
      const 进化 = 对象(补丁.进化, '进化设置')
      可选布尔(进化.启用, '进化.启用')
      可选布尔(进化.自动快照, '进化.自动快照')
      可选布尔(进化.沙箱网络, '进化.沙箱网络')
      if (进化.验证严格度 !== undefined) 枚举(进化.验证严格度, '进化.验证严格度', ['标准', '严格'])
    }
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
  '浏览器:关闭其他标签': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '浏览器:移动标签': ([id, 目标序]) => {
    文本(id, 'id', 200, false)
    const 序 = 数字(目标序, '目标序')
    if (!Number.isInteger(序) || 序 < 0 || 序 > 500) throw new Error('参数不合法：目标序超出范围')
  },
  '浏览器:设置标签': ([id, 选项]) => {
    文本(id, 'id', 200, false)
    const 补丁 = 对象(选项, '标签选项')
    可选布尔(补丁.固定, '固定')
    可选布尔(补丁.静音, '静音')
    可选文本(补丁.分组, '分组', 120)
    可选文本(补丁.分组名, '分组名', 120)
  },
  '浏览器:切换阅读模式': ([开启]) => {
    可选布尔(开启, '开启')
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
  '编码:批量移动': ([路径们, 目标目录]) => {
    文本数组(路径们, '路径们', 200, 2000)
    文本(目标目录, '目标目录', 2000, false)
  },
  '编码:批量复制': ([路径们, 目标目录]) => {
    文本数组(路径们, '路径们', 200, 2000)
    文本(目标目录, '目标目录', 2000, false)
  },
  '编码:批量删除': ([路径们]) => {
    文本数组(路径们, '路径们', 200, 2000)
  },
  '编码:启动Shell': () => {
    // 无参数；工作区目录由主进程从设置读取
  },
  '编码:执行Shell': ([id, 命令]) => {
    文本(id, 'id', 200, false)
    文本(命令, '命令', 20000, false)
  },
  '编码:关闭Shell': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '编码:语义跳转': ([相对路径, 行, 列]) => {
    文本(相对路径, '相对路径', 2000, false)
    const 行号 = 数字(行, '行')
    const 列号 = 数字(列, '列')
    if (!Number.isInteger(行号) || 行号 < 1 || 行号 > 1_000_000) throw new Error('参数不合法：行超出范围')
    if (!Number.isInteger(列号) || 列号 < 1 || 列号 > 1_000_000) throw new Error('参数不合法：列超出范围')
  },
  '编码:Git暂存': ([路径们]) => {
    文本数组(路径们, '路径们', 1000, 2000)
  },
  '编码:Git取消暂存': ([路径们]) => {
    文本数组(路径们, '路径们', 1000, 2000)
  },
  '编码:Git提交变更': ([消息]) => {
    文本(消息, '提交说明', 4000, false)
  },
  '编码:Git切换分支': ([分支]) => {
    文本(分支, '分支', 200, false)
  },
  '运行时:快照': ([根目录]) => {
    可选文本(根目录, '根目录', 2000)
  },
  '运行时:启动': ([键, 根目录, 地址]) => {
    枚举(键, '运行时', ['编码', '浏览器', '终端'])
    可选文本(根目录, '根目录', 2000)
    可选文本(地址, '地址', 4000)
  },
  '运行时:停止': ([键, 根目录, 当前终端]) => {
    枚举(键, '运行时', ['编码', '浏览器', '终端'])
    可选文本(根目录, '根目录', 2000)
    if (当前终端 === undefined || 当前终端 === null) return
    const 值 = 对象(当前终端, '当前终端')
    文本(值.id, '当前终端.id', 200, false)
    文本(值.根目录, '当前终端.根目录', 2000)
  },
  '会话:重命名': ([id, 标题]) => {
    文本(id, 'id', 200, false)
    文本(标题, '标题', 200)
  },
  '任务:删除': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '进化.跑闭环': ([选项]) => {
    if (选项 === undefined || 选项 === null) return
    const 值 = 对象(选项, '闭环选项')
    可选布尔(值.严格, '严格')
    if (值.失败轨迹 !== undefined) 文本(值.失败轨迹, '失败轨迹', 4000)
  },
  '进化.回滚': ([id]) => {
    文本(id, 'id', 200, false)
  },
  '进化.自博弈': ([课程]) => {
    可选文本(课程, '课程', 2000)
  },
  '进化.工具库': ([选项]) => {
    if (选项 === undefined || 选项 === null) return
    const 值 = 对象(选项, '工具库选项')
    if (值.动作 !== undefined) 枚举(值.动作, '工具库动作', ['列表', '生成'])
    if (值.名称 !== undefined) 文本(值.名称, '工具名称', 70)
    if (值.描述 !== undefined) 文本(值.描述, '工具描述', 1000)
    if (值.类型 !== undefined) 枚举(值.类型, '工具类型', ['文本统计', '哈希', 'JSON校验'])
  }
}

/** 未登记的高风险通道直接放行，保持现有行为；登记过的通道参数不合法时抛出中文错误 */
export function 校验通道参数(通道: string, 参数: unknown[]): void {
  const 校验 = 校验表[通道]
  if (校验) 校验(参数)
}
