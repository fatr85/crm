# فاز ۱۰ — امنیت و استقرار

## هدف فاز
Web Installer بدون SSH، قفل پس از نصب، حفاظت فایل‌های حساس، بسته‌بندی vendor/assets، مستندات استقرار و QA نهایی.

## Phase Test Plan
- P10-A: نصب‌کننده قبل از قفل در دسترس و بعد از قفل مسدود است.
- P10-B: اعتبارسنجی ورودی نصب و ساخت Admin/نقش‌ها/تنظیمات انجام می‌شود.
- P10-C: نصب SQLite در مسیر موقت با migration واقعی و بدون shell انجام می‌شود.
- P10-D: فایل‌های root/public حساس حفاظت می‌شوند.
- P10-E: بسته توزیع شامل vendor و assets ساخته و فهرست می‌شود.
- P10-F: API حساس throttled است و عکس خصوصی فقط با مالکیت قابل‌خواندن/جایگزینی/حذف است.

## تسک‌ها
| ID | عنوان | Agent | وضعیت |
|---|---|---|---|
| P10-T01 | Web Installer و قفل | Backend/DevOps | In Progress |
| P10-T02 | .htaccess و hardening | Security/DevOps | Todo |
| P10-T03 | Release ZIP و QA | DevOps/QA | Todo |

## نتیجه آزمون و Review
تست‌ها پیش از پیاده‌سازی نوشته شده‌اند. آزمون cPanel واقعی و پوشش Xdebug/PCOV در این sandbox انجام نشده و عدد ساختگی گزارش نمی‌شود.
