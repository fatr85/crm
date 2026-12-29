# مستند API و قراردادهای HTTP

سامانه عمدتاً Server-Rendered است؛ «API» یعنی قراردادهای فرم/HTTPی بین مرورگر و سرور. همه مسیرها، جز موارد عمومی پایین، نیازمند نشست معتبر و مجوز سمت سرورند.

## مسیرهای عمومی
| مسیر | روش | توضیح |
|---|---|---|
| `/login` | GET/POST | ورود؛ CSRF پیش‌نشست؛ قفل حساب پس از تلاش ناموفق |
| `/install` | GET/POST | ویزارد نصب؛ فقط پیش از قفل نصب فعال است |
| `/health` | GET | ‏`{status:'ok', installed:boolean}` — بدون داده عملیاتی |
| `/brand/logo` | GET | لوگوی وایت‌لیبل در صورت تنظیم |

پیش از نصب، همه مسیرهای دیگر به `/install` هدایت می‌شوند.

## احراز و نشست
- کوکی نشست `vc_session` ‏(HttpOnly، SameSite=Lax، Secure روی HTTPS)؛ نشست سمت سرور در جدول `sessions` با انقضای تنظیم‌پذیر (`session_lifetime_hours`).
- رمزها با scrypt (N=16384) هش می‌شوند؛ هرگز متن ساده ذخیره/لاگ نمی‌شود.
- همه POSTها نیازمند فیلد `_csrf` هستند (توکن HMAC از روی نشست؛ برای ورود/نصب از کوکی موقت `vc_pre`). نبود/نامعتبر بودن توکن ⇒ ۴۰۳.

## نقش‌ها و خانه پیش‌فرض
| نقش | خانه | پنل مجاز | ممنوع نمونه |
|---|---|---|---|
| `admin` مدیر | `/admin` | همه | — |
| `doctor` پزشک | `/doctor` | `/doctor/*` | تنظیمات، بکاپ، مانیتورینگ |
| `customer` مشتری | `/customer` | `/customer/*` | همه پنل‌های دیگر |
| `receptionist` پذیرش | `/admin/customers` | `/admin/*` محدود | تنظیمات، بکاپ، گزارش، مانیتورینگ، پزشکان |

گارد پیشوند پنل (`/admin` = مدیر/پذیرش، `/doctor` = پزشک، `/customer` = مشتری) و درون هر هندلر بررسی مجوز/مالکیت انجام می‌شود. حیوان/پرونده خارج از دامنه برای مشتری و پزشک غیرمنتسب با **۴۰۴** پاسخ داده می‌شود تا وجود داده افشا نشود.

## قراردادهای اصلی فرم‌ها
- `POST /customer/animals/new` (multipart): `name*`, `species_id`, `breed_text`, `sex`, `birth_date` (میلادی)، `weight_kg`, `color`, `microchip`, `allergies`, `notes`, `photo` (JPG/PNG/WebP تا ۴MB، بررسی magic bytes). سقف حیوان ویزیت‌نشده برای مشتری اعمال می‌شود.
- `POST /{doctor|customer|admin}/book`: `doctor_id*`, `animal_id*`, `starts_at*` (ISO UTC از اسلات)، `reason`، و برای سری: `is_series=1, vaccine_type_id, interval_type(monthly|yearly|custom), interval_days, series_count`. پاسخ خطا: ۴۲۲ با پیام فارسی.
- `POST /doctor/appointments/:id/transition` و `/admin/appointments/:id/transition`: `to=confirmed|done|cancelled|no_show` (+`reason`). انتقال نامعتبر ⇒ ۴۲۲؛ بازیگر غیرمجاز ⇒ ۴۰۳؛ مهلت لغو مشتری ⇒ ۴۲۲.
- `POST /customer/appointments/:id/cancel`: لغو توسط مشتری با مهلت تنظیم‌پذیر.
- `POST /series/:id/cancel`: لغو کل سری واکسن (مالک سری/پزشک سری/مدیر/پذیرش).
- `POST /doctor/animals/:id/medical`: `title*`, `catalog_id`, `visit_at`, `symptoms`, `diagnosis`, `treatment`, `prescription`, `follow_up` — اولین ویزیت حیوان را ویزیت‌شده می‌کند.
- `GET /admin/reports?format=csv` و `GET /admin/monitoring?format=csv`: خروجی CSV ‏(UTF-8 BOM) با همان فیلترهای صفحه.
- `GET /animals/:id/photo`: فقط مالک/پزشک مرتبط/مدیر/پذیرش؛ `Cache-Control: private, no-store`.
- `POST /admin/backups/create`: `encrypt=1` و/یا `send=1`. دانلود: `GET /admin/backups/download?name=clinic-backup-...` (فقط مدیر).

## اکشن‌ها و ورک‌فلوها (فاز ۰۹ — فقط مدیر)

### پنل اکشن‌ها
| مسیر | متد | توضیح |
|---|---|---|
| `/admin/actions` | GET | فهرست اکشن‌ها + فرم ایجاد + فرم اجرای گروهی |
| `/admin/actions` | POST | ایجاد اکشن: `name*`, `entity_type*` (`appointment`\|`customer`\|`animal`\|`medical_record`), `effect*` (`transition_status`\|`add_note`\|`notify`\|`assign_doctor`\|`set_flag`), `config_json*` (شیء JSON), `description` |
| `/admin/actions/:id/toggle` | POST | فعال/غیرفعال کردن اکشن |
| `/admin/actions/:id/delete` | POST | حذف نرم اکشن |
| `/admin/actions/run` | GET | فرم اجرای گروهی (`action_id`, `target_ids`) |
| `/admin/actions/run` | POST | اجرا: `action_id*`, `target_ids` (کاما‌جدا) یا `where_mode` (`pending`\|`confirmed`\|`all`), و `dry_run=1` برای پیش‌نمایش بدون تغییر |

پاسخ اجرا: هدایت به `/admin/actions?ok=...` با خلاصهٔ «انجام شد: N رکورد، ناموفق: M رکورد»؛ در صورت خطا `?err=...` با پیام فارسی.

### پنل ورک‌فلوها
| مسیر | متد | توضیح |
|---|---|---|
| `/admin/workflows` | GET | فهرست ورک‌فلوها + فرم ایجاد + تاریخچهٔ اجرا |
| `/admin/workflows` | POST | ایجاد: `name*`, `event*`، `conditions_json` (آرایهٔ JSON)، `steps_json*` (آرایهٔ JSON)، `description`، و در صورت رویداد زمان‌بندی‌شده: `schedule_kind` (`daily`\|`interval`)، `schedule_time` (`HH:MM` برای `daily`)، `schedule_interval_minutes` (برای `interval`) |
| `/admin/workflows/:id/toggle` | POST | فعال/غیرفعال کردن |
| `/admin/workflows/:id/delete` | POST | حذف نرم (تاریخچهٔ اجرا حفظ می‌شود) |

**رویدادها:** `appointment.created`، `appointment.status_changed`، `appointment.cancelled`، `customer.created`، `customer.updated`، `animal.created`، `medical_record.created`، `scheduled.daily`، `scheduled.interval`

**زمان‌بندی (فاز ۱۰):** برای `scheduled.daily` ساعت `HH:MM` **به وقت تهران** و برای `scheduled.interval` فاصلهٔ `schedule_interval_minutes` (۱ تا ۴۳۲۰۰) لازم است. رویداد `scheduled.*` بدون زمان‌بندی و رویداد رویدادمحور **همراه** زمان‌بندی هر دو رد می‌شوند (پیام خطای فارسی). اجرای این قواعد از راه `node server.js --cron` (cron job هاست) انجام می‌شود.

**شرط:** `{field, op, value}` با `op` ∈ `eq`، `ne`، `in`، `contains`، `gt`، `gte`، `lt`، `lte`، `exists`. همهٔ شرط‌ها با AND ترکیب می‌شوند؛ فهرست خالی یعنی همهٔ رکوردها.

**گام:** `{type, config}` با `type` ∈ `transition_status`، `add_note`، `notify`، `run_action`، `send_messenger`. گام‌ها به‌ترتیب اجرا می‌شوند؛ خطای یک گام اجرا را `failed` می‌کند ولی عملیات اصلی را نمی‌شکند.

**گام `send_messenger`:** `config.text` متن پیام است و می‌تواند از قالب‌های `${name}`، `${phone}`، `${email}` و سایر فیلدهای موجودیت استفاده کند. پیام به «شناسهٔ چت» ثابتِ تنظیمات پیام‌رسان فرستاده می‌شود و در `workflow_runs` با وضعیت `success`/`failed` ثبت می‌گردد.

### پنل پیام‌رسان (فاز ۱۰)
| مسیر | متد | توضیح |
|---|---|---|
| `/admin/messenger` | GET | وضعیت اتصال، فرم ارسال پیام آزمایشی، فرم نشانی پایهٔ API |
| `/admin/messenger/test` | POST | ارسال پیام آزمایشی: `message*` — نتیجه به `/admin/messenger?ok=...` یا `?err=...` (فارسی) هدایت می‌شود |
| `/admin/messenger/api-base` | POST | ذخیرهٔ نشانی پایهٔ API: `api_base` (خالی = سرویس پیش‌فرض؛ باید با `http://` یا `https://` شروع شود) |

همهٔ سه مسیر **فقط برای نقش مدیر** است و به CSRF نیاز دارد. توکن پیام‌رسان هرگز در پاسخ HTML به‌صورت خام نمایش داده نمی‌شود (پوشانده: `123:•••BC`).

### ویزارد نصب (عمومی، فقط پیش از نصب)
| مسیر | متد | توضیح |
|---|---|---|
| `/install` | GET | ویزارد؛ `?step=env\|database\|clinic\|admin\|done` |
| `/install` | POST | `step=env` (تأیید بررسی محیط)، `step=database` (`db_path`)، `step=clinic` (`clinic_name*`, `clinic_phone`, `clinic_address`)، `step=admin` (`admin_name*`, `admin_email*`, `admin_password*`, `admin_password2*`, `seed_demo`) |

پس از نصب موفق: `installed=1` + فایل `data/installed.lock` ساخته می‌شود و `/install` به `/login` هدایت می‌شود (اجرای مجدد غیرممکن). پیش از نصب، همهٔ مسیرهای دیگر به `/install` هدایت می‌شوند.

## وضعیت‌های نوبت
`pending` (در انتظار تأیید) → `confirmed` (تأییدشده) → `done`/`cancelled`/`no_show`. انتقال‌های خارج از این چرخه رد می‌شوند.

## خطاهای رایج
| کد | معنا |
|---|---|
| 302 | هدایت (مهمان به ورود، موفقیت فرم‌ها به صفحه مقصد با `?ok=`) |
| 400 | ورودی نامعتبر صفحه‌ای |
| 401 | نشست نامعتبر/منقضی یا رمز اشتباه (با پیام فارسی در صفحه ورود) |
| 403 | CSRF نامعتبر یا مجوز ناکافی |
| 404 | یافت نشد (شامل داده خارج از دامنه برای عدم افشا) |
| 422 | قاعده دامنه نقض شده (تداخل، خارج شیفت، تعطیلی، سقف، مهلت لغو، انتقال نامعتبر) |
| 413 | بدنه بیش از ۸MB |

## زمان و تقویم
ذخیره‌سازی: ISO-8601 ‏UTC در DB. نمایش: شمسی با `Asia/Tehran`. ورودی تاریخ در فرم‌ها شمسی (`1405/10/06`) با ارقام فارسی یا انگلیسی؛ تولد/اعتبار بیمه در فرم میلادی (`type=date`) و نمایش شمسی.
