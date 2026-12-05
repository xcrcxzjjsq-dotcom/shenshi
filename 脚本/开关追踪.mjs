// 一次性审计脚本：追踪每个设置键是否在业务代码里被读取
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const root = process.cwd();
const keys = process.argv.slice(2);
const dirs = ['主进程', '共享', '渲染进程', '网关', 'MCP服务器'];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (['.ts', '.tsx', '.mjs', '.js', '.rs'].includes(extname(name))) out.push(p);
  }
  return out;
}

const files = dirs.flatMap((d) => walk(join(root, d)));
const cache = new Map();
for (const f of files) cache.set(f, readFileSync(f, 'utf8'));

const results = [];
for (const k of keys) {
  const hits = [];
  for (const [f, text] of cache) {
    const rel = f.replace(root + '\\', '').replace(root + '/', '');
    if (rel.includes('设置窗口') || rel.endsWith('设置\\零件.tsx')) continue;
    const n = text.split(k).length - 1;
    if (n > 0) hits.push(`${rel}:${n}`);
  }
  results.push({ key: k, total: hits.length, hits });
}

for (const r of results) {
  const flag = r.total === 0 ? '❌ 无任何读取' : r.total <= 1 ? '⚠️ 仅1处' : '✓';
  console.log(`${flag}\t${r.key}\t${r.total}\t${r.hits.slice(0, 4).join(' | ')}`);
}
