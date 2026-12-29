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
- اتوماسیون (فاز ۰۹): `actions`, `workflows`, `workflow_runs`
- زمان‌بندی اتوماسیون (فاز ۱۰): `workflow_schedules`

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
    users ||--o{ actions : "تعریف‌کنندهٔ اکشن"
    users ||--o{ workflows : "تعریف‌کنندهٔ ورک‌فلو"
    workflows ||--o{ workflow_runs : "اجراهای ورک‌فلو"
    workflows ||--o| workflow_schedules : "آخرین اجرای زمان‌بندی‌شده"
```

## جداول اتوماسیون (فاز ۰۹)

### `actions` — کتابخانهٔ اکشن
| ستون | نوع | توضیح |
|---|---|---|
| `id` | INTEGER PK | شناسه |
| `name` | TEXT NOT NULL | نام یکتا (در محدودهٔ اکشن‌های حذف‌نشده) |
| `description` | TEXT | توضیح |
| `entity_type` | TEXT CHECK | یکی از `appointment`، `customer`، `animal`، `medical_record` |
| `effect` | TEXT CHECK | یکی از `transition_status`، `add_note`، `notify`، `assign_doctor`، `set_flag` |
| `config_json` | TEXT | پیکربندی اثر (JSON) |
| `is_active` | INTEGER | فعال/غیرفعال |
| `created_by`, `deleted_at`, `created_at`, `updated_at` | — | ردگیری و حذف نرم |

ایندکس: `idx_actions_active(is_active, deleted_at)`.

### `workflows` — قواعد خودکار
| ستون | نوع | توضیح |
|---|---|---|
| `id` | INTEGER PK | شناسه |
| `name` | TEXT NOT NULL | نام یکتا |
| `description` | TEXT | توضیح |
| `event` | TEXT NOT NULL | رویداد محرک (مثلاً `appointment.created`) |
| `conditions_json` | TEXT | آرایهٔ شرط‌ها (JSON) — با AND ترکیب می‌شوند |
| `steps_json` | TEXT | آرایهٔ گام‌ها (JSON) — به‌ترتیب اجرا می‌شوند |
| `schedule_kind` | TEXT | نوع زمان‌بندی: `daily` / `interval` / NULL |
| `schedule_time` | TEXT | ساعت اجرا به وقت تهران (`HH:MM`) — فقط برای `daily` |
| `schedule_interval_minutes` | INTEGER | فاصلهٔ اجرا به دقیقه — فقط برای `interval` (۱ تا ۴۳۲۰۰) |
| `is_active` | INTEGER | فعال/غیرفعال |
| `created_by`, `deleted_at`, `created_at`, `updated_at` | — | ردگیری و حذف نرم |

ایندکس: `idx_workflows_event(event, is_active, deleted_at)`.

قاعدهٔ سازگاری: رویداد `scheduled.daily`/`scheduled.interval` **بدون** `schedule_kind` معتبر پذیرفته نمی‌شود و برعکس، قاعدهٔ رویدادمحور **نباید** زمان‌بندی داشته باشد (خطای فارسی).

### `workflow_schedules` — آخرین اجرای قواعد زمان‌بندی‌شده
| ستون | نوع | توضیح |
|---|---|---|
| `workflow_id` | INTEGER PK | قاعده (ارجاع به `workflows` با حذف آبشاری) |
| `last_run_at` | TEXT | زمان UTC آخرین اجرای موفق/ناموفق |
| `last_run_date` | TEXT | تاریخ تهران آخرین اجرا (`YYYY-MM-DD`) — مبنای «حداکثر یک‌بار در روز» |

قاعدهٔ «بازه‌ای» فاصله را از `last_run_at` می‌سنجد؛ نبودِ این سطر یعنی هنوز اجرایی نبوده و قاعده در نخستین چرخه سررسید است.

### `workflow_runs` — تاریخچهٔ اجرای ورک‌فلو
| ستون | نوع | توضیح |
|---|---|---|
| `id` | INTEGER PK | شناسه |
| `workflow_id` | INTEGER | قاعدهٔ اجراشده |
| `workflow_name` | TEXT | نام قاعده در لحظهٔ اجرا (تغییر نام بعدی را تغییر نمی‌دهد) |
| `event` | TEXT | رویداد |
| `entity_type`, `entity_id` | TEXT/INTEGER | موجودیت هدف |
| `status` | TEXT CHECK | `success` / `failed` / `skipped` |
| `error` | TEXT | پیام خطا در صورت ناموفقی |
| `actor_id`, `ip`, `created_at` | — | ردگیری |

ایندکس‌ها: `idx_wfruns_wf(workflow_id, created_at)` و `idx_wfruns_entity(entity_type, entity_id)`.

> تاریخچهٔ اجرا حذف نمی‌شود (append-only در عمل) و حذف نرم ورک‌فلو، تاریخچهٔ قبلی را از بین نمی‌برد.

## قیود ضد هم‌پوشانی و append-only (شواهد DB)
- تریگر `trg_appt_no_overlap_insert/update`: درج/به‌روزرسانی نوبت `pending/confirmed` متداخل با نوبت فعال همان پزشک در سطح DB با `RAISE(ABORT)` رد می‌شود (تست: `booking.test.js`).
- تریگر بافر استراحت در سرویس رزرو اعمال می‌شود و تراکنش `BEGIN IMMEDIATE` نوشتن را سریال می‌کند.
- تریگرهای `trg_audit_no_update/delete`: هر UPDATE/DELETE روی `audit_logs` در DB رد می‌شود (تست).
- حذف مشتری/حیوان/پرونده نرم است (`deleted_at`)؛ `audit_logs` و تاریخچه انتساب حذف نمی‌شوند.

## نگاشت MySQL (در صورت مهاجرت از SQLite)
همه جداول با `utf8mb4` و InnoDB قابل انتقال‌اند؛ `AUTOINCREMENT` ← `AUTO_INCREMENT`، تریگرها با رویدادهای معادل MySQL بازنویسی می‌شوند. در نسخه تحویلی، SQLite داخلی Node استفاده شده تا روی cPanel بدون نیاز به ساخت DB جداگانه و بدون SSH کار کند — تصمیم در ADR-003.
