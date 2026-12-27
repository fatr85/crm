# الزامات امنیت

- Hash رمز با Argon2id یا bcrypt تنظیم‌شده؛ CSRF، escape خروجی، ORM/prepared statements، اعتبارسنجی server-side و policy برای هر منبع.
- Rate limit ورود/API، پیام عمومی برای خطای ورود، انقضای نشست، چرخش شناسه بعد از ورود و خروج از همه نشست‌ها.
- آپلود: allowlist نوع، تشخیص MIME واقعی، سقف اندازه، نام تصادفی، تصویر decode/re-encode در صورت امکان، ذخیره خصوصی و دانلود کنترل‌شده.
- هدرهای امنیتی، HTTPS در محیط تولید، کوکی Secure/HttpOnly/SameSite؛ عدم اعتماد به `X-Forwarded-*` بدون proxy trusted.
- اسرار ربات و رمزها رمزگذاری/مخفی؛ هرگز در log یا خروجی export قرار نگیرند.
- audit append-only در سطح برنامه و دسترسی DB؛ کاربر عادی مجوز update/delete ندارد. این به‌تنهایی در برابر مدیر دیتابیس تضمین تغییرناپذیری نیست.
- installer فقط پیش از نصب؛ قفل نصب با permission امن و بررسی در هر درخواست. فایل‌های حساس و storage/backups مسدود از وب.
- بکاپ رمزنگاری اختیاری، محدودیت دسترسی، retention و تست Restore دوره‌ای.
- آزمون‌های الزامی: unauthenticated denial، IDOR بین نقش‌ها، CSRF، آپلود زیان‌بار، brute force، تغییر مجوز، SQLi/XSS.
