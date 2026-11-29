import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('桌宠', {
  打开聊天: () => ipcRenderer.send('桌宠:打开聊天'),
  打开设置: () => ipcRenderer.send('桌宠:打开设置'),
  取状态: () => ipcRenderer.invoke('桌宠:取状态'),
  拖动: (dx: number, dy: number) => ipcRenderer.send('桌宠:拖动', dx, dy)
})
