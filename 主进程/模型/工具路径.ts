/**
 * 从工具参数里提取这次会写到 / 会改到的路径，供权限确认条如实列出。
 * 只读参数（解析失败、没有路径字段）返回空数组，界面据此显示「未声明路径」。
 *
 * 保持为不依赖 Electron 的纯函数，便于单元测试；代理循环只负责调用。
 */
export function 提取写入路径(参数文本: string): string[] {
  const 结果: string[] = []
  const 收集 = (值: unknown): void => {
    if (typeof 值 === 'string') {
      if (值.trim()) 结果.push(值.trim())
      return
    }
    if (Array.isArray(值)) {
      值.forEach(收集)
      return
    }
    if (值 && typeof 值 === 'object') {
      const 项 = 值 as Record<string, unknown>
      for (const 键 of ['path', 'paths', '路径', '目标路径', '文件']) {
        if (键 in 项) 收集(项[键])
      }
    }
  }
  try {
    const 参数 = JSON.parse(参数文本 || '{}') as Record<string, unknown>
    for (const 键 of ['path', 'paths', '路径', '目标路径', '目标', '文件', 'files', '目录', 'dir']) {
      if (键 in 参数) 收集(参数[键])
    }
  } catch {
    return []
  }
  return [...new Set(结果)].slice(0, 20)
}
