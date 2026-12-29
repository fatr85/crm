# مستند API و قراردادهای HTTP

سامانه عمدتاً Server-Rendered است؛ «API» یعنی قراردادهای فرم/HTTPی بین مرورگر و سرور. همه مسیرها، جز موارد عمومی پایین، نیازمند نشست معتبر و مجوز سمت سرورند.

## مسیرهای عمومی
| مسیر | روش | توضیح |
|---|---|---|
| `/login` | GET/POST | ورود؛ CSRF پیش‌نشست؛ قفل حساب پس از تلاش ناموفق |
| `/install` | GET/POST | ویزارد نصب ۶ مرحله‌ای (`?step=1..6`، `wizard=1`)؛ پیش از قفل نصب فعال است. مسیر تک‌مرحله‌ای قدیمی هم پشتیبانی می‌شود |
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


## لایه CRM عمومی (مجوز: `crm.view` برای مشاهده، `crm.manage` برای تغییر)
| مسیر | روش | توضیح |
|---|---|---|
| `/crm` | GET | داشبورد CRM: KPI، قیف، وظایف، فعالیت‌ها، اجراهای اخیر (`?pipeline=`) |
| `/crm/contacts` | GET | فهرست/جستجو/فیلتر مخاطبین (`q`, `status`, `company`) |
| `POST /crm/contacts/new` | POST | `name*`, `email`, `phone`, `job_title`, `company_id`, `owner_id`, `source`, `status`, `score`, `notes` |
| `/automation/queue` | GET | فهرست صف تأخیر/تلاش مجدد (`status=pending\|done\|failed`) |
| `POST /automation/queue/:id/{retry\|cancel}` | POST | اجرای فوری یا لغو آیتم صف (فقط مدیر، ثبت در ممیزی) |
| `POST /admin/customers/:id/activities` | POST | ثبت فعالیت CRM مشتری: `kind` (call/message/note/followup/meeting)، `subject*`، `body` — مدیر/پذیرش؛ اجرای تریگر `customer_activity.created` |
| `POST /admin/customers/:id/activities` | POST | ثبت فعالیت CRM مشتری: `kind` (call/message/note/followup/meeting)، `subject*`، `body` — مدیر/پذیرش؛ اجرای تریگر `customer_activity.created` |
| `POST /crm/import-customers` | POST | ساخت/پیوند همه مشتریان کلینیک بدون مخاطب؛ پاسخ: redirect با پیام تعداد (`crm.manage`) |
| `GET /crm/{contacts,leads,deals,tasks}/export.csv` | GET | خروجی CSV با همان فیلترهای فهرست؛ BOM + سرستون فارسی؛ نیازمند `crm.view` و ثبت در ممیزی |
| `/crm/contacts/:id` | GET | پروفایل + معاملات + وظایف + برچسب + تایم‌لاین |
| `POST /crm/contacts/:id/{note|tag|delete}` | POST | یادداشت (`kind`, `body`)، برچسب (`tag`)، حذف نرم |
| `/crm/companies`, `POST /crm/companies/new`, `/crm/companies/:id`, `POST /crm/companies/:id/{delete}` | — | مدیریت شرکت‌ها |
| `/crm/leads` | GET | فهرست سرنخ‌ها (`q`, `status`) |
| `POST /crm/leads/new` | POST | `name*`, `email`, `phone`, `company_name`, `source`, `status`, `score`, `owner_id`, `notes` |
| `POST /crm/leads/:id/status` | POST | `status` (به‌جز `converted`) — تریگر `lead.status_changed` |
| `POST /crm/leads/:id/convert` | POST | تبدیل یک‌باره به مخاطب + معامله؛ خطای ۴۰۹ در تکرار |
| `/crm/deals` | GET | برد Kanban + فهرست (`pipeline`, `status`, `q`) |
| `/crm/deals/new`, `POST /crm/deals/new` | GET/POST | `title*`, `contact_id`, `company_id`, `pipeline_id`, `stage_id`, `amount`, `currency`, `expected_close_j` (شمسی), `owner_id`, `source` |
| `/crm/deals/:id` | GET | جزئیات + وظایف + تایم‌لاین |
| `POST /crm/deals/:id/{edit|stage|close|note|delete}` | POST | ویرایش، تغییر مرحله (`stage_id`)، بستن (`status=won|lost`, `reason`)، یادداشت (+`also_task`, `task_due_j`)، حذف نرم |
| `/crm/tasks` | GET | وظایف (`status=open|done|`, `assignee`) |
| `POST /crm/tasks/new`, `POST /crm/tasks/:id/complete` | POST | ساخت و تکمیل وظیفه (`due_j` شمسی) |
| `/crm/pipelines` | GET | مدیریت قیف‌ها و مراحل |
| `POST /crm/pipelines/new`, `/crm/pipelines/:id/default`, `/crm/pipelines/:id/stages/new` | POST | ساخت قیف، تعیین پیش‌فرض، افزودن مرحله |

خطاهای دامنه (اعتبارسنجی) به‌صورت ریدایرکت با `?err=` پیام فارسی برمی‌گردند؛ نبود مجوز ۴۰۳ و نبود رکورد ۴۰۴ است.

## موتور اتوماسیون (مجوز: `automation.manage` — فقط مدیر)
| مسیر | روش | توضیح |
|---|---|---|
| `/automation` | GET | فهرست ورک‌فلوها، آمار ۲۴ ساعت و گالری قالب‌ها |
| `/automation/new` | GET/POST | ساخت ورک‌فلو؛ `entity`, `trigger_key`, `match_mode=all|any`, `conditions_json`, `actions_json`, `is_active` |
| `/automation/:id` | GET | جزئیات، شرط‌ها/اکشن‌ها، اجرای آزمایشی، تاریخچه |
| `/automation/:id/edit` | GET/POST | ویرایش ورک‌فلو |
| `POST /automation/:id/{toggle|delete|test}` | POST | روشن/خاموش، حذف، اجرای آزمایشی (`entity_id`) |
| `POST /automation/templates/:key` | POST | ساخت ورک‌فلو از قالب آماده (بدون تکرار) |
| `/automation/runs` | GET | تاریخچه اجرا (`workflow`, `status`) |

اعتبارسنجی سمت سرور: حداکثر ۲۰ شرط/۲۰ اکشن، فیلدهای مجاز هر موجودیت، فیلدهای قابل تغییر سفید‌شده و رد آدرس وب‌هوک داخلی (۴۰۳/۴۰۰ یا پیام فرم).
