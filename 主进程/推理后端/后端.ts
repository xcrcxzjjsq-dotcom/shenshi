import path from 'node:path'
import type { 应用设置 } from '../../共享/类型'
import type { 推理后端名, 推理后端状态 } from '../../共享/推理'
import { 读取本地运行时状态 } from '../本地模型/运行时'

function 空状态(后端: 推理后端名): 推理后端状态 {
  return {
    后端,
    运行中: false,
    端口: 0,
    模型: '',
    上下文长度: 0,
    GPU层数: 0,
    CPU专家层: 0,
    KV缓存: '',
    并行槽: 1,
    线程数: 0,
    驻留秒数: 0,
    错误: '',
    日志: []
  }
}

/** 统一读取当前后端状态：本机 GGUF 只有内置运行器 */
export async function 读取后端状态(_设置: 应用设置): Promise<推理后端状态> {
  const 运行时 = 读取本地运行时状态()
  const 文件 = String(运行时.已加载文件 || '')
  return {
    ...空状态('内置GGUF'),
    运行中: Boolean(运行时.已加载id),
    模型: 文件 ? path.basename(文件) : String(运行时.已加载名称 || ''),
    上下文长度: Number(运行时.上下文长度 || 0),
    GPU层数: Number(运行时.GPU层数 || 0),
    CPU专家层: 0,
    KV缓存: String(运行时.KV缓存 || ''),
    线程数: Number(运行时.线程数 || 0),
    日志: String(运行时.后端 || '').split(/\r?\n/).filter(Boolean),
    错误: String(运行时.错误 || '')
  }
}

/** 启动内置运行器：不托管任何外部进程；首次对话时按需加载 */
export async function 启动后端(_设置: 应用设置): Promise<{ 成功: boolean; 消息: string }> {
  return { 成功: true, 消息: '内置 GGUF 在后端首次对话时按需加载，无需单独启动外部服务' }
}

/** 停止：内置运行器由「卸载模型」释放，不操作任何外部进程 */
export async function 停止后端(): Promise<{ 成功: boolean; 消息: string }> {
  return { 成功: true, 消息: '内置运行器不使用外部进程；如需释放内存，请在本地运行页卸载模型' }
}
