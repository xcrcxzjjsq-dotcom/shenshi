/**
 * MCP 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 清空MCP连接日志, 读取MCP状态, 读取MCP连接日志, 重载MCP } from '../推理后端/MCP'
import { 读取设置 } from '../数据层/设置仓库'
import type { 注册器 } from './基础'

export function 注册MCP通道(注册通道: 注册器): void {
注册通道('MCP:状态', () => 读取MCP状态())
  注册通道('MCP:重载', () => 重载MCP(读取设置()))
  注册通道('MCP:连接日志', () => 读取MCP连接日志())
  注册通道('MCP:清空连接日志', () => 清空MCP连接日志())
}
