/** 常用 OpenAI 兼容服务商预设：地址、推荐模型与简短说明。 */
export const 模型预设列表 = [
  {
    名称: '豆包 · 方舟',
    地址: 'https://ark.cn-beijing.volces.com/api/v3',
    模型: 'doubao-seed-2-1-pro-260915',
    说明:
      '火山方舟，神识 的默认服务商；支持流式与工具调用。新账号每个模型有 50 万 tokens 免费额度，可开「安心体验模式」把免费额度用完即停，不会产生费用。模型名以控制台「开通管理 / 模型广场」里显示的完整 ID 为准（文档示例为 doubao-seed-2-1-pro-260915）。'
  },
  {
    名称: 'DeepSeek',
    地址: 'https://api.deepseek.com/v1',
    模型: 'deepseek-chat',
    说明: 'OpenAI 兼容，deepseek-chat 支持工具调用；deepseek-reasoner 不支持工具调用，别选它。'
  },
  {
    名称: '通义千问',
    地址: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    模型: 'qwen-plus',
    说明: '阿里云百炼兼容模式，qwen-plus / qwen-max 支持流式与工具调用。'
  },
  {
    名称: '智谱 GLM',
    地址: 'https://open.bigmodel.cn/api/paas/v4',
    模型: 'glm-4.5',
    说明: '智谱开放平台，兼容 OpenAI 协议；模型名以控制台为准（如 glm-4.5、glm-4-plus）。'
  },
  {
    名称: '月之暗面 Kimi',
    地址: 'https://api.moonshot.cn/v1',
    模型: 'kimi-k2-0711',
    说明: 'OpenAI 兼容，模型名以控制台为准；部分旧模型对工具调用支持有限，建议先点「测试连接」。'
  },
  {
    名称: '硅基流动',
    地址: 'https://api.siliconflow.cn/v1',
    模型: 'deepseek-ai/DeepSeek-V3',
    说明: '聚合平台，模型名要填完整 ID；不同模型对工具调用支持不一致。'
  }
] as const

export type 模型预设 = (typeof 模型预设列表)[number]
