import { contextBridge, ipcRenderer } from 'electron'
import type { AgentRunSnapshot, AgentRunStopResult, AgentRun变化事件 } from '../共享/多智能体'
import type {
 神识接口,
  聊天事件,
  自改造事件,
  应用设置,
  附件内容,
  发送请求,
  导出格式,
  技能写入,
  专家个性写入,
  专家团写入,
  专家个性类型,
  连接器写入,
  连接器发信输入,
  连接器上传输入,
  连接器日历事件输入,
  应用信息,
  文件预览结果,
  任务保存产物结果,
  用量概览,
  提醒条目,
  任务运行记录,
  执行轨迹,
  任务统计,
  任务模板,
  任务域任务,
  工具卡片,
  工具评测结果,
  工具评测批次,
  操作结果,
  启动状态,
  自有网关状态,
  自有网关控制结果,
  自有网关同步结果,
  语音转写状态,
  语音合成结果,
  语音合成状态,
  模型组件概览,
  缓存信息,
  清除缓存结果,
  任务状态事件,
  市场本地化输入,
  内置网页状态,
  浏览器控制台项,
  浏览器网络项,
  浏览器本地服务,
  浏览器元素信息,
  工作区运行时快照,
  工作区运行时变化事件,
  工作区运行时键,
  停止工作区运行时结果,
  启动工作区运行时结果,
  编码Shell会话
} from '../共享/类型'
import type { 推荐反馈输入 } from '../共享/跟进推荐'
import type { 用户确认请求 } from '../共享/安全'

function 订阅<T>(频道: string, 回调: (数据: T) => void): () => void {
  const 监听 = (_事件: unknown, 数据: T) => 回调(数据)
  ipcRenderer.on(频道, 监听 as (事件: Electron.IpcRendererEvent, ...参数: unknown[]) => void)
  return () => {
    ipcRenderer.off(频道, 监听 as (事件: Electron.IpcRendererEvent, ...参数: unknown[]) => void)
  }
}

const 接口: 神识接口 = {
  版本: {
    最近: (条数?: number) => ipcRenderer.invoke('版本:最近', 条数),
    回到改动前: (序号: number) => ipcRenderer.invoke('版本:回到改动前', 序号),
    回到时间点: (序号: number) => ipcRenderer.invoke('版本:回到时间点', 序号),
    打开目录: () => ipcRenderer.invoke('版本:打开目录') as Promise<boolean>
  },
  审计: {
    统计: () => ipcRenderer.invoke('审计:统计'),
    最近: (条数?: number) => ipcRenderer.invoke('审计:最近', 条数),
    校验: () => ipcRenderer.invoke('审计:校验'),
    打开目录: () => ipcRenderer.invoke('审计:打开目录') as Promise<boolean>
  },
  用户确认: {
    答复: (id: string, 答复: import('../共享/安全').用户确认答复) =>
      ipcRenderer.invoke('用户确认:答复', id, 答复) as Promise<void>
  },
  设置: {
    读取: () => ipcRenderer.invoke('设置:读取') as Promise<应用设置>,
    保存: (部分: Partial<应用设置>) => ipcRenderer.invoke('设置:保存', 部分) as Promise<应用设置>,
    清除密钥: (键: 'apiKey' | 'searchApiKey' | '图像ApiKey' | '视频ApiKey') =>
      ipcRenderer.invoke('设置:清除密钥', 键) as Promise<应用设置>,
    选择工作目录: () => ipcRenderer.invoke('设置:选择工作目录') as Promise<string | null>,
    测试连接: (部分: Partial<应用设置>) => ipcRenderer.invoke('设置:测试连接', 部分),
    拉取模型: (部分: Partial<应用设置>) => ipcRenderer.invoke('设置:拉取模型', 部分),
    测试搜索: (部分: Partial<应用设置>) => ipcRenderer.invoke('设置:测试搜索', 部分),
    默认值: () => ipcRenderer.invoke('设置:默认') as Promise<应用设置>
  },
  快捷键: {
    状态: () => ipcRenderer.invoke('快捷键:状态')
  },
  MCP: {
    状态: () => ipcRenderer.invoke('MCP:状态'),
    重载: () => ipcRenderer.invoke('MCP:重载'),
    连接日志: () => ipcRenderer.invoke('MCP:连接日志'),
    清空连接日志: () => ipcRenderer.invoke('MCP:清空连接日志')
  },
  会话: {
    列表: () => ipcRenderer.invoke('会话:列表'),
    待你处理: () =>
      ipcRenderer.invoke('会话:待你处理') as Promise<import('../共享/类型').待你处理项[]>,
    新建: (标题?: string, 项目id?: string) => ipcRenderer.invoke('会话:新建', 标题, 项目id),
    重命名: (id: string, 标题: string) => ipcRenderer.invoke('会话:重命名', id, 标题) as Promise<void>,
    删除: (id: string) => ipcRenderer.invoke('会话:删除', id) as Promise<void>,
    删除多个: (ids: string[]) => ipcRenderer.invoke('会话:删除多个', ids) as Promise<void>,
    归档: (id: string, 归档: boolean) => ipcRenderer.invoke('会话:归档', id, 归档) as Promise<void>,
    设置标签: (id: string, 标签: string) => ipcRenderer.invoke('会话:设置标签', id, 标签) as Promise<void>,
    置顶: (id: string, 置顶: boolean) => ipcRenderer.invoke('会话:置顶', id, 置顶) as Promise<void>,
    搜索: (关键词: string) => ipcRenderer.invoke('会话:搜索', 关键词),
    请求打开: (id: string) => ipcRenderer.invoke('会话:请求打开', id) as Promise<boolean>,
    移到项目: (id: string, 项目id: string) => ipcRenderer.invoke('会话:移到项目', id, 项目id) as Promise<void>,
    分叉: (id: string, 消息id: string) =>
      ipcRenderer.invoke('会话:分叉', id, 消息id) as Promise<{
        ok: boolean
        会话id?: string
        复制条数?: number
        message?: string
      }>,
    分叉步骤: (id: string, 运行id: string, 步骤id: string) =>
      ipcRenderer.invoke('会话:分叉步骤', id, 运行id, 步骤id) as Promise<{
        ok: boolean
        会话id?: string
        复制条数?: number
        message?: string
      }>
  },
  项目: {
    列表: () => ipcRenderer.invoke('项目:列表'),
    新建: (名称?: string, 文件夹?: string, 选项?: { color?: string; icon?: string; index?: boolean }) =>
      ipcRenderer.invoke('项目:新建', 名称, 文件夹, 选项),
    重命名: (id: string, 名称: string) => ipcRenderer.invoke('项目:重命名', id, 名称) as Promise<void>,
    删除: (id: string) => ipcRenderer.invoke('项目:删除', id) as Promise<void>
  },
  消息: {
    列表: (会话id: string, 最近条数?: number) => ipcRenderer.invoke('消息:列表', 会话id, 最近条数),
    总数: (会话id: string) => ipcRenderer.invoke('消息:总数', 会话id) as Promise<number>
  },
  交互: {
    解析: (文本: string) => ipcRenderer.invoke('交互:解析', 文本),
    复制文本: (文本: string) => ipcRenderer.invoke('交互:复制文本', 文本) as Promise<void>
  },
  跟进推荐: {
    获取: (会话id: string, 刷新轮次?: number) => ipcRenderer.invoke('跟进推荐:获取', 会话id, 刷新轮次),
    反馈: (输入: 推荐反馈输入) => ipcRenderer.invoke('跟进推荐:反馈', 输入),
    统计: () => ipcRenderer.invoke('跟进推荐:统计')
  },
  提示词: {
    增强: (文本: string) => ipcRenderer.invoke('提示词:增强', 文本),
    读取核心: () => ipcRenderer.invoke('提示词:读取核心') as Promise<string>,
    保存核心: (文本: string) => ipcRenderer.invoke('提示词:保存核心', 文本) as Promise<操作结果>,
    重置核心: () => ipcRenderer.invoke('提示词:重置核心') as Promise<操作结果>,
    预览: () => ipcRenderer.invoke('提示词:预览') as Promise<{ 核心: string; 完整: string }>
  },
  浮窗: {
    打开: (会话id: string) => ipcRenderer.invoke('浮窗:打开', 会话id),
    切换: (会话id: string) => ipcRenderer.invoke('浮窗:切换', 会话id),
    关闭: () => ipcRenderer.invoke('浮窗:关闭'),
    最小化: () => ipcRenderer.invoke('浮窗:最小化'),
    置顶: (值: boolean) => ipcRenderer.invoke('浮窗:置顶', 值),
    状态: () => ipcRenderer.invoke('浮窗:状态'),
    打开主窗口: () => ipcRenderer.invoke('浮窗:打开主窗口'),
    页面: (面: string) => ipcRenderer.invoke('浮窗:页面', 面)
  },
  聊天: {
    发送: (请求: 发送请求) => ipcRenderer.invoke('聊天:发送', 请求),
    重新生成: (会话id: string) => ipcRenderer.invoke('聊天:重新生成', 会话id),
    编辑重发: (会话id: string, 消息id: string, 新内容: string) =>
      ipcRenderer.invoke('聊天:编辑重发', 会话id, 消息id, 新内容),
    撤回本轮: (会话id: string, 消息id: string) =>
      ipcRenderer.invoke('聊天:撤回本轮', 会话id, 消息id),
    删除消息: (会话id: string, 消息id: string) =>
      ipcRenderer.invoke('聊天:删除消息', 会话id, 消息id) as Promise<import('../共享/类型').操作结果>,
    停止: (会话id: string) => ipcRenderer.invoke('聊天:停止', 会话id) as Promise<void>,
    是否生成中: (会话id: string) => ipcRenderer.invoke('聊天:是否生成中', 会话id) as Promise<boolean>
  },
  队列: {
    状态: () => ipcRenderer.invoke('队列:状态') as Promise<import('../共享/类型').对话队列状态>,
    恢复: () => ipcRenderer.invoke('队列:恢复') as Promise<import('../共享/类型').对话队列恢复结果>,
    取消: (会话id: string) => ipcRenderer.invoke('队列:取消', 会话id) as Promise<操作结果>
  },
  用量: {
    概览: () => ipcRenderer.invoke('用量:概览') as Promise<用量概览>
  },
  模型中枢: {
    概览: (强制?: boolean) => ipcRenderer.invoke('模型中枢:概览', Boolean(强制)),
    发现: () => ipcRenderer.invoke('模型中枢:发现'),
    组件概览: () => ipcRenderer.invoke('模型中枢:组件概览') as Promise<模型组件概览>,
    下载组件: (id: string) => ipcRenderer.invoke('模型中枢:下载组件', id) as Promise<操作结果>,
    删除组件: (id: string) => ipcRenderer.invoke('模型中枢:删除组件', id) as Promise<操作结果>,
    保存供应商: (输入) => ipcRenderer.invoke('模型中枢:保存供应商', 输入),
    删除供应商: (id: string) => ipcRenderer.invoke('模型中枢:删除供应商', id),
    凭据列表: (供应商id: string) => ipcRenderer.invoke('模型中枢:凭据列表', 供应商id),
    保存凭据: (输入) => ipcRenderer.invoke('模型中枢:保存凭据', 输入),
    切换凭据: (供应商id: string, 凭据id: string) => ipcRenderer.invoke('模型中枢:切换凭据', 供应商id, 凭据id),
    删除凭据: (供应商id: string, 凭据id: string) => ipcRenderer.invoke('模型中枢:删除凭据', 供应商id, 凭据id),
    拉取供应商模型: (供应商id: string) => ipcRenderer.invoke('模型中枢:拉取供应商模型', 供应商id),
    保存模型: (输入) => ipcRenderer.invoke('模型中枢:保存模型', 输入),
    删除模型: (id: string) => ipcRenderer.invoke('模型中枢:删除模型', id),
    设置启用: (id: string, 启用: boolean) => ipcRenderer.invoke('模型中枢:设置启用', id, 启用),
    设为当前: (id: string) => ipcRenderer.invoke('模型中枢:设为当前', id),
    保存回退: (ids: string[]) => ipcRenderer.invoke('模型中枢:保存回退', ids),
    导入本地: (输入) => ipcRenderer.invoke('模型中枢:导入本地', 输入),
    登记目录: (目录: string, 设为当前?: boolean) => ipcRenderer.invoke('模型中枢:登记目录', 目录, 设为当前),
    检测: (id: string) => ipcRenderer.invoke('模型中枢:检测', id),
    一键设置: (部分) => ipcRenderer.invoke('模型中枢:一键设置', 部分),
    一键优化: (id?: string) => ipcRenderer.invoke('模型中枢:一键优化', id),
    体检: () => ipcRenderer.invoke('模型中枢:体检'),
    诊断包: () => ipcRenderer.invoke('模型中枢:诊断包'),
    启动本地: () => ipcRenderer.invoke('模型中枢:启动本地'),
    停止本地: () => ipcRenderer.invoke('模型中枢:停止本地'),
    设置可执行: (路径: string) => ipcRenderer.invoke('模型中枢:设置可执行', 路径),
    选择模型文件: () => ipcRenderer.invoke('模型中枢:选择模型文件'),
    选择目录: (指定?: string) => ipcRenderer.invoke('模型中枢:选择目录', 指定),
    选择可执行: () => ipcRenderer.invoke('模型中枢:选择可执行'),
    打开模型目录: (目录?: string) => ipcRenderer.invoke('模型中枢:打开模型目录', 目录)
  },
  启动: {
    状态: () => ipcRenderer.invoke('启动:状态') as Promise<启动状态>
  },
  自有网关: {
    状态: () => ipcRenderer.invoke('自有网关:状态') as Promise<自有网关状态>,
    启动: () => ipcRenderer.invoke('自有网关:启动') as Promise<自有网关状态>,
    停止: () => ipcRenderer.invoke('自有网关:停止') as Promise<自有网关状态>,
    同步: () => ipcRenderer.invoke('自有网关:同步') as Promise<自有网关同步结果>,
    读取: (路径: string) =>
      ipcRenderer.invoke('自有网关:读取', 路径) as Promise<自有网关控制结果>,
    写入: (路径: string, 方法: string, 内容: unknown) =>
      ipcRenderer.invoke('自有网关:写入', 路径, 方法, 内容) as Promise<自有网关控制结果>
  },
  提醒: {
    列表: () => ipcRenderer.invoke('提醒:列表'),
    新增: (标题: string, 备注: string, 到期: number) =>
      ipcRenderer.invoke('提醒:新增', 标题, 备注, 到期),
    完成: (id: number) => ipcRenderer.invoke('提醒:完成', id),
    删除: (id: number) => ipcRenderer.invoke('提醒:删除', id)
  },
  认知: {
    合同: (runId: string) => ipcRenderer.invoke('认知:合同', runId),
    生成合同: (目标: string, 说明?: string) => ipcRenderer.invoke('认知:生成合同', 目标, 说明),
    概览: () => ipcRenderer.invoke('认知:概览'),
    驾驶舱: (上限?: number) => ipcRenderer.invoke('认知:驾驶舱', 上限),
    任务详情: (runId: string) => ipcRenderer.invoke('认知:任务详情', runId),
    重新验证: (runId: string, 回答?: string) => ipcRenderer.invoke('认知:重新验证', runId, 回答),
    技能列表: () => ipcRenderer.invoke('认知:技能列表'),
    技能: (id: string) => ipcRenderer.invoke('认知:技能', id),
    教训列表: () => ipcRenderer.invoke('认知:教训列表'),
    编译技能: (runId: string) => ipcRenderer.invoke('认知:编译技能', runId),
    评估技能: (id: string) => ipcRenderer.invoke('认知:评估技能', id),
    影子验证: (id: string) => ipcRenderer.invoke('认知:影子验证', id),
    加模型总结: (id: string) => ipcRenderer.invoke('认知:加模型总结', id),
    加分支: (id: string, 条件: unknown, 目标步骤?: string) => ipcRenderer.invoke('认知:加分支', id, 条件, 目标步骤),
    设技能状态: (id: string, 状态: string, 人工放行?: boolean) => ipcRenderer.invoke('认知:设技能状态', id, 状态, Boolean(人工放行)),
    删除技能: (id: string) => ipcRenderer.invoke('认知:删除技能', id) as Promise<void>,
    运行技能: (id: string, 输入?: string) => ipcRenderer.invoke('认知:运行技能', id, 输入),
    记忆列表: (上限?: number) => ipcRenderer.invoke('认知:记忆列表', 上限),
    新增记忆: (输入: unknown) => ipcRenderer.invoke('认知:新增记忆', 输入),
    停用记忆: (id: string, 停用?: boolean) => ipcRenderer.invoke('认知:停用记忆', id, 停用) as Promise<boolean>,
    删除记忆: (id: string) => ipcRenderer.invoke('认知:删除记忆', id) as Promise<boolean>
  },
  任务: {
    列表: (上限?: number) => ipcRenderer.invoke('任务:列表', 上限),
    产物总览: (上限?: number) => ipcRenderer.invoke('任务:产物总览', 上限),
    取工作区: (会话id: string) => ipcRenderer.invoke('任务:取工作区', 会话id),
    设工作区: (会话id: string, 目录: string) => ipcRenderer.invoke('任务:设工作区', 会话id, 目录),
    选工作区: (会话id: string) => ipcRenderer.invoke('任务:选工作区', 会话id),
    取执行模式: (会话id: string) => ipcRenderer.invoke('任务:取执行模式', 会话id),
    设执行模式: (会话id: string, 模式: string) => ipcRenderer.invoke('任务:设执行模式', 会话id, 模式),
    取工作模式: (会话id: string) => ipcRenderer.invoke('任务:取工作模式', 会话id),
    设工作模式: (会话id: string, 模式: string) => ipcRenderer.invoke('任务:设工作模式', 会话id, 模式),
    工作区文件: (会话id: string) => ipcRenderer.invoke('任务:工作区文件', 会话id),
    工作区树: (会话id: string, 根目录: string, 相对路径?: string) =>
      ipcRenderer.invoke('任务:工作区树', 会话id, 根目录, 相对路径),
    新建工作区条目: (会话id: string, 根目录: string, 相对路径: string, 目录: boolean) =>
      ipcRenderer.invoke('任务:新建工作区条目', 会话id, 根目录, 相对路径, 目录),
    重命名工作区条目: (会话id: string, 根目录: string, 相对路径: string, 新名称: string) =>
      ipcRenderer.invoke('任务:重命名工作区条目', 会话id, 根目录, 相对路径, 新名称),
    删除工作区条目: (会话id: string, 根目录: string, 相对路径: string, 递归: boolean) =>
      ipcRenderer.invoke('任务:删除工作区条目', 会话id, 根目录, 相对路径, 递归),
    终端启动: (会话id: string, 根目录: string) => ipcRenderer.invoke('任务:终端启动', 会话id, 根目录),
    终端执行: (id: string, 命令: string, 超时毫秒?: number) =>
      ipcRenderer.invoke('任务:终端执行', id, 命令, 超时毫秒),
    终端关闭: (id: string) => ipcRenderer.invoke('任务:终端关闭', id) as Promise<操作结果>,
    终端会话: () => ipcRenderer.invoke('任务:终端会话'),
    终端输出: (回调: (事件: { id: string; 文本: string }) => void) =>
      订阅<{ id: string; 文本: string }>('任务:终端输出', 回调),
    工作区变更: (会话id: string) => ipcRenderer.invoke('任务:工作区变更', 会话id),
    保存到工作空间: (会话id: string, 目录: string) =>
      ipcRenderer.invoke('任务:保存到工作空间', 会话id, 目录) as Promise<任务保存产物结果>,
    回滚工作区: (会话id: string) => ipcRenderer.invoke('任务:回滚工作区', 会话id),
    回滚工作区文件: (会话id: string, 相对路径: string) => ipcRenderer.invoke('任务:回滚工作区文件', 会话id, 相对路径),
    拒绝工作区变更块: (会话id: string, 相对路径: string, 块序号们: number[], 期望后哈希?: string) =>
      ipcRenderer.invoke('任务:拒绝工作区变更块', 会话id, 相对路径, 块序号们, 期望后哈希),
    变更审阅记录: (会话id: string) => ipcRenderer.invoke('任务:变更审阅记录', 会话id),
    重做工作区变更块: (会话id: string, 记录id: string) =>
      ipcRenderer.invoke('任务:重做工作区变更块', 会话id, 记录id),
    按会话: (会话id: string, 上限?: number) => ipcRenderer.invoke('任务:按会话', 会话id, 上限),
    轨迹: (ids: string[]) => ipcRenderer.invoke('任务:轨迹', ids) as Promise<执行轨迹[]>,
    详情: (id: string) => ipcRenderer.invoke('任务:详情', id) as Promise<任务运行记录 | null>,
    统计: () => ipcRenderer.invoke('任务:统计') as Promise<任务统计>,
    模板: () => ipcRenderer.invoke('任务:模板') as Promise<任务模板[]>,
    删除: (id: string) => ipcRenderer.invoke('任务:删除', id) as Promise<void>,
    重试: (id: string) => ipcRenderer.invoke('任务:重试', id) as Promise<操作结果>,
    继续: (id: string) => ipcRenderer.invoke('任务:继续', id) as Promise<操作结果>,
    调用树: (id: string) => ipcRenderer.invoke('任务:调用树', id),
    Agent快照: (会话id?: string) => ipcRenderer.invoke('任务:Agent快照', 会话id) as Promise<AgentRunSnapshot>,
    Agent停止: (id: string) => ipcRenderer.invoke('任务:Agent停止', id) as Promise<AgentRunStopResult>,
    Agent变化: (回调: (事件: AgentRun变化事件) => void) =>
      订阅<AgentRun变化事件>('任务:Agent变化', 回调)
  },
  运行时: {
    快照: (根目录?: string) =>
      ipcRenderer.invoke('运行时:快照', 根目录) as Promise<工作区运行时快照>,
    停止: (键: 工作区运行时键, 根目录?: string, 当前终端?: 编码Shell会话 | null) =>
      ipcRenderer.invoke('运行时:停止', 键, 根目录, 当前终端) as Promise<停止工作区运行时结果>,
    启动: (键: 工作区运行时键, 根目录?: string, 地址?: string) =>
      ipcRenderer.invoke('运行时:启动', 键, 根目录, 地址) as Promise<启动工作区运行时结果>,
    订阅变化: (回调: (事件: 工作区运行时变化事件) => void) =>
      订阅<工作区运行时变化事件>('运行时:变化', 回调)
  },
  定时: {
    概览: () => ipcRenderer.invoke('定时:概览'),
    保存: (输入) => ipcRenderer.invoke('定时:保存', 输入),
    删除: (id: string) => ipcRenderer.invoke('定时:删除', id) as Promise<操作结果>,
    立即运行: (id: string) => ipcRenderer.invoke('定时:立即运行', id),
    运行记录: (id: string, 上限?: number) => ipcRenderer.invoke('定时:运行记录', id, 上限),
    同步: (id?: string) => ipcRenderer.invoke('定时:同步', id),
    启动常驻: () => ipcRenderer.invoke('定时:启动常驻'),
    停止常驻: () => ipcRenderer.invoke('定时:停止常驻')
  },
  沙箱: {
    状态: () => ipcRenderer.invoke('沙箱:状态')
  },
  任务域: {
    列表: () => ipcRenderer.invoke('任务域:列表') as Promise<任务域任务[]>,
    领取: (id: string, 会话id: string) =>
      ipcRenderer.invoke('任务域:领取', id, 会话id) as Promise<任务域任务 | null>,
    完成: (id: string) => ipcRenderer.invoke('任务域:完成', id) as Promise<任务域任务 | null>,
    情报: () => ipcRenderer.invoke('任务域:情报'),
    采集情报: () => ipcRenderer.invoke('任务域:采集情报'),
    忽略情报: (id: string) => ipcRenderer.invoke('任务域:忽略情报', id) as Promise<void>,
    设置自动采集: (开启: boolean) => ipcRenderer.invoke('任务域:设置自动采集', 开启) as Promise<void>
  },
  工具: {
    清单: () => ipcRenderer.invoke('工具:清单') as Promise<工具卡片[]>,
    评测: (用例名?: string[]) => ipcRenderer.invoke('工具:评测', 用例名) as Promise<工具评测结果[]>,
    最近评测: () => ipcRenderer.invoke('工具:最近评测') as Promise<工具评测结果[]>,
    评测批次: (上限?: number) => ipcRenderer.invoke('工具:评测批次', 上限) as Promise<工具评测批次[]>
  },
  浏览器: {
    打开: (地址?: string, 边界?: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('浏览器:打开', 地址, 边界),
    设置边界: (边界: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('浏览器:设置边界', 边界) as Promise<void>,
    设可见: (可见: boolean) => ipcRenderer.invoke('浏览器:设可见', 可见) as Promise<void>,
    状态: () => ipcRenderer.invoke('浏览器:状态'),
    控制台: () => ipcRenderer.invoke('浏览器:控制台') as Promise<浏览器控制台项[]>,
    清空控制台: () => ipcRenderer.invoke('浏览器:清空控制台') as Promise<void>,
    订阅控制台: (回调: (消息们: 浏览器控制台项[]) => void) => {
      const 取消 = 订阅<浏览器控制台项[]>('浏览器:控制台变化', 回调)
      void ipcRenderer.invoke('浏览器:订阅控制台').catch(() => undefined)
      return () => {
        取消()
        void ipcRenderer.invoke('浏览器:取消控制台').catch(() => undefined)
      }
    },
    网络: () => ipcRenderer.invoke('浏览器:网络') as Promise<浏览器网络项[]>,
    清空网络: () => ipcRenderer.invoke('浏览器:清空网络') as Promise<void>,
    订阅网络: (回调: (项们: 浏览器网络项[]) => void) => {
      const 取消 = 订阅<浏览器网络项[]>('浏览器:网络变化', 回调)
      void ipcRenderer.invoke('浏览器:订阅网络').catch(() => undefined)
      return () => {
        取消()
        void ipcRenderer.invoke('浏览器:取消网络').catch(() => undefined)
      }
    },
    探测本地服务: () => ipcRenderer.invoke('浏览器:探测本地服务') as Promise<浏览器本地服务[]>,
    选择元素: () => ipcRenderer.invoke('浏览器:选择元素') as Promise<浏览器元素信息 | null>,
    取消选择元素: () => ipcRenderer.invoke('浏览器:取消选择元素') as Promise<void>,
    视图诊断: () => ipcRenderer.invoke('浏览器:视图诊断') as Promise<{
      宿主: boolean
      活动标签: string
      可见: boolean
      已挂载: boolean
      边界: { x: number; y: number; width: number; height: number } | null
      挂起: boolean
    }>,
    订阅状态: (回调: (状态: 内置网页状态) => void) => {
      const 取消 = 订阅<内置网页状态>('浏览器:状态变化', 回调)
      void ipcRenderer.invoke('浏览器:订阅状态').catch(() => undefined)
      return () => {
        取消()
        void ipcRenderer.invoke('浏览器:取消订阅').catch(() => undefined)
      }
    },
    后退: () => ipcRenderer.invoke('浏览器:后退') as Promise<void>,
    前进: () => ipcRenderer.invoke('浏览器:前进') as Promise<void>,
    刷新: () => ipcRenderer.invoke('浏览器:刷新') as Promise<void>,
    停止: () => ipcRenderer.invoke('浏览器:停止') as Promise<void>,
    关闭: () => ipcRenderer.invoke('浏览器:关闭') as Promise<void>,
    提取正文: () => ipcRenderer.invoke('浏览器:提取正文'),
    打开外部: () => ipcRenderer.invoke('浏览器:打开外部') as Promise<void>,
    新建标签: (地址?: string) => ipcRenderer.invoke('浏览器:新建标签', 地址),
    切换标签: (id: string) => ipcRenderer.invoke('浏览器:切换标签', id),
    关闭标签: (id?: string) => ipcRenderer.invoke('浏览器:关闭标签', id),
    挂起标签: (id: string) => ipcRenderer.invoke('浏览器:挂起标签', id),
    唤醒标签: (id: string) => ipcRenderer.invoke('浏览器:唤醒标签', id),
    关闭其他标签: (id: string) => ipcRenderer.invoke('浏览器:关闭其他标签', id),
    移动标签: (id: string, 目标序: number) => ipcRenderer.invoke('浏览器:移动标签', id, 目标序),
    设置标签: (id: string, 选项: { 固定?: boolean; 静音?: boolean; 分组?: string; 分组名?: string }) =>
      ipcRenderer.invoke('浏览器:设置标签', id, 选项),
    捕获缩略图: () => ipcRenderer.invoke('浏览器:捕获缩略图'),
    切换阅读模式: (开启: boolean) => ipcRenderer.invoke('浏览器:切换阅读模式', 开启),
    查找: (关键词: string) => ipcRenderer.invoke('浏览器:查找', 关键词),
    停止查找: () => ipcRenderer.invoke('浏览器:停止查找') as Promise<void>,
    设缩放: (倍数: number) => ipcRenderer.invoke('浏览器:设缩放', 倍数),
    打印: () => ipcRenderer.invoke('浏览器:打印') as Promise<void>,
    导出PDF: () => ipcRenderer.invoke('浏览器:导出PDF') as Promise<string>,
    历史: () => ipcRenderer.invoke('浏览器:历史'),
    清空历史: () => ipcRenderer.invoke('浏览器:清空历史') as Promise<void>,
    书签们: () => ipcRenderer.invoke('浏览器:书签'),
    加书签: () => ipcRenderer.invoke('浏览器:加书签'),
    删书签: (id: string) => ipcRenderer.invoke('浏览器:删书签', id),
    答复权限: (允许: boolean, 记住: boolean) =>
      ipcRenderer.invoke('浏览器:答复权限', 允许, 记住) as Promise<void>,
    权限们: () => ipcRenderer.invoke('浏览器:权限们'),
    撤销权限: (来源: string, 键?: string) => ipcRenderer.invoke('浏览器:撤销权限', 来源, 键),
    下载目录: () => ipcRenderer.invoke('浏览器:下载目录') as Promise<string>,
    选择下载目录: () => ipcRenderer.invoke('浏览器:选择下载目录') as Promise<string>,
    取消下载: (id: string) => ipcRenderer.invoke('浏览器:取消下载', id) as Promise<void>,
    打开下载位置: (id: string) => ipcRenderer.invoke('浏览器:打开下载位置', id) as Promise<void>,
    打开下载文件: (id: string) => ipcRenderer.invoke('浏览器:打开下载文件', id) as Promise<void>,
    清空下载: () => ipcRenderer.invoke('浏览器:清空下载') as Promise<void>
  },
  办公: {
    打开窗口: (路径: string) => ipcRenderer.invoke('办公:打开窗口', 路径) as Promise<void>,
    系统打开: (路径: string) => ipcRenderer.invoke('办公:系统打开', 路径) as Promise<string>
  },
  编码: {
    概览: () => ipcRenderer.invoke('编码:概览'),
    设目录: (目录: string) => ipcRenderer.invoke('编码:设目录', 目录),
    选择目录: () => ipcRenderer.invoke('编码:选择目录'),
    列目录: (相对路径: string) => ipcRenderer.invoke('编码:列目录', 相对路径),
    读取: (相对路径: string) => ipcRenderer.invoke('编码:读取', 相对路径),
    搜索: (关键词: string, 相对路径?: string, 上限?: number, 根目录?: string) => ipcRenderer.invoke('编码:搜索', 关键词, 相对路径, 上限, 根目录),
    保存: (相对路径: string, 内容: string, 修订: number) => ipcRenderer.invoke('编码:保存', 相对路径, 内容, 修订),
    新建: (相对路径: string, 内容: string) => ipcRenderer.invoke('编码:新建', 相对路径, 内容),
    移动: (原路径: string, 新路径: string, 修订?: number) => ipcRenderer.invoke('编码:移动', 原路径, 新路径, 修订),
    删除: (相对路径: string, 修订?: number) => ipcRenderer.invoke('编码:删除', 相对路径, 修订),
    批量移动: (路径们: string[], 目标目录: string) => ipcRenderer.invoke('编码:批量移动', 路径们, 目标目录),
    批量复制: (路径们: string[], 目标目录: string) => ipcRenderer.invoke('编码:批量复制', 路径们, 目标目录),
    批量删除: (路径们: string[]) => ipcRenderer.invoke('编码:批量删除', 路径们),
    启动Shell: () => ipcRenderer.invoke('编码:启动Shell'),
    启动交互Shell: () => ipcRenderer.invoke('编码:启动交互Shell') as Promise<import('../共享/类型').编码Shell会话>,
    写入Shell: (id: string, 数据: string) => ipcRenderer.invoke('编码:写入Shell', id, 数据),
    调整Shell: (id: string, 列: number, 行: number) => ipcRenderer.invoke('编码:调整Shell', id, 列, 行),
    执行Shell: (id: string, 命令: string) => ipcRenderer.invoke('编码:执行Shell', id, 命令),
    关闭Shell: (id: string) => ipcRenderer.invoke('编码:关闭Shell', id),
    最近变更: () => ipcRenderer.invoke('编码:最近变更'),
    撤回变更: () => ipcRenderer.invoke('编码:撤回变更'),
    Git状态: () => ipcRenderer.invoke('编码:Git状态'),
    Git差异: (相对路径: string) => ipcRenderer.invoke('编码:Git差异', 相对路径),
    Git历史: () => ipcRenderer.invoke('编码:Git历史'),
    Git提交: (哈希: string) => ipcRenderer.invoke('编码:Git提交', 哈希),
    Git分支列表: () => ipcRenderer.invoke('编码:Git分支列表'),
    Git暂存: (路径们: string[]) => ipcRenderer.invoke('编码:Git暂存', 路径们),
    Git取消暂存: (路径们: string[]) => ipcRenderer.invoke('编码:Git取消暂存', 路径们),
    Git提交变更: (消息: string) => ipcRenderer.invoke('编码:Git提交变更', 消息),
    Git切换分支: (分支: string) => ipcRenderer.invoke('编码:Git切换分支', 分支),
    Git冲突: () => ipcRenderer.invoke('编码:Git冲突') as Promise<import('../共享/类型').编码Git冲突结果>,
    Git冲突详情: (相对路径: string) =>
      ipcRenderer.invoke('编码:Git冲突详情', 相对路径) as Promise<import('../共享/类型').编码Git冲突详情>,
    Git解决冲突: (相对路径: string, 选择: '我方' | '对方' | '两者') =>
      ipcRenderer.invoke('编码:Git解决冲突', 相对路径, 选择) as Promise<import('../共享/类型').操作结果>,
    Git写入合并: (相对路径: string, 内容: string) =>
      ipcRenderer.invoke('编码:Git写入合并', 相对路径, 内容) as Promise<import('../共享/类型').操作结果>,
    Git继续合并: () => ipcRenderer.invoke('编码:Git继续合并') as Promise<import('../共享/类型').操作结果>,
    Git取消合并: () => ipcRenderer.invoke('编码:Git取消合并') as Promise<import('../共享/类型').操作结果>,
    语义跳转: (相对路径: string, 行: number, 列: number, 内容?: string) =>
      ipcRenderer.invoke('编码:语义跳转', 相对路径, 行, 列, 内容),
    语义补全: (相对路径: string, 行: number, 列: number, 触发字符?: string, 内容?: string) =>
      ipcRenderer.invoke('编码:语义补全', 相对路径, 行, 列, 触发字符, 内容) as Promise<import('../共享/符号图').编码补全结果>,
    语义诊断: (相对路径: string, 内容?: string) =>
      ipcRenderer.invoke('编码:语义诊断', 相对路径, 内容) as Promise<import('../共享/符号图').编码诊断结果>,
    语义悬停: (相对路径: string, 行: number, 列: number, 内容?: string) =>
      ipcRenderer.invoke('编码:语义悬停', 相对路径, 行, 列, 内容) as Promise<import('../共享/符号图').编码悬停结果>,
    LSP查询: (动作: '悬停' | '补全' | '定义' | '诊断', 相对路径: string, 行: number, 列: number, 内容?: string) =>
      ipcRenderer.invoke('编码:LSP查询', 动作, 相对路径, 行, 列, 内容) as Promise<import('../共享/符号图').编码LSP结果>,
    LSP状态: () => ipcRenderer.invoke('编码:LSP状态') as Promise<import('../共享/符号图').编码LSP状态[]>,
    运行时: () => ipcRenderer.invoke('编码:运行时') as Promise<import('../共享/类型').编码运行时状态>,
    停止运行时: () => ipcRenderer.invoke('编码:停止运行时') as Promise<操作结果>,
    LSP选择服务器: (扩展: string[], 语言?: string, 参数?: string[]) =>
      ipcRenderer.invoke('编码:LSP选择服务器', 扩展, 语言, 参数) as Promise<{ ok: boolean; message: string }>,
    LSP清除服务器: (扩展: string[]) =>
      ipcRenderer.invoke('编码:LSP清除服务器', 扩展) as Promise<{ ok: boolean; message: string }>,
    LSP重命名: (相对路径: string, 行: number, 列: number, 新名称: string) =>
      ipcRenderer.invoke('编码:LSP重命名', 相对路径, 行, 列, 新名称) as Promise<import('../共享/符号图').编码重命名结果>,
    语义重命名: (相对路径: string, 行: number, 列: number, 新名称: string) =>
      ipcRenderer.invoke('编码:语义重命名', 相对路径, 行, 列, 新名称) as Promise<import('../共享/符号图').编码重命名结果>,
    符号索引: (上限?: number) => ipcRenderer.invoke('编码:符号索引', 上限),
    符号引用: (名称: string) => ipcRenderer.invoke('编码:符号引用', 名称),
    测试映射: (路径们: string[]) => ipcRenderer.invoke('编码:测试映射', 路径们)
  },
  知识库: {
    列表: () => ipcRenderer.invoke('知识库:列表'),
    集合列表: () => ipcRenderer.invoke('知识库:集合列表'),
    统计: () => ipcRenderer.invoke('知识库:统计'),
    新建集合: (名称: string) => ipcRenderer.invoke('知识库:新建集合', 名称),
    设文档集合: (标题: string, 集合: string) => ipcRenderer.invoke('知识库:设文档集合', 标题, 集合),
    删除集合: (名称: string) => ipcRenderer.invoke('知识库:删除集合', 名称),
    添加: (标题: string, 来源: string, 全文: string, 集合?: string) =>
      ipcRenderer.invoke('知识库:添加', 标题, 来源, 全文, 集合),
    删除: (标题: string) => ipcRenderer.invoke('知识库:删除', 标题),
    清空: () => ipcRenderer.invoke('知识库:清空'),
    检索: (查询: string, 上限?: number, 集合?: string | string[]) => ipcRenderer.invoke('知识库:检索', 查询, 上限, 集合),
    文档片段: (标题: string, 上限?: number) => ipcRenderer.invoke('知识库:文档片段', 标题, 上限),
    嵌入状态: () => ipcRenderer.invoke('知识库:嵌入状态'),
    重排状态: () => ipcRenderer.invoke('知识库:重排状态'),
    生成摘要: (标题?: string) => ipcRenderer.invoke('知识库:生成摘要', 标题),
    设文档标签: (标题: string, 标签: string[]) => ipcRenderer.invoke('知识库:设置文档标签', 标题, 标签),
    连接器列表: () => ipcRenderer.invoke('知识库:连接器列表'),
    保存连接器: (输入: import('../共享/类型').知识连接器输入) => ipcRenderer.invoke('知识库:保存连接器', 输入),
    删除连接器: (id: string) => ipcRenderer.invoke('知识库:删除连接器', id),
    同步连接器: (id?: string) => ipcRenderer.invoke('知识库:同步连接器', id),
    订阅同步: (回调: (状态: import('../共享/类型').知识同步状态) => void) =>
      订阅<import('../共享/类型').知识同步状态>('知识库:同步状态', 回调),
    重建向量索引: () => ipcRenderer.invoke('知识库:重建向量索引'),
    重建概念索引: () => ipcRenderer.invoke('知识库:重建概念索引'),
    索引文件夹: (路径?: string) => ipcRenderer.invoke('知识库:索引文件夹', 路径),
    取消索引: () => ipcRenderer.invoke('知识库:取消索引'),
    进度: (回调: (状态: import('../共享/类型').索引进度) => void) => {
      const 监听 = (_事件: unknown, 状态: import('../共享/类型').索引进度) => 回调(状态)
      ipcRenderer.on('知识库:进度', 监听)
      return () => ipcRenderer.removeListener('知识库:进度', 监听)
    }
  },
  技能: {
    列表: () => ipcRenderer.invoke('技能:列表'),    读取: (file: string) => ipcRenderer.invoke('技能:读取', file),
    保存: (输入: 技能写入) => ipcRenderer.invoke('技能:保存', 输入),
    导入文件: () => ipcRenderer.invoke('技能:导入文件'),
    导入文件夹: () => ipcRenderer.invoke('技能:导入文件夹'),
    导入压缩包: (名称: string, 数据: ArrayBuffer) => ipcRenderer.invoke('技能:导入压缩包', 名称, 数据),
    导入文本: (名称: string, 原文: string) => ipcRenderer.invoke('技能:导入文本', 名称, 原文),
    导入网址: (网址: string) => ipcRenderer.invoke('技能:导入网址', 网址),
    删除: (file: string) => ipcRenderer.invoke('技能:删除', file) as Promise<void>,
    安装: (file: string) => ipcRenderer.invoke('技能:安装', file),
    卸载: (file: string) => ipcRenderer.invoke('技能:卸载', file) as Promise<void>,
    启用: (file: string, 启用: boolean) => ipcRenderer.invoke('技能:启用', file, 启用),
    脚本列表: (file: string) => ipcRenderer.invoke('技能:脚本列表', file),
    运行脚本: (file: string, 脚本: string, 参数?: string) =>
      ipcRenderer.invoke('技能:运行脚本', file, 脚本, 参数)
  },
  市场: {
    列表: () => ipcRenderer.invoke('市场:列表'),
    保存: (输入: unknown) => ipcRenderer.invoke('市场:保存', 输入),
    接入网址: (输入: unknown) => ipcRenderer.invoke('市场:接入网址', 输入),
    删除: (id: string) => ipcRenderer.invoke('市场:删除', id),
    测试: (输入: unknown) => ipcRenderer.invoke('市场:测试', 输入),
    技能搜索: (市场id: string, 关键词: string, 分类?: string, 选项?: unknown) =>
      ipcRenderer.invoke('市场:技能搜索', 市场id, 关键词, 分类, 选项),
    技能安装: (市场id: string, 条目id: string, 展示?: unknown) =>
      ipcRenderer.invoke('市场:技能安装', 市场id, 条目id, 展示),
    专家搜索: (市场id: string, 关键词: string, 分类?: string, 选项?: unknown) =>
      ipcRenderer.invoke('市场:专家搜索', 市场id, 关键词, 分类, 选项),
    专家安装: (市场id: string, 条目id: string, 展示?: unknown) =>
      ipcRenderer.invoke('市场:专家安装', 市场id, 条目id, 展示),
    专家团安装: (市场id: string, 条目id: string, 展示?: unknown) =>
      ipcRenderer.invoke('市场:专家团安装', 市场id, 条目id, 展示),
    插件搜索: (市场id: string, 关键词: string, 筛选?: string, 选项?: unknown) =>
      ipcRenderer.invoke('市场:插件搜索', 市场id, 关键词, 筛选, 选项),
    插件安装: (市场id: string, 条目id: string, 启用?: boolean, 条目?: unknown, 展示?: unknown) =>
      ipcRenderer.invoke('市场:插件安装', 市场id, 条目id, 启用, 条目, 展示)
  },
  资源汇聚: {
    概览: () => ipcRenderer.invoke('资源汇聚:概览'),
    开始采集: (输入) => ipcRenderer.invoke('资源汇聚:开始采集', 输入),
    取消采集: (任务id: string) => ipcRenderer.invoke('资源汇聚:取消采集', 任务id),
    保存规则: (站点id: string, 规则) => ipcRenderer.invoke('资源汇聚:保存规则', 站点id, 规则),
    安装: (资源id: string, 版本?: string) => ipcRenderer.invoke('资源汇聚:安装', 资源id, 版本),
    删除站点: (站点id: string) => ipcRenderer.invoke('资源汇聚:删除站点', 站点id),
    删除资源: (资源id: string) => ipcRenderer.invoke('资源汇聚:删除资源', 资源id)
  },
  本地工具: {
    列表: () => ipcRenderer.invoke('本地工具:列表'),
    保存: (输入: { id: string; name: string; description: string; tags?: string; icon?: string }) =>
      ipcRenderer.invoke('本地工具:保存', 输入),
    安装: (id: string) => ipcRenderer.invoke('本地工具:安装', id),
    卸载: (id: string) => ipcRenderer.invoke('本地工具:卸载', id) as Promise<void>,
    启用: (id: string, 启用: boolean) => ipcRenderer.invoke('本地工具:启用', id, 启用),
    删除: (id: string) => ipcRenderer.invoke('本地工具:删除', id) as Promise<void>
  },
  插件: {
    导入文件: () => ipcRenderer.invoke('插件:导入文件'),
    导入文件夹: () => ipcRenderer.invoke('插件:导入文件夹'),
    导入文本: (名称: string, 原文: string) => ipcRenderer.invoke('插件:导入文本', 名称, 原文),
    列表: () => ipcRenderer.invoke('插件:列表'),
    保存: (名称: string, 配置: unknown, 启用?: boolean) =>
      ipcRenderer.invoke('插件:保存', 名称, 配置, 启用),
    启用: (名称: string, 启用: boolean) => ipcRenderer.invoke('插件:启用', 名称, 启用)
  },
  内库: {
    生成功法: (描述: string) => ipcRenderer.invoke('内库:生成功法', 描述),
    生成客卿: (描述: string) => ipcRenderer.invoke('内库:生成客卿', 描述),
    生成法宝: (描述: string) => ipcRenderer.invoke('内库:生成法宝', 描述),
    本地化: (条目们: 市场本地化输入[]) => ipcRenderer.invoke('内库:本地化', 条目们),
    图标: (地址: string) => ipcRenderer.invoke('内库:图标', 地址)
  },
  专家个性: {
    列表: () => ipcRenderer.invoke('专家个性:列表'),
    保存: (输入: 专家个性写入) => ipcRenderer.invoke('专家个性:保存', 输入),
    启用: (id: string, 启用: boolean) => ipcRenderer.invoke('专家个性:启用', id, 启用),
    删除: (id: string) => ipcRenderer.invoke('专家个性:删除', id) as Promise<void>,
    导入文件: (类型: 专家个性类型) => ipcRenderer.invoke('专家个性:导入文件', 类型),
    导入文件夹: (类型: 专家个性类型) => ipcRenderer.invoke('专家个性:导入文件夹', 类型),
    导入文本: (类型: 专家个性类型, 名称: string, 原文: string) =>
      ipcRenderer.invoke('专家个性:导入文本', 类型, 名称, 原文)
  },
  专家团: {
    列表: () => ipcRenderer.invoke('专家团:列表'),
    工具清单: () => ipcRenderer.invoke('专家团:工具清单'),
    保存: (输入: 专家团写入) => ipcRenderer.invoke('专家团:保存', 输入),
    删除: (id: string) => ipcRenderer.invoke('专家团:删除', id),
    运行记录: (团队id?: string) => ipcRenderer.invoke('专家团:运行记录', 团队id),
    清空运行记录: (团队id?: string) => ipcRenderer.invoke('专家团:清空运行记录', 团队id),
    导出运行记录: (
      团队id: string,
      选项?: import('../共享/类型').专家团导出选项
    ) => ipcRenderer.invoke('专家团:导出运行记录', 团队id, 选项),
    累计用量: (团队id?: string) => ipcRenderer.invoke('专家团:累计用量', 团队id),
    重置累计用量: (团队id: string) => ipcRenderer.invoke('专家团:重置累计用量', 团队id)
  },
  连接器: {
    列表: () => ipcRenderer.invoke('连接器:列表'),
    保存: (输入: 连接器写入) => ipcRenderer.invoke('连接器:保存', 输入),
    删除: (id: string) => ipcRenderer.invoke('连接器:删除', id),
    测试: (输入: 连接器写入) => ipcRenderer.invoke('连接器:测试', 输入),
    同步: (id: string) => ipcRenderer.invoke('连接器:同步', id),
    条目: (id?: string) => ipcRenderer.invoke('连接器:条目', id),
    发信: (id: string, 输入: 连接器发信输入) => ipcRenderer.invoke('连接器:发信', id, 输入),
    上传: (id: string, 输入: 连接器上传输入) => ipcRenderer.invoke('连接器:上传', id, 输入),
    建日历: (id: string, 输入: 连接器日历事件输入) => ipcRenderer.invoke('连接器:建日历', id, 输入),
    选择上传文件: () => ipcRenderer.invoke('连接器:选择上传文件') as Promise<string | null>
  },
  自改造: {
    状态: (会话id?: string) => ipcRenderer.invoke('自改造:状态', 会话id),
    列表: () => ipcRenderer.invoke('自改造:列表'),
    创建: (原因: string) => ipcRenderer.invoke('自改造:创建', 原因),
    回滚: (id: string) => ipcRenderer.invoke('自改造:回滚', id),
    校验: (id?: string) => ipcRenderer.invoke('自改造:校验', id)
  },
  进化: {
    状态: () =>
      ipcRenderer.invoke('进化.状态') as Promise<import('../共享/类型').进化状态>,
    重建源码副本: () =>
      ipcRenderer.invoke('进化.源码副本重建') as Promise<import('../共享/类型').进化源码副本状态>,
    跑闭环: (选项?: { 严格?: boolean; 失败轨迹?: string; 回写?: boolean }) =>
      ipcRenderer.invoke('进化.跑闭环', 选项) as Promise<import('../共享/类型').进化闭环结果>,
    跑进化场: (选项?: { 失败轨迹?: string; 候选数?: number; 严格?: boolean; 回写?: boolean; 预算?: number }) =>
      ipcRenderer.invoke('进化.进化场', 选项) as Promise<import('../共享/类型').进化进化场结果>,
    按目标进化: (
      目标: string,
      选项?: {
        候选数?: number
        严格?: boolean
        回写?: boolean
        预算?: number
        来源?: '手动' | '诊断' | '评测' | '巡检' | '议题'
        基线?: import('../共享/类型').进化实验基线
        议题id?: string
      }
    ) => ipcRenderer.invoke('进化.目标', 目标, 选项) as Promise<import('../共享/类型').进化目标记录>,
    快照: () =>
      ipcRenderer.invoke('进化.快照') as Promise<import('../共享/类型').改造版本[]>,
    回滚: (id: string) =>
      ipcRenderer.invoke('进化.回滚', id) as Promise<import('../共享/类型').操作结果>,
    工具库: () =>
      ipcRenderer.invoke('进化.工具库') as Promise<import('../共享/类型').进化工具[]>,
    生成工具: (名称: string, 描述: string, 类型?: '文本统计' | '哈希' | 'JSON校验') =>
      ipcRenderer.invoke('进化.工具库', { 动作: '生成', 名称, 描述, 类型 }) as Promise<import('../共享/类型').进化工具>,
    基因校验: () =>
      ipcRenderer.invoke('进化.基因校验') as Promise<import('../共享/类型').进化基因校验>,
    基因看板: () =>
      ipcRenderer.invoke('进化.基因看板') as Promise<import('../共享/类型').进化基因看板>,
    清零: () =>
      ipcRenderer.invoke('进化.清零') as Promise<import('../共享/类型').操作结果>,
    自博弈: (课程?: string) =>
      ipcRenderer.invoke('进化.自博弈', 课程) as Promise<import('../共享/类型').进化自博弈记录>,
    审计校验: () =>
      ipcRenderer.invoke('进化.审计校验') as Promise<import('../共享/类型').进化审计校验>,
    巡检: (选项?: import('../共享/巡检').巡检选项) =>
      ipcRenderer.invoke('进化.巡检', 选项) as Promise<import('../共享/巡检').巡检结果>,
    巡检取消: () =>
      ipcRenderer.invoke('进化.巡检取消') as Promise<{ ok: boolean }>,
    巡检最近: () =>
      ipcRenderer.invoke('进化.巡检最近') as Promise<import('../共享/巡检').巡检结果 | null>,
    维护工单列表: () =>
      ipcRenderer.invoke('进化.维护工单列表') as Promise<import('../共享/类型').维护工单[]>,
    维护工单同步: (条目: import('../共享/类型').维护工单输入[]) =>
      ipcRenderer.invoke('进化.维护工单同步', 条目) as Promise<import('../共享/类型').维护工单同步结果>,
    维护工单更新: (
      id: string,
      状态: import('../共享/类型').维护工单状态,
      说明?: string,
      验证?: import('../共享/类型').维护工单验证,
      版本id?: string
    ) =>
      ipcRenderer.invoke('进化.维护工单更新', id, 状态, 说明, 验证, 版本id) as Promise<
        import('../共享/类型').维护工单 | null
      >,
    维护自动状态: () =>
      ipcRenderer.invoke('进化.维护自动状态') as Promise<import('../共享/类型').维护自动状态>,
    维护设置读取: () =>
      ipcRenderer.invoke('进化.维护设置读取') as Promise<import('../共享/类型').维护自动设置>,
    维护设置保存: (设置: import('../共享/类型').维护自动设置) =>
      ipcRenderer.invoke('进化.维护设置保存', 设置) as Promise<import('../共享/类型').维护自动设置>,
    议题: (输入: import('../共享/类型').进化议题输入) =>
      ipcRenderer.invoke('进化.议题', 输入) as Promise<import('../共享/类型').进化议题[]>,
    议题列表: (上限?: number) =>
      ipcRenderer.invoke('进化.议题列表', 上限) as Promise<import('../共享/类型').进化议题[]>,
    议题标记: (
      id: string,
      选项: { 状态: '待处理' | '已转目标' | '已忽略'; 目标id?: string; 说明?: string }
    ) => ipcRenderer.invoke('进化.议题标记', id, 选项) as Promise<import('../共享/类型').进化议题 | null>,
    议题复测: (id: string, 输入: import('../共享/类型').进化议题输入) =>
      ipcRenderer.invoke('进化.议题复测', id, 输入) as Promise<import('../共享/类型').进化议题 | null>
  },
  发布: {
    状态: () => ipcRenderer.invoke('发布.状态') as Promise<import('../共享/类型').发布状态>,
    触发: (输入?: import('../共享/类型').发布触发输入) =>
      ipcRenderer.invoke('发布.触发', 输入) as Promise<import('../共享/类型').发布决策>,
    应用: (id: string) => ipcRenderer.invoke('发布.应用', id) as Promise<import('../共享/类型').操作结果>,
    取消: (id: string) => ipcRenderer.invoke('发布.取消', id) as Promise<import('../共享/类型').操作结果>,
    回滚: (原因?: string) => ipcRenderer.invoke('发布.回滚', 原因) as Promise<import('../共享/类型').操作结果>,
    记录效果: (id: string) =>
      ipcRenderer.invoke('发布.记录效果', id) as Promise<import('../共享/类型').发布效果 | null>
  },
  系统: {
    总线统计: () => ipcRenderer.invoke('系统:总线统计') as Promise<import('../共享/类型').总线通道统计[]>,
    总线最近: (条数?: number) =>
      ipcRenderer.invoke('系统:总线最近', 条数) as Promise<import('../共享/类型').总线调用记录[]>,
    总线模块汇总: () =>
      ipcRenderer.invoke('系统:总线模块汇总') as Promise<import('../共享/类型').总线模块汇总[]>,
    总线前缀汇总: () =>
      ipcRenderer.invoke('系统:总线前缀汇总') as Promise<import('../共享/类型').总线前缀汇总[]>,
    内核健康: () =>
      ipcRenderer.invoke('系统:内核健康') as Promise<import('../共享/类型').内核健康快照 | null>,
    选择附件: () => ipcRenderer.invoke('系统:选择附件') as Promise<附件内容[]>,
    选择文件夹附件: () => ipcRenderer.invoke('系统:选择文件夹附件') as Promise<附件内容[]>,
    检索上下文: (目录: string, 查询: string, 类型: import('../共享/类型').对话上下文类型) =>
      ipcRenderer.invoke('系统:检索上下文', 目录, 查询, 类型) as Promise<import('../共享/类型').对话上下文条目[]>,
    读取上下文附件: (目录: string, 条目: import('../共享/类型').对话上下文条目) =>
      ipcRenderer.invoke('系统:读取上下文附件', 目录, 条目) as Promise<附件内容>,
    解析拖拽附件: (名称: string, 数据: Uint8Array) =>
      ipcRenderer.invoke('系统:解析拖拽附件', 名称, 数据) as Promise<附件内容>,
    打开路径: (路径: string) => ipcRenderer.invoke('系统:打开路径', 路径) as Promise<void>,
    读取预览: (路径: string) => ipcRenderer.invoke('系统:读取预览', 路径) as Promise<文件预览结果>,
    选择工作目录: (当前: string) => ipcRenderer.invoke('系统:选择工作目录', 当前) as Promise<string | null>,
    版本: () => ipcRenderer.invoke('系统:版本') as Promise<string>,
    应用信息: () => ipcRenderer.invoke('系统:应用信息') as Promise<应用信息>,
    读取日志: (行数?: number) => ipcRenderer.invoke('系统:读取日志', 行数) as Promise<string>,
    测试通知: () => ipcRenderer.invoke('系统:测试通知'),
    网络自检: () => ipcRenderer.invoke('系统:网络自检') as Promise<{ ok: boolean; message: string }>,
    设置桌宠: (开启: boolean, 缩放?: number, 形象?: string) => ipcRenderer.invoke('系统:设置桌宠', 开启, 缩放, 形象),
    伙伴形象: (形象: string) => ipcRenderer.invoke('系统:伙伴形象', 形象) as Promise<{ 图: string }>,
    桌宠状态: (状态: string, 提示?: string) => ipcRenderer.invoke('系统:桌宠状态', 状态, 提示),
    健康检查: () => ipcRenderer.invoke('系统:健康检查'),
    检查程序更新: (更新源?: string) => ipcRenderer.invoke('系统:检查程序更新', 更新源),
    安装程序更新: (更新源?: string) => ipcRenderer.invoke('系统:安装程序更新', 更新源),
    打开崩溃日志: () => ipcRenderer.invoke('系统:打开崩溃日志') as Promise<void>,
    复制文本: (文本: string) => ipcRenderer.invoke('系统:复制文本', 文本) as Promise<void>,
    读取剪贴板文本: () => ipcRenderer.invoke('系统:读取剪贴板文本') as Promise<string>,
    设置标题栏主题: (深色: boolean) => ipcRenderer.invoke('系统:设置标题栏主题', 深色) as Promise<void>,
    设置外侧面板: (左: number, 右: number) =>
      ipcRenderer.invoke('系统:设置外侧面板', 左, 右) as Promise<{ 左: number; 右: number }>,
    调整左外侧宽: (左: number) =>
      ipcRenderer.invoke('系统:调整左外侧宽', 左) as Promise<{ 左: number; 右: number }>,
    调整右外侧宽: (右: number) =>
      ipcRenderer.invoke('系统:调整右外侧宽', 右) as Promise<{ 左: number; 右: number }>,
    目录通道: () => ipcRenderer.invoke('系统:目录通道'),
    数据根信息: () => ipcRenderer.invoke('系统:数据根信息'),
    自动备份目录: () => ipcRenderer.invoke('系统:自动备份目录') as Promise<string>,
    切换数据目录: (路径: string) => ipcRenderer.invoke('系统:切换数据目录', 路径),
    选择目录: (标题: string, 当前: string) =>
      ipcRenderer.invoke('系统:选择目录', 标题, 当前) as Promise<string | null>,
    开始截图: () => ipcRenderer.invoke('系统:开始截图'),
    退出截图: () => ipcRenderer.invoke('系统:退出截图') as Promise<void>,
    窗口控制: {
      最小化: () => ipcRenderer.invoke('系统:窗口最小化') as Promise<void>,
      切换最大化: () => ipcRenderer.invoke('系统:窗口切换最大化') as Promise<boolean>,
      关闭: () => ipcRenderer.invoke('系统:窗口关闭') as Promise<void>,
      是否最大化: () => ipcRenderer.invoke('系统:窗口是否最大化') as Promise<boolean>,
      开始拖动: () => ipcRenderer.invoke('系统:窗口开始拖动') as Promise<void>,
      停止拖动: () => ipcRenderer.invoke('系统:窗口停止拖动') as Promise<void>
    }
  },
  语音: {
    合成: (文本: string, 提供商?: string) => ipcRenderer.invoke('语音:合成', 文本, 提供商) as Promise<语音合成结果>,
    合成状态: (强制刷新?: boolean) => ipcRenderer.invoke('语音:合成状态', Boolean(强制刷新)) as Promise<语音合成状态>,
    转写状态: () => ipcRenderer.invoke('语音:转写状态') as Promise<语音转写状态>,
    安装转写: (档位?: string) => ipcRenderer.invoke('语音:安装转写', 档位) as Promise<操作结果>,
    识别: (音频: string, mimeType?: string, 语言?: string, 时长毫秒?: number) =>
      ipcRenderer.invoke('语音:识别', 音频, mimeType, 语言, 时长毫秒) as Promise<操作结果 & { 文本?: string }>
  },
  数据: {
    导出会话: (会话id: string, 格式?: 导出格式) => ipcRenderer.invoke('数据:导出会话', 会话id, 格式),
    导出全部会话: (格式?: 导出格式) => ipcRenderer.invoke('数据:导出全部会话', 格式),
    导出知识库: (格式?: 'md' | 'json', 目标?: string) => ipcRenderer.invoke('数据:导出知识库', 格式, 目标) as Promise<操作结果>,
    导出上下文对比: (文本: string, 建议文件名?: string) =>
      ipcRenderer.invoke('数据:导出上下文对比', 文本, 建议文件名) as Promise<操作结果>,
    架构版本: () => ipcRenderer.invoke('数据:架构版本') as Promise<Array<{ 库: string; 版本: number; 更新时间: number }>>,
    备份数据: () => ipcRenderer.invoke('数据:备份数据'),
    生成诊断包: () => ipcRenderer.invoke('数据:生成诊断包'),
    恢复备份: () => ipcRenderer.invoke('数据:恢复备份'),
    缓存信息: () => ipcRenderer.invoke('数据:缓存信息') as Promise<缓存信息>,
    清除缓存: (键?: string) => ipcRenderer.invoke('数据:清除缓存', 键) as Promise<清除缓存结果>
  },
  快速窗: {
    提交: (文本: string) => ipcRenderer.invoke('快速窗:提交', 文本),
    关闭: () => ipcRenderer.invoke('快速窗:关闭')
  },
  设置窗口: {
    打开: (选项?: { 页?: string; 模型id?: string }) => ipcRenderer.invoke('设置窗口:打开', 选项),
    关闭: () => ipcRenderer.invoke('设置窗口:关闭'),
    广播变更: () => ipcRenderer.invoke('设置窗口:广播'),
    在打开: (回调: (选项: { 页?: string; 模型id?: string }) => void) =>
      订阅<{ 页?: string; 模型id?: string }>('设置窗口:打开抽屉', 回调),
    在关闭: (回调: () => void) => 订阅<null>('设置窗口:关闭抽屉', () => 回调()),
    在定位: (回调: (选项: { 页?: string; 模型id?: string }) => void) =>
      订阅<{ 页?: string; 模型id?: string }>('设置窗口:定位', 回调),
    在变更: (回调: () => void) => 订阅<null>('设置窗口:变更', () => 回调()),
    去主页面: (页: string) => ipcRenderer.invoke('设置窗口:去主页面', 页)
  },
  事件: {
    聊天: (回调: (事件: 聊天事件) => void) => 订阅<聊天事件>('聊天:事件', 回调),
    通知声音: (回调: (声音: string) => void) => 订阅<string>('通知:声音', 回调),
    确认: (回调: (请求: 用户确认请求) => void) => 订阅<用户确认请求>('用户确认:请求', 回调),
    确认取消: (回调: (数据: { id: string; 会话id?: string }) => void) =>
      订阅<{ id: string; 会话id?: string }>('用户确认:取消', 回调),
    自改造: (回调: (事件: 自改造事件) => void) => 订阅<自改造事件>('自改造:事件', 回调),
    快速提问: (回调: (文本: string) => void) => 订阅<string>('快速提问', 回调),
    提醒: (回调: (条目: 提醒条目) => void) => 订阅<提醒条目>('提醒:到期', 回调),
    会话更新: (回调: (数据: { conversationId: string }) => void) =>
      订阅<{ conversationId: string }>('会话:更新', 回调),
    对话队列: (回调: (状态: import('../共享/类型').对话队列状态) => void) =>
      订阅<import('../共享/类型').对话队列状态>('对话:队列', 回调),
    任务域: (回调: (数据: { 新发布: number }) => void) => 订阅<{ 新发布: number }>('任务域:事件', 回调),
    任务状态: (回调: (数据: 任务状态事件) => void) => 订阅<任务状态事件>('任务:状态', 回调),
    专家团记录: (回调: (数据: { 团队id: string; 记录id: string }) => void) =>
      订阅<{ 团队id: string; 记录id: string }>('专家团:记录变更', 回调),
    连接器更新: (回调: (数据: { id: string; ok: boolean; message: string }) => void) =>
      订阅<{ id: string; ok: boolean; message: string }>('连接器:更新', 回调),
    MCP日志: (回调: (数据: { 时间: number; 服务器: string; 事件: string }) => void) =>
      订阅<{ 时间: number; 服务器: string; 事件: string }>('MCP:日志变更', 回调),
    打开会话: (回调: (数据: { 会话id: string }) => void) =>
      订阅<{ 会话id: string }>('会话:打开', 回调),
    市场安装进度: (回调: (进度: import('../共享/类型').市场安装进度) => void) =>
      订阅<import('../共享/类型').市场安装进度>('市场:安装进度', 回调),
    维护更新: (回调: (数据: { 时间: number; 新增: number; 严重: number; 错误?: string }) => void) =>
      订阅<{ 时间: number; 新增: number; 严重: number; 错误?: string }>('维护:更新', 回调)
  },
  /** 结构化提问回答：供 ask_user_question 工具的弹窗回传 */
  结构化提问回复: (id: string, 回答: string | string[], 自定义输入?: string) =>
    ipcRenderer.invoke('结构化提问:回复', id, 回答, 自定义输入) as Promise<void>,
  结构化提问取消: (id: string) =>
    ipcRenderer.invoke('结构化提问:取消', id) as Promise<void>
}

contextBridge.exposeInMainWorld('神识', 接口)

const 编排: import('../共享/编排').编排接口 = {
  定义: {
    列表: () => ipcRenderer.invoke('编排:定义列表'),
    保存: (定义) => ipcRenderer.invoke('编排:定义保存', 定义),
    删除: (id: string) => ipcRenderer.invoke('编排:定义删除', id),
    版本: (定义id: string) => ipcRenderer.invoke('编排:版本列表', 定义id),
    回滚: (版本id: string) => ipcRenderer.invoke('编排:版本回滚', 版本id)
  },
  运行: {
    启动: (定义id: string, 来源?: string, 输入?: string) =>
      ipcRenderer.invoke('编排:运行启动', 定义id, 来源, 输入),
    列表: (上限?: number) => ipcRenderer.invoke('编排:运行列表', 上限),
    停止: (运行id: string) => ipcRenderer.invoke('编排:运行停止', 运行id),
    审批: (运行id: string, 节点id: string, 通过: boolean, 理由?: string) =>
      ipcRenderer.invoke('编排:运行审批', 运行id, 节点id, 通过, 理由)
  },
  工具清单: () => ipcRenderer.invoke('编排:工具清单'),
  悬赏: {
    列表: (上限?: number) => ipcRenderer.invoke('编排:悬赏列表', 上限),
    派单: () => ipcRenderer.invoke('编排:悬赏派单'),
    审批: (id: string, 通过: boolean, 理由?: string) => ipcRenderer.invoke('编排:悬赏审批', id, 通过, 理由),
    删除: (id: string) => ipcRenderer.invoke('编排:悬赏删除', id),
    档案: () => ipcRenderer.invoke('编排:悬赏档案'),
    自动派单: () => ipcRenderer.invoke('编排:自动派单状态'),
    切换自动: (开启: boolean) => ipcRenderer.invoke('编排:自动派单切换', 开启)
  },
  事件: (回调: (事件: import('../共享/编排').编排事件) => void) =>
    订阅<import('../共享/编排').编排事件>('编排:事件', 回调)
}

contextBridge.exposeInMainWorld('编排', 编排)

