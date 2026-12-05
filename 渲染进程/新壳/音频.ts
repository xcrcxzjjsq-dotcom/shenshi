/** 语音输入用到的 WAV 编码与对象地址工具，独立于界面组件。 */
/** 录音只接受 16k 单声道 WAV：按真实采样率线性重采样后写成 PCM16，交给本机 whisper.cpp */
export function 编码录音Wav(块们: Float32Array[], 采样率: number): { 音频: string; 时长毫秒: number } {
  const 原始 = new Float32Array(块们.reduce((总数, 块) => 总数 + 块.length, 0))
  let 偏移 = 0
  for (const 块 of 块们) {
    原始.set(块, 偏移)
    偏移 += 块.length
  }
  const 目标采样率 = 16000
  const 目标长度 = Math.max(1, Math.round((原始.length * 目标采样率) / Math.max(1, 采样率)))
  const 样本 = new Float32Array(目标长度)
  for (let i = 0; i < 目标长度; i += 1) {
    const 位置 = (i * 采样率) / 目标采样率
    const 左 = Math.min(原始.length - 1, Math.floor(位置))
    const 右 = Math.min(原始.length - 1, 左 + 1)
    const 比例 = 位置 - 左
    样本[i] = 原始[左] * (1 - 比例) + 原始[右] * 比例
  }
  const 字节 = new Uint8Array(44 + 样本.length * 2)
  const 视图 = new DataView(字节.buffer)
  const 写文本 = (位置: number, 文本: string) => {
    for (let i = 0; i < 文本.length; i += 1) 视图.setUint8(位置 + i, 文本.charCodeAt(i))
  }
  写文本(0, 'RIFF')
  视图.setUint32(4, 36 + 样本.length * 2, true)
  写文本(8, 'WAVE')
  写文本(12, 'fmt ')
  视图.setUint32(16, 16, true)
  视图.setUint16(20, 1, true)
  视图.setUint16(22, 1, true)
  视图.setUint32(24, 目标采样率, true)
  视图.setUint32(28, 目标采样率 * 2, true)
  视图.setUint16(32, 2, true)
  视图.setUint16(34, 16, true)
  写文本(36, 'data')
  视图.setUint32(40, 样本.length * 2, true)
  for (let i = 0; i < 样本.length; i += 1) {
    const 值 = Math.max(-1, Math.min(1, 样本[i]))
    视图.setInt16(44 + i * 2, 值 < 0 ? 值 * 0x8000 : 值 * 0x7fff, true)
  }
  let 二进制 = ''
  for (let i = 0; i < 字节.length; i += 1) 二进制 += String.fromCharCode(字节[i])
  return {
    音频: btoa(二进制),
    时长毫秒: Math.round((样本.length / 目标采样率) * 1000)
  }
}

const 地址们 = new Set<string>()
const 地址上限 = 32

/** 播放结束/切换时主动释放；同时从集合移除，避免长会话里只增不减 */
export function 释放音频地址(地址: string): void {
  if (!地址 || !地址.startsWith('blob:')) return
  URL.revokeObjectURL(地址)
  地址们.delete(地址)
}

export function 音频对象地址(基64: string, 类型: string): string {
  const 原始 = atob(String(基64 || ''))
  const 字节 = new Uint8Array(原始.length)
  for (let i = 0; i < 原始.length; i += 1) 字节[i] = 原始.charCodeAt(i)
  const 地址 = URL.createObjectURL(new Blob([字节], { type: 类型 || 'audio/wav' }))
  // 兜底：即使调用方忘了释放，也只保留最近一小批，避免整个会话无限累积
  if (地址们.size >= 地址上限) {
    const 最旧 = 地址们.values().next().value
    if (最旧) 释放音频地址(最旧)
  }
  地址们.add(地址)
  return 地址
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    for (const 地址 of 地址们) URL.revokeObjectURL(地址)
    地址们.clear()
  })
}


export function 播放提示音(声音: string): void {
  if (声音 === '关闭') return
  try {
    const 上下文 = new AudioContext()
    const 序列: { 频率: number; 时长: number; 增益: number }[] =
      声音 === '清脆'
        ? [
            { 频率: 880, 时长: 0.09, 增益: 0.16 },
            { 频率: 1320, 时长: 0.12, 增益: 0.13 },
            { 频率: 1760, 时长: 0.16, 增益: 0.1 }
          ]
        : 声音 === '沉稳'
          ? [
              { 频率: 330, 时长: 0.18, 增益: 0.2 },
              { 频率: 247, 时长: 0.26, 增益: 0.16 }
            ]
          : [
              { 频率: 523, 时长: 0.12, 增益: 0.14 },
              { 频率: 659, 时长: 0.12, 增益: 0.12 },
              { 频率: 784, 时长: 0.2, 增益: 0.1 }
            ]
    void 上下文.resume().catch(() => {})
    let 起 = 上下文.currentTime + 0.02
    for (const 音 of 序列) {
      const 振荡 = 上下文.createOscillator()
      const 增益 = 上下文.createGain()
      振荡.type = 'sine'
      振荡.frequency.setValueAtTime(音.频率, 起)
      增益.gain.setValueAtTime(0.0001, 起)
      增益.gain.exponentialRampToValueAtTime(音.增益, 起 + 0.02)
      增益.gain.exponentialRampToValueAtTime(0.0001, 起 + 音.时长)
      振荡.connect(增益)
      增益.connect(上下文.destination)
      振荡.start(起)
      振荡.stop(起 + 音.时长 + 0.02)
      起 += 音.时长 * 0.82
    }
    window.setTimeout(() => void 上下文.close().catch(() => {}), 900)
  } catch {
    // 音频设备不可用时保持静默，不阻断通知
  }
}
