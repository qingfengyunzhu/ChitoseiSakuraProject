/**
 * 简易白名单管理命令行工具：
 *   node src/admin.mjs list
 *   node src/admin.mjs add <QQ> <昵称> <初始密码> [admin|member] [charId]
 *   node src/admin.mjs assign <QQ> <charId>
 *   node src/admin.mjs reset-password <QQ> <新密码>
 *   node src/admin.mjs unbind <QQ>
 *   node src/admin.mjs remove <QQ>
 */
import { hashPassword, loadCharacterCatalog, openDatabase } from "./db.mjs";

const db = openDatabase(process.env.CAMPUS_DB_PATH || undefined);
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "list") {
  const rows = db
    .prepare(
      "SELECT qq, nickname, role, bound_char_id, must_change_password FROM users ORDER BY created_at ASC",
    )
    .all();
  console.table(rows);
} else if (cmd === "add") {
  const [qq, nickname, password, role = "member", charId = null] = args;
  if (!qq || !nickname || !password) {
    console.error("用法: node src/admin.mjs add <QQ> <昵称> <初始密码> [admin|member] [charId]");
    process.exit(1);
  }
  db.prepare(
    `
    INSERT INTO users (qq, nickname, password_hash, role, bound_char_id, must_change_password, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(qq) DO UPDATE SET
      nickname = excluded.nickname,
      password_hash = excluded.password_hash,
      role = excluded.role,
      bound_char_id = COALESCE(excluded.bound_char_id, users.bound_char_id)
  `,
  ).run(qq, nickname, hashPassword(password), role === "admin" ? "admin" : "member", charId || null, Date.now());
  console.log(`已添加/更新白名单用户: ${qq} (${nickname})${charId ? ` -> ${charId}` : ""}`);
} else if (cmd === "assign") {
  const [qq, charId] = args;
  if (!qq || !charId) {
    console.error("用法: node src/admin.mjs assign <QQ> <charId>");
    process.exit(1);
  }
  const catalog = loadCharacterCatalog();
  if (!catalog.some((c) => c.charId === charId)) {
    console.error(`无效的角色 ID: ${charId}`);
    process.exit(1);
  }
  db.prepare("UPDATE users SET bound_char_id = NULL WHERE bound_char_id = ?").run(charId);
  db.prepare("UPDATE users SET bound_char_id = ? WHERE qq = ?").run(charId, qq);
  console.log(`已为 ${qq} 预分配角色: ${charId}`);
} else if (cmd === "reset-password") {
  const [qq, newPassword] = args;
  if (!qq || !newPassword) {
    console.error("用法: node src/admin.mjs reset-password <QQ> <新密码>");
    process.exit(1);
  }
  db.prepare(
    "UPDATE users SET password_hash = ?, must_change_password = 1 WHERE qq = ?",
  ).run(hashPassword(newPassword), qq);
  db.prepare("DELETE FROM sessions WHERE qq = ?").run(qq);
  console.log(`已重置 ${qq} 的密码并清除旧登录态`);
} else if (cmd === "unbind") {
  const [qq] = args;
  if (!qq) {
    console.error("用法: node src/admin.mjs unbind <QQ>");
    process.exit(1);
  }
  db.prepare("UPDATE users SET bound_char_id = NULL WHERE qq = ?").run(qq);
  console.log(`已解绑 ${qq} 的专属角色`);
} else if (cmd === "remove") {
  const [qq] = args;
  if (!qq) {
    console.error("用法: node src/admin.mjs remove <QQ>");
    process.exit(1);
  }
  db.prepare("DELETE FROM users WHERE qq = ?").run(qq);
  console.log(`已从白名单移除 ${qq}`);
} else {
  console.log(`千岁樱女高白名单管理 CLI:
  node src/admin.mjs list
  node src/admin.mjs add <QQ> <昵称> <初始密码> [admin|member] [charId]
  node src/admin.mjs assign <QQ> <charId>
  node src/admin.mjs reset-password <QQ> <新密码>
  node src/admin.mjs unbind <QQ>
  node src/admin.mjs remove <QQ>`);
}
