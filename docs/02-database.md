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

## ERD (نسخه اجراشده — SQLite، معادل MySQL با همین روابط)

```mermaid
erDiagram
    users ||--o{ doctor_customers : "پزشک منتسب"
    users ||--o{ animals : "مالک (مشتری)"
    users ||--o{ doctor_schedules : "شیفت پزشک"
    users ||--o{ medical_records : "ثبت‌کننده ویزیت"
    users ||--o{ appointments : "پزشک/مشتری/ثبت‌کننده"
    users ||--o| doctor_profiles : "پروفایل پزشک"
    users ||--o| customer_profiles : "پروفایل مشتری"
    users ||--o| booking_limits : "سقف شخصی"
    species ||--o{ breeds : "نژادها"
    species ||--o{ animals : "گونه حیوان"
    animals ||--o{ insurances : "بیمه/شناسنامه"
    animals ||--o{ medical_records : "پرونده پزشکی"
    animals ||--o{ appointments : "نوبت‌ها"
    animals ||--o{ appointment_series : "سری واکسن"
    appointment_series ||--o{ appointments : "رخدادهای سری"
    vaccine_types ||--o{ appointment_series : "نوع واکسن"
    users ||--o{ holidays : "تعطیلی اختصاصی (اختياري)"
    users ||--o{ sessions : "نشست‌ها"
    users ||--o{ notifications : "اعلان‌ها"
    users ||--o{ audit_logs : "رویدادهای ممیزی"
    users ||--o{ backup_logs : "اجراهای بکاپ"
```

## قیود ضد هم‌پوشانی و append-only (شواهد DB)
- تریگر `trg_appt_no_overlap_insert/update`: درج/به‌روزرسانی نوبت `pending/confirmed` متداخل با نوبت فعال همان پزشک در سطح DB با `RAISE(ABORT)` رد می‌شود (تست: `booking.test.js`).
- تریگر بافر استراحت در سرویس رزرو اعمال می‌شود و تراکنش `BEGIN IMMEDIATE` نوشتن را سریال می‌کند.
- تریگرهای `trg_audit_no_update/delete`: هر UPDATE/DELETE روی `audit_logs` در DB رد می‌شود (تست).
- حذف مشتری/حیوان/پرونده نرم است (`deleted_at`)؛ `audit_logs` و تاریخچه انتساب حذف نمی‌شوند.

## نگاشت MySQL (در صورت مهاجرت از SQLite)
همه جداول با `utf8mb4` و InnoDB قابل انتقال‌اند؛ `AUTOINCREMENT` ← `AUTO_INCREMENT`، تریگرها با رویدادهای معادل MySQL بازنویسی می‌شوند. در نسخه تحویلی، SQLite داخلی Node استفاده شده تا روی cPanel بدون نیاز به ساخت DB جداگانه و بدون SSH کار کند — تصمیم در ADR-003.
