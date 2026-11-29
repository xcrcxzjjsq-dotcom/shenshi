/** pdf-parse 没有自带类型声明，这里补一个最小可用声明 */
declare module 'pdf-parse' {
  interface PDF解析结果 {
    text: string
    numpages: number
    info?: Record<string, unknown>
  }

  function pdfParse(缓冲: Buffer, 选项?: Record<string, unknown>): Promise<PDF解析结果>

  export = pdfParse
}
