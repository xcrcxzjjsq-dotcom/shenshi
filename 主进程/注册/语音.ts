/**
 * 语音 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 取语音转写状态, 安装语音转写, 识别语音 } from '../语音/转写'
import { 取语音合成状态, 合成语音 } from '../语音/合成'
import { 读取设置 } from '../数据层/设置仓库'
import type { 注册器 } from './基础'

export function 注册语音通道(注册通道: 注册器): void {
  注册通道('语音:转写状态', () => 取语音转写状态())
  注册通道('语音:合成状态', (_事件, 强制?: boolean) => 取语音合成状态(Boolean(强制)))
  注册通道('语音:合成', (_事件, 文本: string) => {
    const 设置 = 读取设置().开放爪.语音
    return 合成语音(文本, 设置.朗读音色, 设置.朗读语速, 设置.朗读音量)
  })
  注册通道('语音:安装转写', (_事件, 档位?: string) =>
    安装语音转写(
      ['tiny', 'base', 'small', 'medium', 'large'].includes(String(档位))
        ? (String(档位) as 'tiny' | 'base' | 'small' | 'medium' | 'large')
        : undefined
    )
  )
  注册通道('语音:识别', (_事件, 音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number) =>
    识别语音(String(音频 || ''), mimeType ? String(mimeType) : undefined, 语言 ? String(语言) : undefined, Number(时长毫秒) || 0)
  )
}
