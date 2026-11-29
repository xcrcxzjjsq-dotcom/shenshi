import { 获取数据库 } from './数据库'

/** 记录一次进化基线：用进化前的成败计数做对照，观察期计数清零 */
export function 记录进化基线(file: string, 基线成功: number, 基线失败: number): void {
  获取数据库()
    .prepare(
      `INSERT INTO 技能进化基线表 (file, 基线成功, 基线失败, 进化时间, 观察成功, 观察失败)
       VALUES (?, ?, ?, ?, 0, 0)
       ON CONFLICT(file) DO UPDATE SET
         基线成功 = excluded.基线成功,
         基线失败 = excluded.基线失败,
         进化时间 = excluded.进化时间,
         观察成功 = 0,
         观察失败 = 0`
    )
    .run(file, 基线成功, 基线失败, Date.now())
}

/** 一次使用结果累加到观察期（仅当该技能存在进化基线时） */
export function 累加进化观察(file: string, 成功: boolean): void {
  获取数据库()
    .prepare(
      `UPDATE 技能进化基线表
       SET 观察成功 = 观察成功 + ?, 观察失败 = 观察失败 + ?
       WHERE file = ?`
    )
    .run(成功 ? 1 : 0, 成功 ? 0 : 1, file)
}

export interface 进化基线评估 {
  file: string
  基线成功: number
  基线失败: number
  观察成功: number
  观察失败: number
  进化时间: number
  基线失败率: number
  观察失败率: number
  改善: boolean | null
}

/** 取某技能的进化基线与观察结果；无基线返回 null */
export function 取进化基线(file: string): 进化基线评估 | null {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 技能进化基线表 WHERE file = ?')
    .get(file) as
    | { file: string; 基线成功: number; 基线失败: number; 进化时间: number; 观察成功: number; 观察失败: number }
    | undefined
  if (!行) return null
  const 基线总 = 行.基线成功 + 行.基线失败
  const 观察总 = 行.观察成功 + 行.观察失败
  const 基线失败率 = 基线总 > 0 ? 行.基线失败 / 基线总 : 0
  const 观察失败率 = 观察总 > 0 ? 行.观察失败 / 观察总 : null
  return {
    file: 行.file,
    基线成功: 行.基线成功,
    基线失败: 行.基线失败,
    观察成功: 行.观察成功,
    观察失败: 行.观察失败,
    进化时间: 行.进化时间,
    基线失败率,
    观察失败率: 观察失败率 ?? 0,
    改善: 观察失败率 === null ? null : 观察失败率 < 基线失败率
  }
}
