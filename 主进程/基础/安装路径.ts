import path from 'node:path'
import { app } from 'electron'

/**
 * 神识 自己的安装目录。
 * 打包后是 exe 所在目录；开发运行时是工程根目录。
 * 这个路径只用于权限判断，不在启动阶段创建或写入。
 */
export function 安装目录(): string {
  return app.isPackaged ? path.dirname(process.execPath) : app.getAppPath()
}
