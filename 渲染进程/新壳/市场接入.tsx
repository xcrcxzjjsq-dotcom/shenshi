/**
 * 内阁「添加市场」抽屉。
 *
 * 这里只接入“市场本身”，不把市场里的条目一次性导出成技能。
 * 接入成功后市场会出现在页签的市场标签中，由市场适配器按页读取整站目录。
 */
import { useState } from 'react'
import type { 外部市场接入结果, 市场内容类型 } from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'
import { 反馈提示 } from '../组件/提示框'

export type 市场接入类型 = '技能' | '专家' | '插件'

interface 属性 {
  类型: 市场接入类型
  on完成: (结果: 外部市场接入结果) => void
}

const 类型规则: Record<
  市场接入类型,
  { 名称: string; 内容类型: 市场内容类型; 示例: string; 说明: string }
> = {
  技能: {
    名称: '功法市场',
    内容类型: '技能',
    示例: 'https://skillhub.cn',
    说明: 'ClawHub、SkillHub、AISkillfy、网页目录或标准 JSON；网页目录填技能目录页（如 https://openclaw-easy.com/zh/skills.html）；SkillHub 插件广场去「法宝」页、专家包去「客卿」页添加。'
  },
  专家: {
    名称: '客卿市场',
    内容类型: '专家',
    示例: 'https://skillhub.cn/skillspackage',
    说明: '支持标准 JSON，或 SkillHub 专家包（https://skillhub.cn/skillspackage）；ClawHub、MCP Registry 与其他站点不能作为客卿市场。'
  },
  插件: {
    名称: '法宝市场',
    内容类型: '插件',
    示例: 'https://registry.modelcontextprotocol.io',
    说明: 'MCP Registry、标准 JSON，或 SkillHub 插件广场（https://skillhub.cn/plugins，dsh 插件仅浏览与跳转）；SkillHub 技能广场属于功法市场。'
  }
}

export function 市场接入({ 类型, on完成 }: 属性) {
  const 规则 = 类型规则[类型]
  const [网址, 设网址] = useState(类型 === '技能' ? 'https://skillhub.cn' : '')
  const [令牌, 设令牌] = useState('')
  const [请求头, 设请求头] = useState('')
  const [高级开, 设高级开] = useState(false)
  const [接入中, 设接入中] = useState(false)
  const [错误, 设错误] = useState('')

  const 接入 = async () => {
    if (接入中 || !网址.trim()) return
    设错误('')
    let 头部 = ''
    if (请求头.trim()) {
      try {
        const 值 = JSON.parse(请求头) as unknown
        if (!值 || typeof 值 !== 'object' || Array.isArray(值)) throw new Error('必须是 JSON 对象')
        头部 = JSON.stringify(值)
      } catch {
        设错误('自定义请求头必须是 JSON 对象，例如 {"X-Api-Key":"…"}。')
        return
      }
    }
    设接入中(true)
    try {
      const 结果 = await 桥.市场.接入网址({
        网址: 网址.trim(),
        内容类型: 规则.内容类型,
        令牌: 令牌.trim() || undefined,
        请求头: 头部 || undefined
      })
      反馈提示(结果.说明)
      on完成(结果)
    } catch (错误值) {
      设错误(`添加${规则.名称}失败：${错误文本(错误值)}`)
    } finally {
      设接入中(false)
    }
  }

  return (
    <div className="x-网站导入">
      <div className="x-网站导入型">
        <span>接入{规则.名称}</span>
        <em>{规则.说明}</em>
      </div>

      <label className="x-网站导入址">
        <span>市场网址</span>
        <input
          value={网址}
          disabled={接入中}
          onChange={(事件) => 设网址(事件.target.value)}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter') void 接入()
          }}
          placeholder={规则.示例}
          autoFocus
        />
        <small className="x-市场接入例">示例：{规则.示例}</small>
      </label>

      <div className="x-网站导入辅助">
        <button type="button" className="x-轻钮" onClick={() => 设高级开((旧) => !旧)} aria-expanded={高级开}>
          {高级开 ? '收起鉴权' : '鉴权与请求头（可选）'}
        </button>
        <span>只添加市场标签，不自动安装条目；市场内容按页加载，可随时切换市场。</span>
      </div>

      {高级开 ? (
        <div className="x-网站导入鉴权">
          <label>
            访问令牌
            <input
              type="password"
              value={令牌}
              disabled={接入中}
              onChange={(事件) => 设令牌(事件.target.value)}
              placeholder="可选，作为 Bearer Token 发送"
            />
          </label>
          <label>
            自定义请求头
            <input
              value={请求头}
              disabled={接入中}
              onChange={(事件) => 设请求头(事件.target.value)}
              placeholder='例如 {"X-Api-Key":"…"}'
            />
          </label>
        </div>
      ) : null}

      {错误 ? (
        <div className="x-资源提示" data-态="错" role="alert">
          {错误}
        </div>
      ) : null}

      <div className="x-网站导入动作">
        <button
          type="button"
          className="x-内库添加"
          disabled={接入中 || !网址.trim()}
          onClick={() => void 接入()}
        >
          {接入中 ? '正在校验并接入…' : `添加${规则.名称}`}
        </button>
      </div>
    </div>
  )
}
