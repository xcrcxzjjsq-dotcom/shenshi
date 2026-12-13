/**
 * 设置主页：Windows 11 设置式的设备概览、推荐设置与外观预览。
 * 只使用现有设置与只读应用信息，不新增持久化字段。
 */
import type { 应用设置, 应用信息, 数据根信息, 界面主题 } from '../../共享/类型'
import { 选择框 } from './设置/零件'
import { 设置图标, type 设置图标名 } from './设置/图标'
import { 神识标识 } from './神识标识'
import type { 页面属性, 设置页 } from './设置窗口-共享'

interface 主页属性 extends 页面属性 {
  应用: 应用信息 | null
  数据根: 数据根信息 | null
  去页: (页: 设置页) => void
}

const 推荐项: { 页: 设置页; 图标: 设置图标名; 标题: string; 说明: string }[] = [
  { 页: '个性化', 图标: '个性化', 标题: '个性化', 说明: '主题、圆角、动画与窗口效果' },
  { 页: '对话', 图标: '对话', 标题: '对话', 说明: '发送、风格、调度、划词与朗读' },
  { 页: '智能体', 图标: '智能体', 标题: 'Agent 与工具', 说明: '联网、MCP、审计、沙盒与工具权限' },
  { 页: '知识库', 图标: '数据', 标题: '知识库', 说明: '检索、重排、摘要与召回' },
  { 页: '数据', 图标: '数据', 标题: '数据与更新', 说明: '目录、备份、版本与更新' }
]

const 主题项: { 值: 界面主题; 名: string; 说明: string }[] = [
  { 值: '浅色', 名: '浅色', 说明: '纯白画布与白色面板' },
  { 值: '深色', 名: '深色', 说明: '石墨黑画布与低对比边界' },
  { 值: '跟随系统', 名: '跟随系统', 说明: '随 Windows 明暗设置切换' }
]

export function 设置主页(属性: 主页属性) {
  const 应用 = 属性.应用
  const 数据根 = 属性.数据根
  const 主机 = 应用?.主机名?.trim() || '本机'
  const 平台原名 = 应用?.平台 || 'Windows'
  const 平台 = /^Windows/i.test(平台原名) ? 'Windows' : 平台原名
  const 版本 = 应用?.版本 || '—'
  // 不能只看 model：默认设置里预填了 doubao 模型名，但没有任何凭据，
  // 这时对话页会提示“还没有接入模型”，主页却会误显示“已选择”。
  // 口径与对话页一致：云端要有密钥，本地要选中本地运行器或已选模型库条目。
  const 云端已配 = Boolean(属性.设.密钥已配置?.apiKey || 属性.设.apiKey?.trim())
  const 本地已配 = 属性.设.当前模型运行器 === '内置GGUF' || 属性.设.当前模型运行器 === 'llama.cpp'
  const 模型已选 = Boolean(属性.设.model?.trim() && (云端已配 || 本地已配 || 属性.设.当前模型配置id?.trim()))
  const 数据位置 = 数据根?.使用回退目录 ? '回退目录' : '软件目录'
  const 当前主题: 界面主题 =
    属性.设.主题 === '深色' || 属性.设.主题 === '跟随系统' ? 属性.设.主题 : '浅色'

  return (
    <div className="x-设置主页">
      <section className="x-设置主页设备" aria-label="本机与应用信息">
        <span className="x-设置主页徽" aria-hidden="true">
          <神识标识 尺寸={64} />
        </span>
        <div className="x-设置主页设备文">
          <h2>{主机}</h2>
          <p>
            {平台} · 神识 {版本}
          </p>
          <button type="button" className="x-设置主页链接" onClick={() => 属性.去页('数据')}>
            查看设备与数据信息
          </button>
        </div>
        <div className="x-设置主页设备状态">
          <button type="button" className="x-设置主页状态项" onClick={() => 属性.去页('云模型')}>
            <span className="x-设置主页状态图标" data-色="蓝" aria-hidden="true">
              <设置图标 名="模型" 尺寸={20} />
            </span>
            <span className="x-设置主页状态文">
              <b>AI 模型</b>
              <small>{模型已选 ? '已选择' : '待接入'}</small>
            </span>
          </button>
          <button type="button" className="x-设置主页状态项" onClick={() => 属性.去页('数据')}>
            <span className="x-设置主页状态图标" data-色="绿" aria-hidden="true">
              <设置图标 名="目录" 尺寸={20} />
            </span>
            <span className="x-设置主页状态文">
              <b>数据目录</b>
              <small>{数据位置}</small>
            </span>
          </button>
        </div>
      </section>

      <div className="x-设置主页网格">
        <section className="x-设置主页卡" aria-labelledby="x-设置主页推荐标题">
          <header className="x-设置主页卡头">
            <h3 id="x-设置主页推荐标题">推荐设置</h3>
            <p>最近使用的和常用的设置</p>
          </header>
          <div className="x-设置主页列表">
            {推荐项.map((项) => (
              <button key={项.页} type="button" className="x-设置主页项" onClick={() => 属性.去页(项.页)}>
                <span className="x-设置主页项图标" aria-hidden="true">
                  <设置图标 名={项.图标} 尺寸={20} />
                </span>
                <span className="x-设置主页项文">
                  <b>{项.标题}</b>
                  <small>{项.说明}</small>
                </span>
                <span className="x-设置主页项角" aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="x-设置主页卡" aria-labelledby="x-设置主页外观标题">
          <header className="x-设置主页卡头">
            <h3 id="x-设置主页外观标题">个性化设备</h3>
            <p>主题会立即保存并同步到所有窗口</p>
          </header>
          <div className="x-设置主页外观体">
            <div className="x-设置主页主题格" role="group" aria-label="主题">
              {主题项.map((项) => {
                const 选中 = 当前主题 === 项.值
                return (
                  <button
                    key={项.值}
                    type="button"
                    className="x-设置主页主题"
                    data-选={选中 ? '是' : '否'}
                    title={项.说明}
                    aria-pressed={选中}
                    onClick={() => {
                      void 属性.保存({ 主题: 项.值 } as Partial<应用设置>)
                    }}
                  >
                    <span className="x-设置主页预览" data-预览={项.值} aria-hidden="true">
                      <span className="x-设置主页预览侧">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="x-设置主页预览主">
                        <i />
                        <i />
                        <i />
                      </span>
                    </span>
                    <span className="x-设置主页主题名">{项.名}</span>
                    {选中 ? (
                      <span className="x-设置主页选中" aria-hidden="true">
                        ✓
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
            <div className="x-设置主页色彩行">
              <span>色彩模式</span>
              <选择框
                值={当前主题}
                选项={主题项.map((项) => ({ 值: 项.值, 名: 项.名 }))}
                改={(值) => {
                  void 属性.保存({ 主题: 值 as 界面主题 } as Partial<应用设置>)
                }}
              />
            </div>
            <button type="button" className="x-设置主页链接 x-设置主页更多" onClick={() => 属性.去页('个性化')}>
              浏览更多背景、颜色和主题
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
