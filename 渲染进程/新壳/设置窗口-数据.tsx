/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 文本设置, 密钥设置, 写路径补丁 } from './设置/零件'
import { 本地工具卡, 自改造卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 确认 } from '../组件/确认框'
import { 提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  工具权限项,
  应用信息,
  数据根信息,
  启动状态,
  自有网关状态,
  语音转写状态,
  快捷键设置,
  快捷键注册项,
  定时概览,
  沙箱可观测,
  本地工具信息,
  本地工具写入,
  自改造状态,
  改造版本,
  权限诊断结果,
  语音合成状态,
  审计统计,
  审计条目,
  审计校验结果,
  版本事件,
  缓存信息,
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性 } from './设置窗口-共享'

export function 模型页(_属性: 页面属性) {
  return <模型中枢页 />
}

/* ------------------------------ 数据管理 ------------------------------ */

function 大小文本(字节: number): string {
  const 值 = Math.max(0, Number(字节) || 0)
  if (值 >= 1024 * 1024 * 1024) return `${Math.round(值 / 1024 / 1024 / 1024 * 10) / 10} GB`
  if (值 >= 1024 * 1024) return `${Math.round(值 / 1024 / 1024 * 10) / 10} MB`
  if (值 >= 1024) return `${Math.round(值 / 1024)} KB`
  return `${值} B`
}

export function 数据页(属性: 页面属性 & { 应用: 应用信息 | null; 数据根: 数据根信息 | null; 数据根读取错误: string; 刷新数据: () => Promise<void> }) {
  const [选中目录, 设选中目录] = useState('')
  const [架构版本, 设架构版本] = useState<Array<{ 库: string; 版本: number; 更新时间: number }>>([])
  const [缓存, 设缓存] = useState<缓存信息 | null>(null)
  const [缓存读取错误, 设缓存读取错误] = useState('')
  const [缓存清理中, 设缓存清理中] = useState('')
  const 缓存清理锁 = useRef(false)
  const 读取缓存 = async () => {
    try {
      设缓存读取错误('')
      设缓存(await 桥.数据.缓存信息())
    } catch (错误) {
      设缓存读取错误(错误文本(错误))
    }
  }
  useEffect(() => {
    void 桥.数据.架构版本().then(设架构版本).catch(() => 设架构版本([]))
    void 读取缓存()
  }, [])
  const 目录项 = 属性.数据根?.分类.find((类) => 类.名称 === (选中目录 || 属性.数据根?.分类[0]?.名称))

  const 清理缓存 = async (键?: string, 名称?: string) => {
    if (缓存清理锁.current) return
    缓存清理锁.current = true
    try {
      const 确定 = await 确认(
        键
          ? `清理「${名称 || '该分类'}」？\n\n只删除这一类可重建缓存；不会删除对话、知识库文档、设置、密钥或备份。`
          : '清理全部缓存与临时文件？\n\n会删除 Electron 缓存、朗读缓存和可重建的知识库索引；不会删除对话、知识库文档、设置、密钥或备份。清理后首次检索可能稍慢。',
        { 危险: true, 确认文字: '清理' }
      )
      if (!确定) return
      设缓存清理中(键 || '全部')
      try {
        const 结果 = await 桥.数据.清除缓存(键)
        属性.提示(结果.ok ? '成功' : '错误', 结果.message)
        await 读取缓存()
      } catch (错误) {
        属性.提示('错误', `清理缓存失败：${错误文本(错误)}`)
      } finally {
        设缓存清理中('')
      }
    } finally {
      缓存清理锁.current = false
    }
  }

  return (
    <>
      <卡 标题="数据目录" 说明={属性.数据根 ? `当前数据根：${属性.数据根.根目录.split(/[\\/]/).filter(Boolean).pop() || '本机'}（完整路径见下方「数据根目录」）` : 属性.数据根读取错误 ? '数据目录读取失败' : '读取中…'} 右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.刷新数据()}>刷新</button>
      }>
        {属性.数据根 ? (
          <>
            <行
              标题="浏览分类目录"
              说明={目录项?.路径 || '选择一个分类查看路径'}
              控件={
                <>
                  <select
                    className="x-设置选择"
                    value={选中目录 || 属性.数据根.分类[0]?.名称 || ''}
                    onChange={(事件) => 设选中目录(事件.target.value)}
                  >
                    {属性.数据根.分类.map((类) => (
                      <option key={类.名称} value={类.名称}>{类.名称}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={!目录项}
                    onClick={() => 目录项 && void 桥.系统.打开路径(目录项.路径)}
                  >
                    打开所选
                  </button>
                </>
              }
            />
            <行
              标题="数据根目录"
              说明="切换后新数据写入新目录，旧目录原样保留。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 属性.数据根 && void 桥.系统.打开路径(属性.数据根.根目录)}>打开</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择新的数据目录', 属性.数据根?.根目录 || '')
                      if (!路径) return
                      const 结果 = await 桥.系统.切换数据目录(路径)
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>更改</button>
                </>
              }
            />
            <行
              标题="默认导出目录"
              说明={属性.设.导出目录 || (属性.数据根?.根目录 ? `${属性.数据根.根目录}\\导出` : '未设置时使用软件目录内「设置/导出」文件夹')}
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择默认导出目录', String(属性.设.导出目录 || ''))
                      if (!路径) return
                      await 属性.保存({ 导出目录: 路径 })
                      属性.提示('成功', '默认导出目录已更新')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>选择</button>
                  {属性.设.导出目录 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({ 导出目录: '' })}>恢复默认</button>
                  ) : null}
                </>
              }
            />
            <行
              标题="默认备份目录"
              说明={属性.设.备份目录 || (属性.数据根?.根目录 ? `${属性.数据根.根目录}\\备份` : '未设置时使用软件目录内「设置/备份」文件夹')}
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 路径 = await 桥.系统.选择目录('选择默认备份目录', String(属性.设.备份目录 || ''))
                      if (!路径) return
                      await 属性.保存({ 备份目录: 路径 })
                      属性.提示('成功', '默认备份目录已更新')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>选择</button>
                  {属性.设.备份目录 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 属性.保存({ 备份目录: '' })}>恢复默认</button>
                  ) : null}
                </>
              }
            />
            <行
              标题="配置备份"
              说明="复制为 JSON 便于换机；从剪贴板导入只覆盖它包含的项，其余保持不变。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 全部 = await 桥.设置.读取()
                      await 桥.系统.复制文本(JSON.stringify(全部, null, 2))
                      属性.提示('成功', '全部配置已复制到剪贴板')
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>复制全部配置</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 文本 = await 桥.系统.读取剪贴板文本()
                      const 对象: unknown = JSON.parse(文本)
                      if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) throw new Error('剪贴板里不是配置对象')
                      const 当前 = await 桥.设置.读取()
                      const 来源 = 对象 as Record<string, unknown>
                      const 补丁: Record<string, unknown> = {}
                      for (const 键 of Object.keys(当前)) {
                        if (键 in 来源) 补丁[键] = 来源[键]
                      }
                      if (Object.keys(补丁).length === 0) throw new Error('没有可识别的配置项')
                      await 属性.保存(补丁 as Partial<typeof 当前>)
                      属性.提示('成功', `已导入 ${Object.keys(补丁).length} 项配置`)
                    } catch (错误) {
                      属性.提示('错误', `导入配置失败：${错误文本(错误)}`)
                    }
                  }}>从剪贴板导入</button>
                </>
              }
            />
            <行
              标题="备份与导出"
              说明="备份完整副本、导出 Markdown 会话、生成排查用诊断包。"
              控件={
                <>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.备份数据()
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>立即备份</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.导出全部会话('md')
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>导出会话</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={async () => {
                    try {
                      const 结果 = await 桥.数据.生成诊断包()
                      属性.提示(结果.ok ? '成功' : '错误', 结果.message)
                    } catch (错误) {
                      属性.提示('错误', 错误文本(错误))
                    }
                  }}>生成诊断包</button>
                </>
              }
            />
          </>
        ) : 属性.数据根读取错误 ? (
          <加载失败 标题="数据目录读取失败" 详情={属性.数据根读取错误} 重试={() => void 属性.刷新数据()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取数据目录…" 说明="正在读取分类与路径。" 紧凑 />
        )}
      </卡>

      <卡
        标题="缓存与临时文件"
        说明="只清理可重建的缓存与索引，不会删除对话、知识库文档、设置、密钥或备份。"
        右={
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 读取缓存()} disabled={Boolean(缓存清理中)}>
            重新统计
          </button>
        }
      >
        {缓存 ? (
          <>
            <行
              标题="可清理总量"
              说明={缓存.总文件数 > 0 ? `共 ${缓存.总文件数} 个文件；清理后首次检索可能稍慢` : '当前没有可清理缓存'}
              控件={
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  disabled={Boolean(缓存清理中) || (缓存.总大小 <= 0 && 缓存.总文件数 <= 0)}
                  onClick={() => void 清理缓存()}
                >
                  {缓存清理中 === '全部' ? '清理中…' : `全部清理 ${大小文本(缓存.总大小)}`}
                </button>
              }
            />
            {缓存.分类.map((项) => (
              <行
                key={项.键}
                标题={项.名称}
                说明={`${项.路径}${项.文件数 > 0 ? ` · ${项.文件数} 个文件` : ' · 空'}`}
                控件={
                  <>
                    <span className="x-小字">{大小文本(项.大小)}</span>
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      disabled={Boolean(缓存清理中) || (项.大小 <= 0 && 项.文件数 <= 0)}
                      onClick={() => void 清理缓存(项.键, 项.名称)}
                    >
                      {缓存清理中 === 项.键 ? '清理中…' : '清理'}
                    </button>
                  </>
                }
              />
            ))}
          </>
        ) : 缓存读取错误 ? (
          <加载失败 标题="缓存统计失败" 详情={缓存读取错误} 重试={() => void 读取缓存()} 紧凑 />
        ) : (
          <载入占位 标题="正在统计缓存…" 说明="正在计算可清理的缓存与索引大小。" 紧凑 />
        )}
      </卡>

      <卡 标题="数据库架构版本" 说明="只有记录版本低于当前版本时才执行迁移；已对齐的库跳过搬运，升级记录写进日志。">
        {架构版本.length === 0 ? (
          <行 标题="尚无版本记录" 说明="数据库首次初始化后会写入 schema_version。" 控件={null} />
        ) : (
          架构版本.map((项) => (
            <行
              key={项.库}
              标题={项.库 === 'main' ? '主库' : 项.库}
              说明={项.更新时间 ? `更新于 ${new Date(项.更新时间).toLocaleString()}` : '未记录更新时间'}
              控件={<b>v{项.版本}</b>}
            />
          ))
        )}
      </卡>
    </>
  )
}

/* ------------------------------ 应用管理 ------------------------------ */

export function 应用页(属性: 页面属性 & { 应用: 应用信息 | null; 应用读取错误: string; 刷新应用: () => Promise<void> }) {
  const 设 = 属性.设
  const [更新结果, 设更新结果] = useState('')
  const [更新中, 设更新中] = useState(false)
  const [待装版本, 设待装版本] = useState('')

  const 检查更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.检查程序更新(String(设.程序更新源 || '').trim() || undefined)
      if (结果.hasUpdate) {
        设待装版本(结果.remoteVersion)
        设更新结果(结果.message || `发现新版本 ${结果.remoteVersion}，可直接安装`)
      } else {
        设待装版本('')
        设更新结果(结果.message || `已是最新版本（${结果.currentVersion}）`)
      }
    } catch (错误) {
      设待装版本('')
      设更新结果(`检查失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  const 安装更新 = async () => {
    if (更新中) return
    设更新中(true)
    try {
      const 结果 = await 桥.系统.安装程序更新(String(设.程序更新源 || '').trim() || undefined)
      设更新结果(结果.message)
      if (结果.ok) 设待装版本('')
    } catch (错误) {
      设更新结果(`安装失败：${错误文本(错误)}`)
    } finally {
      设更新中(false)
    }
  }

  return (
    <>
      <卡 标题="程序信息" 说明={属性.应用 ? `${属性.应用.名称} ${属性.应用.版本} · ${属性.应用.运行时} · ${属性.应用.安装类型}` : 属性.应用读取错误 ? '程序信息读取失败' : '读取中…'}>
        {属性.应用 ? (
          <div className="x-应用信息网格">
            <div><span>版本</span><b>{属性.应用.版本}</b></div>
            <div><span>平台</span><b>{属性.应用.平台} / {属性.应用.体系结构}</b></div>
            <div><span>主机</span><b>{属性.应用.主机名}</b></div>
            <div><span>更新通道</span><b>{属性.应用.更新通道 || '未配置'}</b></div>
            <div><span>运行时长</span><b>{Math.floor(属性.应用.运行时长秒 / 60)} 分钟</b></div>
          </div>
        ) : 属性.应用读取错误 ? (
          <加载失败 标题="程序信息读取失败" 详情={属性.应用读取错误} 重试={() => void 属性.刷新应用()} 紧凑 />
        ) : (
          <载入占位 标题="正在读取程序信息…" 说明="正在读取版本、主机与运行时长。" 紧凑 />
        )}
      </卡>
      <卡 标题="程序更新" 说明="填写远端 latest.json 地址后检查；留空只显示本地版本，不回退到隐藏的内置源。">
        <行
          标题="更新源"
          说明="远端清单的完整地址，保存后立即用于检查与安装。"
          控件={
            <文本设置
              值={String(设.程序更新源 || '')}
              占位="https://example.com/xiaom/latest.json"
              宽={280}
              保存={(值) => void 属性.保存({ 程序更新源: 值.trim() })}
            />
          }
        />
        <行
          标题="检查与安装"
          说明={更新结果 || '尚未检查；发现新版本后可直接安装。'}
          控件={
            <>
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主="是"
                disabled={更新中}
                onClick={() => void (待装版本 ? 安装更新() : 检查更新())}
              >
                {更新中 ? '处理中…' : 待装版本 ? `安装 ${待装版本}` : '检查更新'}
              </button>
              {待装版本 && !更新中 ? (
                <button type="button" className="x-按钮 x-小钮" onClick={() => void 检查更新()}>重新检查</button>
              ) : null}
            </>
          }
        />
      </卡>
    </>
  )
}

/* ------------------------------ 安全中心 ------------------------------ */

export const 能力名: Record<keyof 应用设置['工具权限'], string> = {
  文件读取: '文件读取',
  文件写入: '文件写入',
  文件删除: '文件删除',
  执行命令: '执行本机命令',
  联网访问: '联网访问',
  桌面控制: '桌面控制',
  技能管理: '技能管理',
  技能脚本: '技能脚本',
  自我改造: '自我改造源码',
  子智能体: '子智能体'
}

/** 本地工具：把后端已具备的安装/卸载/启停/资料编辑能力接到设置页，避免权限里出现"看不懂的工具名" */
/** 权限自检：把「某个工具在当前设置下到底会不会跑」逐层摊开，回答“这个开关对什么起作用” */
