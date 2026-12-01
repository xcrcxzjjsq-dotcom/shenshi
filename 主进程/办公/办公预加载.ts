import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('神识办公', {
  提问: (文件: string, 问题: string) => ipcRenderer.invoke('办公:提问', 文件, 问题) as Promise<string>,
  系统打开: (文件: string) => ipcRenderer.invoke('办公:系统打开', 文件) as Promise<string>
})
