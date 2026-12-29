# مستند API و قراردادهای HTTP

سامانه عمدتاً Server-Rendered است؛ «API» یعنی قراردادهای فرم/HTTPی بین مرورگر و سرور. همه مسیرها، جز موارد عمومی پایین، نیازمند نشست معتبر و مجوز سمت سرورند.

## مسیرهای عمومی
| مسیر | روش | توضیح |
|---|---|---|
| `/login` | GET/POST | ورود؛ CSRF پیش‌نشست؛ قفل حساب پس از تلاش ناموفق |
| `/install` | GET/POST | ویزارد نصب؛ فقط پیش از قفل نصب فعال است |
| `/health` | GET | ‏`{status:'ok', installed:boolean}` — بدون داده عملیاتی |
| `/brand/logo` | GET | لوگوی وایت‌لیبل در صورت تنظیم |

پیش از نصب، همه مسیرهای دیگر به `/install` هدایت می‌شوند. ویزارد پنج مرحله دارد: `environment` ← `clinic` ← `admin` ← `capabilities` ← `confirm`. هر مرحله CSRF دارد؛ رمز خام مدیر در کوکی/پیش‌نویس ذخیره نمی‌شود. تأیید نهایی `installed=1` و `installed.lock` می‌سازد و پس از آن `/install` قفل است. قرارداد `POST /install` مستقیم با اطلاعات کلینیک/مدیر نیز برای سازگاری پشتیبانی می‌شود.

## اتوماتیک‌سازی و قابلیت‌ها (فقط مدیر)
- `GET /admin/automation`: فهرست ورک‌فلو‌ها و تاریخچه اجرا.
- `GET/POST /admin/automation/new`: ساخت ورک‌فلو با `name`, `trigger_event`, تا سه شرط (`condition_field_N`, `condition_op_N`, `condition_value_N`) و تا شش اکشن (`action_type_N` و فیلدهای پیکربندی مرتبط).
- `GET/POST /admin/automation/:id/edit`، `POST /admin/automation/:id/toggle` و `POST /admin/automation/:id/delete`.
- `POST /admin/automation/:id/test`: فقط همان ورک‌فلو انتخاب‌شده را روی داده نمونه موجود اجرا می‌کند (سایر ورک‌فلوهای همان رویداد اجرا نمی‌شوند). اکشن‌های واقعی مانند تغییر وضعیت یا ارسال پیام انجام می‌شوند.
- `GET /todos`: کارهای کاربر؛ مدیر با `?all=1` همه کارها را می‌بیند. `POST /todos/:id/complete` و `POST /todos/:id/reopen` فقط برای مالک یا مدیر مجاز است.
- `GET/POST /admin/capabilities`: روشن/خاموش کردن ماژول‌های غیرهسته؛ ماژول‌های هسته همیشه فعال‌اند. غیرفعال‌بودن `workflows` هم اجرای رویدادی و هم اجرای مستقیم `runWorkflow` را متوقف می‌کند. غیرفعال‌بودن `appointments` قبل از ساخت/لغو سری واکسن بررسی شده و `freeSlots` نیز اسلات تولید نمی‌کند. غیرفعال‌بودن `white_label` از سرو شدن لوگوی سفارشی در `/brand/logo` جلوگیری می‌کند.
- رویدادها: `appointment.booked/confirmed/cancelled/done/no_show`، `animal.created/visited`، `customer.created` و `medical.created`. نام قدیمی `appointment.created` نیز به‌عنوان alias با `appointment.booked` سازگار است تا ورک‌فلو‌های موجود بدون تغییر اجرا شوند.
- اکشن‌ها: اعلان درون‌سامانه‌ای، یادآوری، ایجاد Todo، لاگ ممیزی، تغییر وضعیت نوبت و پیام تلگرام/بله. متغیرها با `{{customer.name}}` و مسیرهای مشابه در متن استفاده می‌شوند. موعد Todo در فرم شمسی (`YYYY/MM/DD`) دریافت و به ISO Gregorian ذخیره می‌شود.
- مجوزهای `automation.manage` و `capabilities.manage` فقط برای مدیر است؛ بررسی در سرور انجام می‌شود.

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
