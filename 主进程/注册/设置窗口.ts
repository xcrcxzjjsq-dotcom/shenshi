/**
 * 设置窗口 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 关闭设置窗口, 广播设置变更, 打开设置窗口 } from '../设置窗口'
import { 获取主窗口 } from '../基础/事件总线'
import type { 注册器 } from './基础'

export function 注册设置窗口通道(注册通道: 注册器): void {
注册通道('设置窗口:打开', (_事件, 选项?: { 页?: string; 模型id?: string }) => {
    打开设置窗口(选项)
    return { ok: true }
  })

  注册通道('设置窗口:关闭', () => {
    关闭设置窗口()
  })

  注册通道('设置窗口:广播', () => {
    广播设置变更()
  })

  注册通道('设置窗口:去主页面', async (_事件, 页: string) => {
    const 原始 = String(页 || '')
    const [页名, 子页名] = 原始.split(':')
    const 面映射: Record<string, string> = {
      对话: '对话',
      任务: '工作台',
      工作台: '工作台',
      能力: '能力',
      知识: '知识库',
      知识库: '知识库',
      资料库: '知识库',
      成长: '知识库',
      编码: '编码',
      专家团: '专家团',
      浏览器: '浏览器'
    }
    const 目标面 = 面映射[页名] || '对话'
    const 子页别名: Record<string, string> = { 知识: '文档', 知识库: '文档', 资料库: '产物', 成长: '待办' }
    const 子页 = 子页别名[子页名] || (页名 === '成长' ? '待办' : 页名 === '资料库' ? '产物' : 页名 === '知识' || 页名 === '知识库' ? '文档' : '')
    const 主 = 获取主窗口()
    if (!主 || 主.isDestroyed()) return false
    if (主.isMinimized()) 主.restore()
    主.show()
    主.focus()
    // 页面名/子页来自渲染进程：JSON.stringify 后再转义反引号与 ${，避免拼进脚本时被解析
    const 安全脚本字符串 = (值: string) => JSON.stringify(值).replace(/`/g, '\\`').replace(/\${/g, '\\${')
    return await 主.webContents
      .executeJavaScript(
        `(async()=>{
          const 面=${安全脚本字符串(目标面)};
          const 子=${安全脚本字符串(子页 || '')};
          let 按钮=document.querySelector('.x-导航按钮[data-面="'+面+'"]');
          if(!按钮&&面==='浏览器') 按钮=[...document.querySelectorAll('.x-导航按钮')].find((b)=>(b.textContent||'').trim()==='浏览器');
          if(!按钮) return false;
          按钮.click();
          if(面==='知识库'&&子){
            await new Promise((好)=>setTimeout(好,120));
            const 签=document.querySelector('[data-知识库签="'+子+'"]');
            签?.click();
          }
          if(面==='能力'&&子){
            await new Promise((好)=>setTimeout(好,120));
            const 签=document.querySelector('[data-能力签="'+子+'"]');
            签?.click();
          }
          return true;
        })()`,
        true
      )
      .catch(() => false)
  })
}
