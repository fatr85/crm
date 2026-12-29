import { esc } from './util.js';
import { csrfField, emptyState } from './ui.js';
import { fmtJalali } from './time.js';

const STATUS = {
  open: { label: 'باز', className: 'badge-pending' },
  done: { label: 'تکمیل‌شده', className: 'badge-confirmed' },
};

export function todosPage({ csrf = '', todos = [], showAll = false, canViewAll = false }) {
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div><h2 class="section" style="margin:0">${showAll ? 'همه کارها' : 'کارهای من'}</h2><p class="hint">کارهای ایجادشده توسط ورک‌فلو‌ها و پیگیری‌های کلینیک</p></div>
    ${canViewAll ? `<a class="btn secondary" href="${showAll ? '/todos' : '/todos?all=1'}">${showAll ? 'کارهای من' : 'همه کارها'}</a>` : ''}
  </div>
  ${todos.length ? `<div class="tablewrap"><table><thead><tr><th>کار</th>${showAll ? '<th>مسئول</th>' : ''}<th>موعد</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
    ${todos.map(t => {
      const status = STATUS[t.status] || STATUS.open;
      const done = t.status === 'done';
      return `<tr><td><strong>${esc(t.title)}</strong>${t.body ? `<div class="hint">${esc(t.body)}</div>` : ''}<div class="hint">ایجاد: ${esc(fmtJalali(t.created_at, { withTime: true }))}</div></td>
      ${showAll ? `<td>${esc(t.assignee_name || '—')}</td>` : ''}
      <td>${t.due_at ? esc(fmtJalali(t.due_at, { withTime: true })) : '—'}</td>
      <td><span class="badge ${status.className}">${esc(status.label)}</span></td>
      <td><form method="post" action="/todos/${t.id}/${done ? 'reopen' : 'complete'}">${csrfField(csrf)}<button class="btn small ${done ? 'secondary' : ''}" type="submit">${done ? 'بازگرداندن' : 'تکمیل کار'}</button></form></td></tr>`;
    }).join('')}
  </tbody></table></div>` : emptyState('کاری برای نمایش وجود ندارد', 'وقتی یک ورک‌فلو برای شما کار ایجاد کند، اینجا نمایش داده می‌شود.')}
  </div>`;
}
