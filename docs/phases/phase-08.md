# فاز ۸ — بکاپ خودکار

## هدف فاز
بکاپ روزانه دیتابیس و فایل‌های آپلودی با PHP/PDO، ZIP، نگهداری نسخه‌ها، لاگ وضعیت و ارسال اختیاری Telegram/Bale از طریق Cron cPanel.

## Phase Test Plan
- P8-A: بکاپ ZIP شامل SQL و فایل‌ها ساخته و لاگ می‌شود.
- P8-B: نسخه‌های قدیمی مطابق retention حذف می‌شوند.
- P8-C: Adapter پیام‌رسان با fake تست می‌شود و بدون token شبکه فراخوانی نمی‌شود.
- P8-D: بکاپ دستی فقط با مجوز مدیر possible است.

## تسک‌ها
| ID | عنوان | Agent | وضعیت |
|---|---|---|---|
| P8-T01 | سرویس PDO/ZIP و مدل لاگ | Backend/DevOps | In Progress |
| P8-T02 | Messenger adapters و retention | Backend | Todo |
| P8-T03 | Cron و صفحه بکاپ دستی | DevOps/Frontend | Todo |

## نتیجه آزمون و Review
تست‌ها پیش از پیاده‌سازی ثبت شده‌اند؛ restore روی cPanel در فاز ۱۰ تست می‌شود.
