# ۰۲ — طرح پایگاه داده

تمام جداول InnoDB و `utf8mb4`؛ تغییر ساختار فقط با Migration. جداول اصلی دارای شناسه، زمان ایجاد/به‌روزرسانی، حذف نرم در موارد لازم و `created_by` خواهند بود. برای هر موجودیت مرز کلینیک با `clinic_id` قابل توسعه باشد.

## گروه‌های موجودیت
- دسترسی: `users`, `roles`, `permissions`, `role_permission`, `user_role`
- تنظیمات/کلینیک: `clinics`, `settings`
- پزشکی: `doctors`, `doctor_schedules`, `doctor_customers`
- مشتری/حیوان: `customers`, `animal_species`, `animal_breeds`, `animals`, `animal_photos`, `animal_insurances`
- درمان: `diagnosis_catalog`, `medical_records`
- رزرو: `appointments`, `appointment_series`, `vaccine_types`, `booking_limits`, `holidays`, `closures`
- عملیات: `audit_logs`, `backup_logs`

## روابط و قیود مهم
مشتری یک‌به‌چند حیوان دارد؛ حیوان یک‌به‌چند پرونده و تصویر/بیمه؛ پزشک و مشتری رابطه چندبه‌چند دارند؛ نوبت به پزشک، مشتری و حیوان وابسته است. ایندکس ترکیبی روی `(doctor_id, starts_at)` و ایندکس‌های جستجوی متداول لازم است. جلوگیری از هم‌پوشانی در سرویس رزرو با تراکنش و قفل ردیف پزشک و بررسی زمان پایان شامل فاصله انجام شود؛ پایگاه داده نیز قیود FK و ایندکس‌های پشتیبان را اعمال کند.

`audit_logs` فقط‌افزودنی است و از مسیرهای عادی برنامه Update/Delete نمی‌پذیرد. تاریخ‌ها در DB میلادی و در رابط شمسی هستند.
