const Database = require("better-sqlite3");
for (const p of process.argv.slice(2)) {
  try {
    const db = new Database(p, { readonly: true });
    const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='网关用量表'").all();
    const c = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get();
    console.log((t.length ? "有死表" : "无死表") + " | 表数 " + c.c + " | " + p);
    db.close();
  } catch (e) { console.log("打开失败 | " + p + " | " + e.message); }
}
