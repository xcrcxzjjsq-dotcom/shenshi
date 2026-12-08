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


/** 全局共用一个 AudioContext：频繁新建会被浏览器限制，且首次 resume 需要用户手势 */
let 提示音上下文: AudioContext | null = null

function 取提示音上下文(): AudioContext | null {
  try {
    if (!提示音上下文) 提示音上下文 = new AudioContext()
    if (提示音上下文.state === 'suspended') void 提示音上下文.resume().catch(() => {})
    return 提示音上下文
  } catch {
    return null
  }
}

/** 首次点击/按键时预热音频上下文，之后即使窗口失焦也能出声 */
if (typeof window !== 'undefined') {
  const 预热 = () => {
    取提示音上下文()
    window.removeEventListener('pointerdown', 预热)
    window.removeEventListener('keydown', 预热)
  }
  window.addEventListener('pointerdown', 预热, { once: true })
  window.addEventListener('keydown', 预热, { once: true })
}

export function 播放提示音(声音: string): void {
  if (声音 === '关闭') return
  const 上下文 = 取提示音上下文()
  if (!上下文) return
  try {
    // 默认沿用 Windows 通知的双音上行，保证不开自定义音色时也能听见
    const 序列: { 频率: number; 时长: number; 增益: number; 型?: OscillatorType }[] =
      声音 === '清脆'
        ? [
            { 频率: 1046, 时长: 0.1, 增益: 0.22, 型: 'sine' },
            { 频率: 1568, 时长: 0.12, 增益: 0.18, 型: 'sine' },
            { 频率: 2093, 时长: 0.18, 增益: 0.14, 型: 'sine' }
          ]
        : 声音 === '沉稳'
          ? [
              { 频率: 294, 时长: 0.2, 增益: 0.26, 型: 'triangle' },
              { 频率: 220, 时长: 0.28, 增益: 0.2, 型: 'triangle' }
            ]
          : 声音 === '柔和'
            ? [
                { 频率: 523, 时长: 0.14, 增益: 0.16, 型: 'sine' },
                { 频率: 659, 时长: 0.14, 增益: 0.14, 型: 'sine' },
                { 频率: 784, 时长: 0.24, 增益: 0.12, 型: 'sine' }
              ]
            : [
                { 频率: 880, 时长: 0.1, 增益: 0.2, 型: 'sine' },
                { 频率: 1174, 时长: 0.22, 增益: 0.16, 型: 'sine' }
              ]
    void 上下文.resume().catch(() => {})
    let 起 = 上下文.currentTime + 0.02
    for (const 音 of 序列) {
      const 振荡 = 上下文.createOscillator()
      const 增益 = 上下文.createGain()
      振荡.type = 音.型 || 'sine'
      振荡.frequency.setValueAtTime(音.频率, 起)
      增益.gain.setValueAtTime(0.0001, 起)
      增益.gain.exponentialRampToValueAtTime(音.增益, 起 + 0.015)
      增益.gain.exponentialRampToValueAtTime(0.0001, 起 + 音.时长)
      振荡.connect(增益)
      增益.connect(上下文.destination)
      振荡.start(起)
      振荡.stop(起 + 音.时长 + 0.02)
      起 += 音.时长 * 0.8
    }
  } catch {
    // 音频设备不可用时保持静默，不阻断通知
  }
}
