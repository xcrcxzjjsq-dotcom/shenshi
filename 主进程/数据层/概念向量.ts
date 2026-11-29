/**
 * 本地概念语义向量。
 *
 * 不是神经 embedding：没有模型权重，也不联网。它把中文近义表达映射到少量稳定概念，
 * 再叠加字符二元组/英文词形成稀疏向量，用于资料库的同义改写召回。
 * 优点是零下载、零显存、可解释；代价是只能覆盖词典里已有的概念，不能理解任意语义。
 */

interface 概念组 {
  id: string
  words: string[]
}

const 概念组列表: 概念组[] = [
  { id: 'backup', words: ['备份', '存档', '副本', '快照', '归档', '冗余', 'backup', 'snapshot', 'archive'] },
  { id: 'restore', words: ['恢复', '还原', '回滚', '回退', '复原', '找不回', '找回', 'restore', 'rollback', 'revert'] },
  { id: 'delete', words: ['删除', '移除', '清除', '清理', '去掉', 'delete', 'remove'] },
  { id: 'create', words: ['创建', '新建', '新增', '建立', '添加', '生成', 'create', 'add', 'new'] },
  { id: 'search', words: ['检索', '搜索', '查询', '召回', '查找', 'search', 'retrieve', 'recall'] },
  {
    id: 'permission',
    words: [
      '权限', '授权', '许可', '放行', '允许', '拒绝', '驳回', '同意', '确认', '只读',
      'permission', 'authorize', 'allow', 'deny', 'readonly'
    ]
  },
  { id: 'security', words: ['安全', '风险', '危险', '威胁', '沙箱', '隔离', 'security', 'risk', 'sandbox'] },
  { id: 'privacy', words: ['隐私', '敏感', '密钥', '密码', '加密', 'secret', 'privacy', 'encrypt'] },
  { id: 'package', words: ['安装包', '发布包', '打包', '部署', '安装', 'setup', 'installer', 'deploy', 'package'] },
  { id: 'size', words: ['体积', '大小', '占用', '空间', '瘦身', '压缩', '精简', '减小', 'size', 'footprint', 'compress'] },
  { id: 'data', words: ['数据', '数据库', '主库', '存储', '持久化', '落库', 'database', 'storage', 'persist'] },
  { id: 'local', words: ['本地', '本机', '离线', '内网', '没有网络', '断网', 'local', 'offline'] },
  { id: 'cloud', words: ['云端', '云服务', '在线', '远程', '接口', 'cloud', 'remote', 'api'] },
  { id: 'model', words: ['模型', '大模型', '权重', '推理', 'llm', 'model', 'inference', 'gguf'] },
  {
    id: 'speed',
    words: ['速度', '延迟', '性能', '响应', '卡顿', '慢', '快', '首字', 'latency', 'performance', 'slow', 'fast']
  },
  { id: 'memory', words: ['记忆', '偏好', '习惯', '长期记忆', 'memory', 'preference'] },
  {
    id: 'voice',
    words: [
      '语音', '麦克风', '转写', '朗读', '音频', '说话', '转成文字', 'speech', 'audio',
      'microphone', 'transcribe'
    ]
  },
  { id: 'image', words: ['图像', '图片', '截图', '视觉', '画面', 'image', 'screenshot', 'visual'] },
  { id: 'file', words: ['文件', '文档', '目录', '文件夹', '附件', 'file', 'document', 'folder', 'directory'] },
  { id: 'code', words: ['代码', '源码', '编程', '编码', '开发', '函数', '模块', 'code', 'coding', 'source', 'module'] },
  { id: 'build', words: ['构建', '编译', 'build', 'compile'] },
  { id: 'test', words: ['测试', '验证', '验收', '回归', '评测', 'test', 'verify', 'regression', 'eval'] },
  {
    id: 'error',
    words: ['错误', '报错', '异常', '故障', '失败', '崩溃', '挂了', '宕机', 'error', 'bug', 'failure', 'crash']
  },
  { id: 'fix', words: ['修复', '修正', '解决', '补丁', 'fix', 'patch'] },
  { id: 'config', words: ['配置', '设置', '参数', '选项', 'config', 'setting', 'parameter'] },
  { id: 'task', words: ['任务', '作业', '计划', '待办', '步骤', 'task', 'job', 'plan'] },
  { id: 'schedule', words: ['定时', '周期', '每天', '每周', 'cron', 'schedule'] },
  {
    id: 'network',
    words: ['网络', '联网', '互联网', '请求', '连接', '线路', 'network', 'internet', 'http', 'request']
  },
  {
    id: 'switch',
    words: ['切换', '备用', '备用服务', '换线', '路由', '故障转移', 'fallback', 'switch', 'route', 'failover']
  },
  { id: 'update', words: ['更新', '升级', '版本', 'update', 'upgrade', 'version'] },
  { id: 'ui', words: ['界面', '页面', '按钮', '弹窗', '交互', 'ui', 'interface', 'button', 'dialog'] },
  { id: 'tool', words: ['工具', '插件', '技能', 'tool', 'plugin', 'skill'] },
  { id: 'text', words: ['文字', '文本', '内容', '摘要', '总结', 'text', 'content', 'summary'] },
  { id: 'compare', words: ['对比', '比较', '差异', '对照', 'compare', 'diff'] },
  { id: 'explain', words: ['解释', '说明', '原因', '为什么', 'explain', 'reason'] },
  {
    id: 'modify',
    words: ['修改', '编辑', '改写', '调整', '变更', '改动', '改', 'modify', 'edit', 'change']
  },
  { id: 'startup', words: ['启动', '冷启动', '开机', '初始化', 'startup', 'boot', 'init'] }
]

const 概念标识 = new Set(概念组列表.map((项) => 项.id))

function 规范文本(文本: string): string {
  return String(文本 || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function 英文命中(文本: string, 词: string): boolean {
  const 转义 = 词.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${转义}([^a-z0-9]|$)`).test(文本)
}

function 词命中(文本: string, 词: string): boolean {
  if (!词) return false
  if (/^[a-z0-9 ]+$/.test(词)) return 英文命中(文本, 词)
  return 文本.includes(词)
}

/** 提取概念维度：概念命中次数越多，权重略高，但避免长文档单纯靠重复刷分 */
export function 概念特征(文本: string): Map<string, number> {
  const 映射 = new Map<string, number>()
  const 规范 = 规范文本(文本)
  if (!规范) return 映射
  for (const 组 of 概念组列表) {
    let 命中 = 0
    for (const 词 of 组.words) {
      if (词命中(规范, 词)) 命中 += 1
    }
    if (命中 > 0) 映射.set(`概念:${组.id}`, 1 + Math.log1p(命中) * 0.35)
  }
  return 映射
}

/** 字面维度：中文二元组 + 英文词，保留少量精确匹配能力 */
function 字面特征(文本: string): Map<string, number> {
  const 映射 = new Map<string, number>()
  const 规范 = 规范文本(文本)
  const 英文词 = 规范.match(/[a-z0-9]+/g) ?? []
  for (const 词 of 英文词) {
    if (词.length >= 2) 映射.set(`字面:${词}`, (映射.get(`字面:${词}`) || 0) + 0.35)
  }
  const 汉字串 = 规范.match(/[一-龥]+/g) ?? []
  for (const 串 of 汉字串) {
    for (let i = 0; i < 串.length - 1; i += 1) {
      const 键 = `字面:${串.slice(i, i + 2)}`
      映射.set(键, (映射.get(键) || 0) + 0.35)
    }
    if (串.length === 1) 映射.set(`字面:${串}`, 1)
  }
  return 映射
}

const 向量缓存 = new Map<string, Map<string, number>>()
const 缓存上限 = 4000

/** 完整稀疏向量：概念维度 + 字面维度 */
export function 概念向量(文本: string): Map<string, number> {
  const 原文 = String(文本 || '')
  const 缓存 = 向量缓存.get(原文)
  if (缓存) return 缓存
  const 结果 = 概念特征(原文)
  for (const [键, 值] of 字面特征(原文)) 结果.set(键, (结果.get(键) || 0) + 值)
  if (向量缓存.size >= 缓存上限) {
    const 最早 = 向量缓存.keys().next().value
    if (最早 !== undefined) 向量缓存.delete(最早)
  }
  向量缓存.set(原文, 结果)
  return 结果
}

function 模(向量: Map<string, number>): number {
  let 平方 = 0
  for (const 值 of 向量.values()) 平方 += 值 * 值
  return Math.sqrt(平方)
}

/** 两个稀疏向量的余弦相似度，返回 0..1 */
export function 向量余弦(甲: Map<string, number>, 乙: Map<string, number>): number {
  if (甲.size === 0 || 乙.size === 0) return 0
  const [小, 大] = 甲.size <= 乙.size ? [甲, 乙] : [乙, 甲]
  let 点积 = 0
  for (const [键, 值] of 小) {
    const 另一 = 大.get(键)
    if (另一) 点积 += 值 * 另一
  }
  const 分母 = 模(甲) * 模(乙)
  return 分母 > 0 ? Math.max(0, Math.min(1, 点积 / 分母)) : 0
}

/** 查询里出现过的概念键，用于倒排候选召回；不含字面维度 */
export function 查询概念键(文本: string): string[] {
  return Array.from(概念特征(文本).keys()).filter((键) => 概念标识.has(键.slice('概念:'.length)))
}

/** 写入倒排表的概念项；没有命中任何概念时写一个零权重标记，避免反复回填 */
export function 概念倒排项(文本: string): Array<{ concept: string; weight: number }> {
  const 特征 = 概念特征(文本)
  if (特征.size === 0) return [{ concept: '__none__', weight: 0 }]
  return Array.from(特征.entries()).map(([键, 权重]) => ({
    concept: 键,
    weight: 权重
  }))
}
