# طرح پایگاه داده (پیشنهادی؛ هنوز Migration تولیدی ندارد)

تمام جداول دامنه InnoDB و `utf8mb4`، کلید خارجی و ایندکس متناسب با queryها. جداول اصلی دارای `created_at`, `updated_at`, `deleted_at` در صورت نیاز و `created_by` هستند. شناسه شعبه (`clinic_id`) برای توسعه آینده پیش‌بینی شود.

## موجودیت‌ها
- هویت: `users`, `roles`, `permissions`, `role_permission`, `user_role`.
- تنظیمات/کلینیک: `clinics`, `settings` (کلید، مقدار، نوع، محدوده).
- پزشک: `doctors`, `doctor_schedules`, `doctor_customers`, `holidays`, `closures`.
- مشتری/حیوان: `customers`, `animal_species`, `animal_breeds`, `animals`, `animal_photos`, `animal_insurances`.
- درمان: `diagnosis_catalog`, `medical_records` (animal_id, doctor_id, author_id, timestamps).
- رزرو: `appointments`, `appointment_series`, `booking_limits`, `vaccine_types`.
- عملیات: `audit_logs`, `backup_logs`.

## قیود طراحی مهم
- یکتایی ارتباط حساب↔پروفایل و کلیدهای خارجی با سیاست حذف محافظه‌کارانه.
- ایندکس `appointments(doctor_id, starts_at, ends_at, status)`، `animals(customer_id, deleted_at)` و ایندکس‌های فیلتر log.
- MySQL/MariaDB قید exclusion برای بازه‌های زمانی ندارد؛ جلوگیری قطعی از هم‌پوشانی با تراکنش، قفل ردیف پزشک/منبع تقویم و query بازه‌ای انجام شود. همه مسیرهای ایجاد/تغییر نوبت باید از یک سرویس واحد عبور کنند.
- Soft delete برای مشتری، حیوان و سوابقی که قانوناً باید نگهداری شوند؛ لاگ audit حذف/ویرایش نمی‌شود.
- audit شامل actor، action، entity، شناسه، قبل/بعد حداقلی، زمان، IP و سطح اهمیت؛ داده حساس مانند رمز/توکن هرگز ثبت نشود.

ERD و DDL پس از فازهای دیتابیس به‌روز می‌شوند؛ این سند به‌تنهایی شِمای قابل اجرا نیست.
