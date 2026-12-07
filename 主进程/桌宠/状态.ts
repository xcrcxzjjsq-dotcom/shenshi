/**
 * 桌面伙伴的状态与窗口。
 *
 * 窗口引用、状态值、形象资源都在这里，注册层只读；改状态走 设桌宠状态。
 */
import { BrowserWindow, app, screen } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export let 桌宠窗口: BrowserWindow | null = null

/** 桌面伙伴：可拖动、可点击进入聊天、显示任务状态与提示的悬浮伙伴 */
let 桌宠状态值 = '空闲'

let 桌宠提示值 = ''

let 桌宠缩放值 = 100

export let 桌宠形象值 = '默认'

const 伙伴形象表 = ['默认', '脑波团子', '鹿角持灯', '御剑萌娘', '画符萌娘']

/** 桌宠形象图片转成 data URL；缺失或失败时回退到默认「识」字球 */
export function 伙伴图数据(形象: string): string {
  if (!形象 || 形象 === '默认' || !伙伴形象表.includes(形象)) return ''
  try {
    const 文件 = path.join(app.getAppPath(), '资源', '桌宠', `${形象}.png`)
    if (!fs.existsSync(文件)) return ''
    return `data:image/png;base64,${fs.readFileSync(文件).toString('base64')}`
  } catch {
    return ''
  }
}

export function 桌宠窗口尺寸(缩放: number): { 宽: number; 高: number; 球: number } {
  const 比例 = Math.min(2, Math.max(0.6, (Number(缩放) || 100) / 100))
  const 球 = Math.round(96 * 比例)
  return { 宽: Math.max(200, Math.round(220 * 比例)), 高: Math.max(132, Math.round(158 * 比例)), 球 }
}

export function 应用桌宠窗口(开启: boolean, 缩放 = 100, 形象 = '默认'): void {
  if (!开启) {
    if (桌宠窗口 && !桌宠窗口.isDestroyed()) 桌宠窗口.close()
    桌宠窗口 = null
    return
  }
  桌宠缩放值 = Number(缩放) || 100
  桌宠形象值 = 形象 || '默认'
  const 尺寸 = 桌宠窗口尺寸(桌宠缩放值)
  const 形象已变 = 桌宠窗口 && !桌宠窗口.isDestroyed() && 桌宠窗口.getTitle() !== `桌宠-${桌宠形象值}`
  if (形象已变) {
    桌宠窗口?.close()
    桌宠窗口 = null
  }
  const 主屏 = screen.getPrimaryDisplay().workArea
  const 位置 = { x: 主屏.x + 主屏.width - 尺寸.宽 - 18, y: 主屏.y + 主屏.height - 尺寸.高 - 18 }
  if (桌宠窗口 && !桌宠窗口.isDestroyed()) {
    桌宠窗口.setSize(尺寸.宽, 尺寸.高)
    桌宠窗口.setPosition(位置.x, 位置.y)
    return
  }
  const 伙伴图 = 伙伴图数据(桌宠形象值)
  const 伙伴标记 = 伙伴图 ? ` data-图="是"` : ''
  const 伙伴体 = 伙伴图
    ? `<img class="pic" alt="" src="${伙伴图}" draggable="false">`
    : `<div class="logo">识</div><div class="hint">神识</div>`
  const 页面 = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;
      font-family:Segoe UI,Microsoft YaHei UI,sans-serif;user-select:none}
    .wrap{width:100%;height:100%;display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-end;padding:6px;gap:6px}
    .bubble{max-width:100%;background:rgba(255,255,255,.94);color:#18233a;border:1px solid rgba(24,35,58,.14);
      border-radius:12px;padding:6px 9px;font-size:12px;line-height:1.35;box-shadow:0 6px 18px rgba(18,32,58,.16);
      opacity:0;transform:translateY(4px);transition:.16s;pointer-events:none;max-height:58px;overflow:hidden}
    .bubble.show{opacity:1;transform:none}
    .bubble b{display:block;font-size:11px;color:#3457a8;font-weight:600;margin-bottom:1px}
    .pet{width:var(--ball);height:var(--ball);border-radius:50%;position:relative;display:flex;flex-direction:column;
      align-items:center;justify-content:center;background:radial-gradient(circle at 32% 24%,#5b8cff,#1f49b5 70%);
      color:#fff;border:1px solid rgba(255,255,255,.45);cursor:pointer;
      box-shadow:0 8px 22px rgba(20,40,90,.35),inset 0 1px 0 rgba(255,255,255,.25);transition:transform .12s}
    .pet[data-图="是"]{background:transparent;border:0;box-shadow:none}
    .pet .pic{width:100%;height:100%;object-fit:contain;display:block;
      filter:drop-shadow(0 6px 14px rgba(20,40,90,.3));transition:transform .16s}
    .pet:hover{transform:scale(1.04)}.pet:active{transform:scale(.97)}
    .logo{font-size:calc(var(--ball) * .42);font-weight:800;line-height:1;text-shadow:0 1px 2px rgba(0,0,0,.18)}
    .hint{font-size:calc(var(--ball) * .11);opacity:.75;margin-top:1px}
    .ring{position:absolute;inset:-3px;border-radius:50%;border:2px solid rgba(94,166,255,.7);opacity:0}
    .pet[data-图="是"] .ring{inset:-8px;border-color:rgba(120,170,255,.55)}
    .pet.busy .ring{opacity:1;animation:pulse 1.1s ease-in-out infinite}
    .pet.busy .logo{animation:bob 1.1s ease-in-out infinite}
    .pet.busy .pic{animation:bob 1.4s ease-in-out infinite}
    @keyframes pulse{0%,100%{transform:scale(1);opacity:.35}50%{transform:scale(1.06);opacity:.9}}
    @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
    .actions{display:flex;gap:5px;opacity:0;transition:.15s;pointer-events:none}
    .wrap:hover .actions{opacity:1;pointer-events:auto}
    .actions button{border:0;border-radius:8px;background:rgba(24,35,58,.88);color:#fff;font-size:11px;padding:4px 8px;cursor:pointer}
    .actions button:hover{background:#2c4f9e}
  </style></head><body><div class="wrap">
    <div class="bubble" id="bubble"><b id="title">神识</b><span id="text"></span></div>
    <div class="actions"><button id="chat">聊天</button><button id="settings">设置</button></div>
    <div class="pet" id="pet"${伙伴标记} style="--ball:${尺寸.球}px"><div class="ring"></div>${伙伴体}</div>
  </div><script>
    const pet=document.getElementById('pet'),bubble=document.getElementById('bubble'),text=document.getElementById('text');
    let 状态='',提示='',拖动=null;
    const 刷新=async()=>{try{const s=await window.桌宠.取状态(); 状态=s.状态||'空闲'; 提示=s.提示||'';
      const busy=/思考|生成|工作|连接/.test(状态); pet.classList.toggle('busy',busy);
      if(提示||busy){text.textContent=提示||状态;bubble.classList.add('show')}else bubble.classList.remove('show');
    }catch{}}
    刷新();setInterval(刷新,1400);
    document.getElementById('chat').onclick=()=>window.桌宠.打开聊天();
    document.getElementById('settings').onclick=()=>window.桌宠.打开设置();
    pet.addEventListener('pointerdown',e=>{拖动={x:e.screenX,y:e.screenY};pet.setPointerCapture(e.pointerId)});
    pet.addEventListener('pointermove',e=>{if(!拖动)return;const dx=e.screenX-拖动.x,dy=e.screenY-拖动.y;拖动=e.screenX,e.screenY;if(Math.abs(dx)+Math.abs(dy)>0)window.桌宠.拖动(dx,dy)});
    pet.addEventListener('pointerup',e=>{const 是拖动=拖动&&Math.abs(e.screenX-拖动.x)+Math.abs(e.screenY-拖动.y)>3;拖动=null;if(!是拖动)window.桌宠.打开聊天()});
    pet.addEventListener('dblclick',()=>window.桌宠.打开设置());
  </script></body></html>`
  桌宠窗口 = new BrowserWindow({
    width: 尺寸.宽,
    height: 尺寸.高,
    x: 位置.x,
    y: 位置.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', '桌宠预加载.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  桌宠窗口.setAlwaysOnTop(true, 'floating')
  桌宠窗口.setTitle(`桌宠-${桌宠形象值}`)
  桌宠窗口.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(页面)}`).catch(() => {})
  桌宠窗口.once('ready-to-show', () => 桌宠窗口?.showInactive())
  桌宠窗口.on('closed', () => { 桌宠窗口 = null })
}

// 桌宠窗口是 data:text/html 内联页，过不了 file:// 来源校验，
  // 所以按 webContents 精确放行——只认这一个页面，不认任何别的。
export const 是桌宠页 = (事件: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    Boolean(桌宠窗口 && !桌宠窗口.isDestroyed() && 事件.sender === 桌宠窗口.webContents)

/** 系统:桌宠状态 写入；桌宠窗口轮询读取 */
export function 设桌宠状态(状态: string, 提示 = ''): void {
  桌宠状态值 = String(状态 || '空闲')
  桌宠提示值 = String(提示 || '')
}

export function 取桌宠状态(): { 状态: string; 提示: string } {
  return { 状态: 桌宠状态值, 提示: 桌宠提示值 }
}
