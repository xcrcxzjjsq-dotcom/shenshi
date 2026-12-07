/**
 * 桌宠窗口专用 preload。
 *
 * 桌宠页是 data:text/html 内联页，不能复用主界面 preload；
 * 这里只暴露四个方法，页面之外拿不到任何主进程能力。
 */
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('桌宠', {
  取状态: () => ipcRenderer.invoke('桌宠:取状态'),
  打开聊天: () => ipcRenderer.send('桌宠:打开聊天'),
  打开设置: () => ipcRenderer.send('桌宠:打开设置'),
  拖动: (dx: number, dy: number) => ipcRenderer.send('桌宠:拖动', dx, dy)
})
