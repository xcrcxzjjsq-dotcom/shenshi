/**
 * 设置 → 模型组件：按需下载本机模型（参考 Windows 11「添加语言」的安装列表）。
 *
 * 安装包只内置体积小的嵌入模型；精排模型、语音转写模型都在这里按需安装。
 * 下载/安装过程每 800ms 轮询一次状态，完成后自动刷新。
 */
import { useEffect, useRef, useState } from 'react'
import type { 模型组件概览, 语音转写状态, 知识库嵌入状态 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 卡, 行 } from './设置/零件'
import { 确认 } from '../组件/确认框'
import { 错误文本 } from './反馈'
import type { 页面属性 } from './设置窗口-共享'

function 大小文本(字节: number): string {
  if (!字节) return '—'
  return `${(字节 / 1024 / 1024).toFixed(0)} MB`
}

export function 模型组件页(属性: 页面属性) {
  const [概览, 设概览] = useState<模型组件概览 | null>(null)
  const [语音, 设语音] = useState<语音转写状态 | null>(null)
  const [嵌入, 设嵌入] = useState<知识库嵌入状态 | null>(null)
  const [动作, 设动作] = useState('')
  const [错误, 设错误] = useState('')
  const 活 = useRef(true)

  const 刷新 = async () => {
    try {
      const [组件, 转写, 向量] = await Promise.all([
        桥.模型中枢.组件概览(),
        桥.语音.转写状态().catch(() => null),
        桥.知识库.嵌入状态().catch(() => null)
      ])
      if (!活.current) return
      设概览(组件)
      设语音(转写)
      设嵌入(向量)
      设错误('')
    } catch (错) {
      if (活.current) 设错误(错误文本(错))
    }
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
    }
  }, [])

  // 动作本身也要驱动轮询：刚点下载时概览还是旧的「未下载」，只靠概览.下载中
  // 会让进度条一直停在「下载中…」，看不到真实百分比。
  const 忙 = Boolean(概览?.下载中 || 语音?.安装中 || 动作)
  useEffect(() => {
    if (!忙) return
    const 定时 = window.setInterval(() => void 刷新(), 800)
    return () => window.clearInterval(定时)
  }, [忙])

  const 执行 = async (名: string, 动作函数: () => Promise<string>, 失败前缀: string) => {
    if (动作) return
    设动作(名)
    try {
      const 文本 = await 动作函数()
      if (!活.current) return
      属性.提示('成功', 文本)
      await 刷新()
    } catch (错) {
      if (活.current) 属性.提示('错误', `${失败前缀}：${错误文本(错)}`)
    } finally {
      if (活.current) 设动作('')
    }
  }

  const 下载 = (id: string, 名称: string) =>
    执行(
      `下载-${id}`,
      async () => {
        const 果 = await 桥.模型中枢.下载组件(id)
        if (!果.ok) throw new Error(果.message || '下载失败')
        return 果.message || `${名称} 已下载`
      },
      '下载模型失败'
    )

  const 删除 = async (id: string, 名称: string) => {
    const 确认删除 = await 确认(`删除「${名称}」？删除后需要重新下载，知识库会自动改用备用方案。`, {
      危险: true,
      确认文字: '删除'
    })
    if (!确认删除) return
    await 执行(
      `删除-${id}`,
      async () => {
        const 果 = await 桥.模型中枢.删除组件(id)
        if (!果.ok) throw new Error(果.message || '删除失败')
        return 果.message || `${名称} 已删除`
      },
      '删除模型失败'
    )
  }

  const 安装语音 = () =>
    执行(
      '安装语音',
      async () => {
        const 果 = await 桥.语音.安装转写()
        if (!果.ok) throw new Error(果.message || '安装失败')
        return 果.message || '语音转写组件已安装'
      },
      '安装语音转写失败'
    )

  const 项们 = 概览?.项 || []
  const 已装 = 项们.filter((项) => 项.已安装)
  const 可装 = 项们.filter((项) => !项.已安装)

  return (
    <>
      <卡
        标题="可下载的模型"
        说明={错误 || 概览?.说明 || '正在读取模型状态…'}
        右={
          <button type="button" className="x-按钮 x-小钮" disabled={Boolean(动作)} onClick={() => void 刷新()}>
            刷新
          </button>
        }
      >
        {可装.length === 0 ? (
          <行 标题="全部组件已就绪" 说明="当前没有需要下载的模型组件" 控件={<span className="x-小字">已安装</span>} />
        ) : (
          可装.map((项) => (
            <行
              key={项.id}
              标题={`${项.名称}（${大小文本(项.字节)}）`}
              说明={项.状态 === '未下载' ? 项.说明 : `${项.说明} 当前状态：${项.状态}`}
              控件={
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  data-主="是"
                  disabled={Boolean(动作) || 项.下载中}
                  onClick={() => void 下载(项.id, 项.名称)}
                >
                  {项.下载中 ? `下载中 ${项.进度}%` : 动作 === `下载-${项.id}` ? '下载中…' : '下载'}
                </button>
              }
            />
          ))
        )}
        {项们.filter((项) => 项.下载中).map((项) => (
          <div key={`进度-${项.id}`} className="x-模型进度" role="progressbar" aria-valuenow={项.进度} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.max(2, 项.进度)}%` }} />
          </div>
        ))}
      </卡>

      <卡 标题="已安装的模型" 说明="选择模型包可以删除；随安装包内置的模型不允许在这里删除">
        {已装.length === 0 ? (
          <行 标题="还没有已安装的模型" 说明="在上方列表里点「下载」安装" 控件={<span className="x-小字">—</span>} />
        ) : (
          已装.map((项) => (
            <行
              key={项.id}
              标题={`${项.名称}（${大小文本(项.字节)}）`}
              说明={项.路径 || 项.说明}
              控件={
                <div className="x-设置卡按钮组">
                  <span className="x-小字">{项.状态}</span>
                  {项.可删除 ? (
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      data-危="是"
                      disabled={Boolean(动作)}
                      onClick={() => void 删除(项.id, 项.名称)}
                    >
                      {动作 === `删除-${项.id}` ? '删除中…' : '删除'}
                    </button>
                  ) : null}
                </div>
              }
            />
          ))
        )}
      </卡>

      <卡
        标题="语音转写模型"
        说明="录音只在本机转写；运行文件随包提供，模型按档位下载"
        右={
          <button
            type="button"
            className="x-按钮 x-小钮"
            disabled={Boolean(动作) || Boolean(语音?.安装中)}
            onClick={() => void 安装语音()}
          >
            {语音?.安装中 ? '安装中…' : 语音?.二进制已就绪 && 语音?.模型已就绪 ? '重新安装' : '安装'}
          </button>
        }
      >
        <行
          标题="转写组件"
          说明={语音?.说明 || '正在读取语音转写状态…'}
          控件={<span className="x-小字">{语音?.二进制已就绪 ? '运行文件就绪' : '缺少运行文件'}</span>}
        />
        <行
          标题={`转写模型（${语音?.模型档位 || 'small'}）`}
          说明={语音?.模型路径 || '尚未下载模型'}
          控件={<span className="x-小字">{语音?.模型已就绪 ? `已就绪 ${大小文本(语音.模型字节)}` : '未安装'}</span>}
        />
        {语音?.安装中 ? (
          <div className="x-模型进度" role="progressbar" aria-valuenow={语音.进度} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.max(2, 语音.进度)}%` }} />
          </div>
        ) : null}
      </卡>

      <卡 标题="随包内置的模型" 说明="这些模型体积小、多数功能依赖它，随安装包提供，不需要下载">
        <行
          标题="语义检索嵌入模型"
          说明={嵌入?.模型名 || 'BGE Small 中文 v1.5'}
          控件={<span className="x-小字">{嵌入?.可用 ? `已内置${嵌入.维度 ? ` · ${嵌入.维度} 维` : ''}` : '未检测到'}</span>}
        />
      </卡>
    </>
  )
}
