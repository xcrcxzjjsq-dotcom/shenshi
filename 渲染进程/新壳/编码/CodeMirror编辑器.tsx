import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  hoverTooltip,
  keymap,
  lineNumbers,
  rectangularSelection,
  type Tooltip
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { lintGutter, lintKeymap, linter, type Diagnostic } from '@codemirror/lint'
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from '@codemirror/language'
import type { 编码补全项, 编码诊断项 } from '../../../共享/符号图'
import { 取语言扩展 } from './语言扩展'

export interface 编辑器光标 {
  行: number
  列: number
}

export interface 编辑器控制 {
  聚焦: () => void
  取光标: () => 编辑器光标
  设光标: (行: number, 列: number) => void
  插入文本: (文本: string) => void
  滚动到行: (行: number) => void
}

export interface CodeMirror编辑器属性 {
  值: string
  路径: string
  只读?: boolean
  onChange: (值: string) => void
  on保存?: () => void
  on定义?: (位置: 编辑器光标) => void
   on引用?: (位置: 编辑器光标) => void
  on重命名?: (位置: 编辑器光标) => void
  补全源?: (路径: string, 行: number, 列: number, 前缀: string) => Promise<编码补全项[]>
  诊断源?: (路径: string) => Promise<编码诊断项[]>
  悬停源?: (路径: string, 行: number, 列: number) => Promise<string>
}

type 回调集合 = Pick<
  CodeMirror编辑器属性,
  'onChange' | 'on保存' | 'on定义' | 'on引用' | 'on重命名' | '补全源' | '诊断源' | '悬停源'
>

function 行列到偏移(状态: EditorState, 行: number, 列: number): number {
  const 行号 = Math.max(1, Math.min(状态.doc.lines, Math.floor(行) || 1))
  const 行对象 = 状态.doc.line(行号)
  return Math.min(行对象.to, 行对象.from + Math.max(0, Math.floor(列) - 1))
}

function 偏移到行列(状态: EditorState, 偏移: number): 编辑器光标 {
  const 位置 = Math.max(0, Math.min(状态.doc.length, 偏移))
  const 行对象 = 状态.doc.lineAt(位置)
  return { 行: 行对象.number, 列: 位置 - 行对象.from + 1 }
}

function 诊断严重度(严重度: 编码诊断项['严重度']): Diagnostic['severity'] {
  if (严重度 === '错误') return 'error'
  if (严重度 === '警告') return 'warning'
  return 'info'
}

/**
 * CodeMirror 6 编辑器壳。
 *
 * 文档事实仍在 React 的草稿里；CodeMirror 负责渲染、选择、撤销和键盘交互。
 * 外部只在“切文件 / 还原 / 外部替换”时 dispatch，用户输入只回写 onChange，
 * 避免受控 textarea 常见的反向覆盖和光标跳动。
 */
export const CodeMirror编辑器 = forwardRef<编辑器控制, CodeMirror编辑器属性>(function CodeMirror编辑器(
  属性,
  ref
) {
  const 容器引用 = useRef<HTMLDivElement | null>(null)
  const 视图引用 = useRef<EditorView | null>(null)
  const 路径引用 = useRef(属性.路径)
  const 回调引用 = useRef<回调集合>(属性)
  const 状态缓存 = useRef(new Map<string, EditorState>())
  const 补全请求号 = useRef(0)
  const 只读仓 = useRef(new Compartment()).current

  回调引用.current = 属性

  function 建扩展(路径: string): Extension[] {
    return [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentUnit.of('  '),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ override: [补全源, 本地词补全] }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      lintGutter(),
      linter(诊断源, { delay: 800 }),
      hoverTooltip(悬停源),
      只读仓.of([EditorState.readOnly.of(Boolean(属性.只读)), EditorView.editable.of(!属性.只读)]),
      取语言扩展(路径),
      EditorView.contentAttributes.of({ 'aria-label': `编辑 ${路径}` }),
      EditorView.theme({
        '&': { height: '100%' },
        '.cm-scroller': {
          fontFamily: 'var(--x-字族等宽)',
          fontSize: '13px',
          lineHeight: '1.5'
        },
        '.cm-content': { padding: '12px 0' },
        '.cm-line': { padding: '0 12px' }
      }),
      EditorView.updateListener.of((更新) => {
        if (更新.docChanged) 回调引用.current.onChange(更新.state.doc.toString())
      }),
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            回调引用.current.on保存?.()
            return true
          }
        },
        {
          key: 'F12',
          preventDefault: true,
          run: (视图) => {
            回调引用.current.on定义?.(偏移到行列(视图.state, 视图.state.selection.main.head))
            return true
          }
        },
        {
          key: 'Shift-F12',
          preventDefault: true,
          run: (视图) => {
            回调引用.current.on引用?.(偏移到行列(视图.state, 视图.state.selection.main.head))
            return true
          }
        },
        {
          key: 'F2',
          preventDefault: true,
          run: (视图) => {
            回调引用.current.on重命名?.(偏移到行列(视图.state, 视图.state.selection.main.head))
            return true
          }
        },
        indentWithTab
      ]),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, ...lintKeymap])
    ]
  }

  async function 补全源(上下文: CompletionContext): Promise<CompletionResult | null> {
    const 词 = 上下文.matchBefore(/[\p{L}_$][\p{L}\p{N}_$]*/u)
    if (!词 && !上下文.explicit) return null
    const 位置 = 偏移到行列(上下文.state, 上下文.pos)
    const 请求号 = ++补全请求号.current
    try {
      const 项 = await 回调引用.current.补全源?.(路径引用.current, 位置.行, 位置.列, 词?.text || '')
      if (请求号 !== 补全请求号.current || !项?.length) return null
      const 选项: Completion[] = 项.map((候选) => ({
        label: 候选.名称,
        detail: 候选.种类,
        info: 候选.详情,
        apply: 候选.插入文本 || 候选.名称,
        type: 候选.种类
      }))
      return {
        from: 词?.from ?? 上下文.pos,
        options: 选项,
        validFor: /^[\p{L}\p{N}_$]*$/u
      }
    } catch {
      return null
    }
  }

  /** 语义服务不可用或草稿尚未落盘时，至少给当前文档里的标识符补全，不让输入框“毫无反应”。 */
  function 本地词补全(上下文: CompletionContext): CompletionResult | null {
    const 词 = 上下文.matchBefore(/[\p{L}_$][\p{L}\p{N}_$]*/u)
    if (!词) return null
    const 前缀 = 词.text
    const 名称 = new Set<string>()
    for (const 匹配 of 上下文.state.doc.toString().matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)) {
      const 值 = 匹配[0]
      if (值.length <= 80 && (!前缀 || 值.startsWith(前缀))) 名称.add(值)
      if (名称.size >= 200) break
    }
    if (!名称.size) return null
    return {
      from: 词.from,
      options: [...名称].slice(0, 100).map((值) => ({ label: 值, type: '文本' })),
      validFor: /^[\p{L}\p{N}_$]*$/u
    }
  }

  async function 诊断源(视图: EditorView): Promise<Diagnostic[]> {
    try {
      const 项 = await 回调引用.current.诊断源?.(路径引用.current)
      if (!项?.length) return []
      const 状态 = 视图.state
      return 项
        .filter((诊断) => Number.isFinite(诊断.行) && Number.isFinite(诊断.列))
        .slice(0, 300)
        .map((诊断) => {
          const 起点 = 行列到偏移(状态, 诊断.行, 诊断.列)
          const 行对象 = 状态.doc.lineAt(起点)
          const 终点 = Math.min(行对象.to, 起点 + 1)
          return {
            from: 起点,
            to: 终点,
            severity: 诊断严重度(诊断.严重度),
            message: 诊断.消息,
            source: 诊断.来源 === 'LSP' ? `LSP${诊断.代码 || ''}` : 诊断.代码 ? `TS${诊断.代码}` : '神识'
          }
        })
    } catch {
      return []
    }
  }

  async function 悬停源(视图: EditorView, 位置: number): Promise<Tooltip | null> {
    const 行列 = 偏移到行列(视图.state, 位置)
    try {
      const 内容 = await 回调引用.current.悬停源?.(路径引用.current, 行列.行, 行列.列)
      if (!内容) return null
      return {
        pos: 位置,
        end: 位置,
        create: () => {
          const 元素 = document.createElement('div')
          元素.className = 'x-编码悬停卡'
          元素.textContent = 内容
          return { dom: 元素 }
        }
      }
    } catch {
      return null
    }
  }

  useEffect(() => {
    if (!容器引用.current) return
    const 初始状态 = EditorState.create({
      doc: 属性.值,
      extensions: 建扩展(属性.路径)
    })
    const 视图 = new EditorView({ state: 初始状态, parent: 容器引用.current })
    视图引用.current = 视图
    状态缓存.current.set(属性.路径, 初始状态)
    return () => {
      状态缓存.current.clear()
      视图.destroy()
      视图引用.current = null
    }
    // 编辑器实例只建一次；后续文件切换和只读变化通过 setState / dispatch 处理。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const 视图 = 视图引用.current
    if (!视图 || 路径引用.current === 属性.路径) return
    状态缓存.current.set(路径引用.current, 视图.state)
    路径引用.current = 属性.路径
    const 缓存状态 = 状态缓存.current.get(属性.路径)
    if (缓存状态) {
      视图.setState(缓存状态)
    } else {
      const 新状态 = EditorState.create({ doc: 属性.值, extensions: 建扩展(属性.路径) })
      状态缓存.current.set(属性.路径, 新状态)
      视图.setState(新状态)
    }
    视图.dispatch({
      effects: 只读仓.reconfigure([
        EditorState.readOnly.of(Boolean(属性.只读)),
        EditorView.editable.of(!属性.只读)
      ])
    })
    // 新建状态时已经带入当前只读配置；这里只处理缓存状态复用的情况。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.路径])

  useEffect(() => {
    const 视图 = 视图引用.current
    if (!视图) return
    const 当前 = 视图.state.doc.toString()
    if (当前 === 属性.值) return
    视图.dispatch({
      changes: { from: 0, to: 当前.length, insert: 属性.值 }
    })
  }, [属性.值])

  useEffect(() => {
    const 视图 = 视图引用.current
    if (!视图) return
    视图.dispatch({
      effects: 只读仓.reconfigure([
        EditorState.readOnly.of(Boolean(属性.只读)),
        EditorView.editable.of(!属性.只读)
      ])
    })
  }, [属性.只读, 只读仓])

  useImperativeHandle(
    ref,
    () => ({
      聚焦: () => 视图引用.current?.focus(),
      取光标: () => {
        const 视图 = 视图引用.current
        return 视图 ? 偏移到行列(视图.state, 视图.state.selection.main.head) : { 行: 1, 列: 1 }
      },
      设光标: (行, 列) => {
        const 视图 = 视图引用.current
        if (!视图) return
        const 位置 = 行列到偏移(视图.state, 行, 列)
        视图.dispatch({ selection: { anchor: 位置 } })
        视图.focus()
      },
      插入文本: (文本) => {
        const 视图 = 视图引用.current
        if (!视图) return
        const 头 = 视图.state.selection.main.head
        const 行对象 = 视图.state.doc.lineAt(头)
        const 前文 = 视图.state.sliceDoc(行对象.from, 头)
        const 词 = 前文.match(/[\p{L}_$][\p{L}\p{N}_$]*$/u)?.[0] || ''
        const 起点 = 头 - 词.length
        视图.dispatch({
          changes: { from: 起点, to: 头, insert: 文本 },
          selection: { anchor: 起点 + 文本.length }
        })
        视图.focus()
      },
      滚动到行: (行) => {
        const 视图 = 视图引用.current
        if (!视图) return
        const 位置 = 行列到偏移(视图.state, 行, 1)
        视图.dispatch({ effects: EditorView.scrollIntoView(位置, { y: 'center' }) })
      }
    }),
    []
  )

  return <div ref={容器引用} className="x-编码文本域 x-编码CodeMirror" />
})
