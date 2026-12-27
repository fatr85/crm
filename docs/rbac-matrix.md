# ماتریس مجوزها (RBAC)

نقش‌ها: `admin` (مدیر کلینیک)، `doctor` (پزشک)، `customer` (مشتری). مجوزها در جدول `permissions` و نگاشت در `role_permission` (migration 0001) هستند. **هر بررسی در سرور انجام می‌شود؛ پنهان‌کردن دکمه کافی نیست.**

| مجوز | admin | doctor | customer | یادداشت |
|---|:-:|:-:|:-:|---|
| customers.manage | ✔ | | | مشتری کلینیک/پت‌شاپ |
| animals.manage | ✔ | | | |
| animals.view_own | | | ✔ | فقط حیوانات مالک |
| medical.write_own | | ✔ | | فقط بیماران مرتبط با پزشک |
| medical.read_assigned | | ✔ | | پرونده دیگر پزشکان/حیوانات دیگران ممنوع |
| appointments.manage_all | ✔ | | | تقویم تجمیعی |
| appointments.manage_own | | ✔ | | نوبت‌های خود پزشک |
| appointments.book_self | | | ✔ | فقط برای حیوانات خود |
| schedule.manage_all | ✔ | | | |
| schedule.manage_own | | ✔ | | |
| users.manage | ✔ | | | |
| settings.manage | ✔ | | | |
| reports.view | ✔ | | | |
| audit.view | ✔ | | | |
| backup.manage | ✔ | | | |
| profile.view_own | ✔ | ✔ | ✔ | |

**ممنوعیت صریح:** دسترسی هر کاربر به پرونده حیوان دیگران (شامل پزشکان غیرمرتبط و مشتریان دیگر) در هر حالتی ممنوع است. اجرای این قاعده در لایه سرویس فاز ۲/۳ پیاده‌سازی و تست می‌شود؛ در این مرحله فقط نگاشت مجوزها و قیود DB آماده است.
