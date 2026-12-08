/**
 * 对话语音：本机语音转写与朗读。把录音、合成、播放和一次性提示从对话面拆出，
 * 页面只负责把结果写回草稿，不再持有音频生命周期。
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 编码录音Wav, 音频对象地址, 释放音频地址 } from './音频'

interface 录音会话 {
  上下文: AudioContext
  流: MediaStream
  源: MediaStreamAudioSourceNode
  处理: ScriptProcessorNode
  增益: GainNode
  块: Float32Array[]
}

export function use对话语音(属性: {
  写草稿: (值: string | ((旧: string) => string)) => void
}): {
  录音中: boolean
  语音提示: string
  设语音提示: (值: string | ((旧: string) => string)) => void
  语音失败: { 音频: string; 时长毫秒: number } | null
  识别录音: (音频: string, 时长毫秒: number) => Promise<void>
  朗读中: boolean
  朗读文本: (文本: string) => Promise<void>
  停止朗读: () => void
  开始录音: () => Promise<void>
  停止录音: () => Promise<void>
  自动朗读参考: MutableRefObject<boolean>
  设自动朗读: (开: boolean) => void
} {
  const [录音中, 设录音中] = useState(false)
  const [语音提示, 设语音提示] = useState('')
  const [语音失败, 设语音失败] = useState<{ 音频: string; 时长毫秒: number } | null>(null)
  const [朗读中, 设朗读中] = useState(false)
  const 朗读音频 = useRef<HTMLAudioElement | null>(null)
  const 自动朗读参考 = useRef(false)
  const 录音会话 = useRef<录音会话 | null>(null)

  const 设自动朗读 = (开: boolean): void => {
    自动朗读参考.current = 开
  }

  // 一次性提示自动退场；朗读/录音中的持续状态保留
  useEffect(() => {
    if (!语音提示 || 语音提示.startsWith('正在') || 语音提示.startsWith('录音中')) return
    const 定时 = window.setTimeout(() => {
      设语音提示((旧) => (旧 === 语音提示 ? '' : 旧))
    }, 4500)
    return () => window.clearTimeout(定时)
  }, [语音提示])

  // 页面卸载时释放麦克风与 AudioContext，避免后台占用设备
  useEffect(
    () => () => {
      const 会话 = 录音会话.current
      录音会话.current = null
      if (!会话) return
      会话.流.getTracks().forEach((轨) => 轨.stop())
      void 会话.上下文.close()
    },
    []
  )

  const 识别录音 = async (音频: string, 时长毫秒: number): Promise<void> => {
    设语音失败(null)
    设语音提示('正在本机转写…')
    try {
      const 结果 = await window.神识.语音.识别(音频, 'audio/wav', 'zh', 时长毫秒)
      if (结果.ok && 结果.文本) {
        属性.写草稿((旧) => `${旧}${旧.trim() ? ' ' : ''}${String(结果.文本).trim()}`)
        设语音提示(`已识别 ${结果.文本.length} 字`)
      } else {
        设语音失败({ 音频, 时长毫秒 })
        设语音提示(结果.message || '语音转写失败，可点重试用同一段录音再试')
      }
    } catch (错误) {
      设语音失败({ 音频, 时长毫秒 })
      设语音提示(`语音转写失败：${错误文本(错误)}。可点重试`)
    }
  }

  const 停止朗读 = (): void => {
    const 音频 = 朗读音频.current
    朗读音频.current = null
    if (音频) {
      音频.pause()
      if (音频.src.startsWith('blob:')) 释放音频地址(音频.src)
    }
    设朗读中(false)
    if (语音提示.startsWith('正在朗读')) 设语音提示('')
  }

  const 朗读文本 = async (文本: string): Promise<void> => {
    const 原文 = String(文本 || '').trim()
    if (!原文) return
    停止朗读()
    设朗读中(true)
    设语音提示('正在本机合成朗读音频…')
    try {
      const 结果 = await 桥.语音.合成(原文)
      if (!结果.ok || !结果.音频) throw new Error(结果.message || '没有生成朗读音频')
      // 优先用主进程写回的 file:// 音频；file:// 页面会拒绝 data:/blob: 媒体地址。
      const 地址 = 结果.音频地址 || 音频对象地址(结果.音频, 结果.mimeType || 'audio/wav')
      const 音频 = new Audio(地址)
      const 收尾 = (): void => {
        if (地址.startsWith('blob:')) 释放音频地址(地址)
        if (朗读音频.current === 音频) {
          朗读音频.current = null
          设朗读中(false)
        }
      }
      音频.onended = () => {
        收尾()
        if (!朗读音频.current) 设语音提示('')
      }
      音频.onerror = () => {
        收尾()
        设语音提示('朗读音频播放失败')
      }
      朗读音频.current = 音频
      await 音频.play()
      设语音提示(`正在朗读 · ${结果.音色 || '系统默认音色'}`)
    } catch (错误) {
      朗读音频.current = null
      设朗读中(false)
      const 名 = 错误 instanceof DOMException ? 错误.name : ''
      const 文 = 错误文本(错误)
      if (名 === 'AbortError' || /play\(\) request was interrupted/i.test(文)) {
        设语音提示('')
        return
      }
      if (名 === 'NotAllowedError') {
        设语音提示('系统拦截了自动播放，请再点一次“朗读”')
        return
      }
      设语音提示(/[\u4e00-\u9fa5]/.test(文) ? `朗读失败：${文}` : '朗读暂时失败，请稍后再试')
    }
  }

  const 开始录音 = async (): Promise<void> => {
    if (录音中) return
    设语音失败(null)
    try {
      const 状态 = await window.神识.语音.转写状态()
      if (!状态.二进制已就绪 || !状态.模型已就绪) {
        设语音提示('语音转写组件未安装：到「设置 → 运行环境 → 语音转写」点安装/重试安装，完成后再录音')
        return
      }
      const 流 = await navigator.mediaDevices.getUserMedia({ audio: true })
      const 上下文 = new AudioContext({ sampleRate: 16000 })
      const 源 = 上下文.createMediaStreamSource(流)
      const 处理 = 上下文.createScriptProcessor(4096, 1, 1)
      const 增益 = 上下文.createGain()
      增益.gain.value = 0
      const 块: Float32Array[] = []
      处理.onaudioprocess = (事件) => {
        块.push(new Float32Array(事件.inputBuffer.getChannelData(0)))
      }
      源.connect(处理)
      处理.connect(增益)
      增益.connect(上下文.destination)
      录音会话.current = { 上下文, 流, 源, 处理, 增益, 块 }
      设录音中(true)
      设语音提示('录音中…再点一次结束并转写')
    } catch (错误) {
      设语音提示(`无法录音：${错误文本(错误)}`)
    }
  }

  const 停止录音 = async (): Promise<void> => {
    const 会话 = 录音会话.current
    if (!会话) return
    录音会话.current = null
    设录音中(false)
    try {
      会话.处理.disconnect()
      会话.源.disconnect()
      会话.增益.disconnect()
      会话.流.getTracks().forEach((轨) => 轨.stop())
      const 采样率 = 会话.上下文.sampleRate
      await 会话.上下文.close()
      const { 音频, 时长毫秒 } = 编码录音Wav(会话.块, 采样率)
      if (时长毫秒 < 300) {
        设语音提示('录音太短，请按住或点按后说一句完整的话再结束')
        return
      }
      await 识别录音(音频, 时长毫秒)
    } catch (错误) {
      设语音提示(`结束录音失败：${错误文本(错误)}`)
    }
  }

  return {
    录音中,
    语音提示,
    设语音提示,
    语音失败,
    识别录音,
    朗读中,
    朗读文本,
    停止朗读,
    开始录音,
    停止录音,
    自动朗读参考,
    设自动朗读
  }
}
