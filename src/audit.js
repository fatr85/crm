// ممیزی فقط‌افزودنی + اعلان درون‌سامانه‌ای
export function audit(db, { actor, action, entityType = '', entityId = null, before = null, after = null, ip = '', importance = 'low' }) {
  try {
    db.prepare(`INSERT INTO audit_logs(actor_id,actor_role,actor_name,action,entity_type,entity_id,before_json,after_json,ip,importance)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
      actor?.id ?? null, actor?.role ?? '', actor?.name ?? '', action, entityType, entityId,
      before == null ? null : JSON.stringify(before).slice(0, 4000),
      after == null ? null : JSON.stringify(after).slice(0, 4000),
      ip || '', importance);
  } catch { /* ممیزی نباید عملیات اصلی را بشکند؛ خطا در لاگ سرور */ console.error('audit failed', action); }
}
export function notify(db, userId, title, body = '') {
  if (!userId) return;
  db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)').run(userId, String(title).slice(0, 200), String(body).slice(0, 1000));
}
export function criticalAudit(db, actor, action, entityType, entityId, ip, after) {
  audit(db, { actor, action, entityType, entityId, ip, importance: 'high', after });
}
