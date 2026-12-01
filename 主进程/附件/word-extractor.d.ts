declare module 'word-extractor' {
  export interface Word文档 {
    getBody(): string
    getFootnotes(): string
    getEndnotes(): string
    getHeaders(): string
    getFooters(): string
  }

  export default class WordExtractor {
    extract(文件: string | Buffer): Promise<Word文档>
  }
}
