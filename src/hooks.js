// قلاب‌های مشترک بین ماژول‌ها — برای پرهیز از وابستگی چرخه‌ای.
// booking.js این قلاب را پر می‌کند و actions.js / workflow.js از آن استفاده می‌کنند.
let transitionFn = null;

export function registerTransition(fn) { transitionFn = fn; }

export function transitionAppointment(db, settings, opts) {
  if (!transitionFn) {
    const err = new Error('موتور رزرو بارگذاری نشده است.');
    err.code = 500;
    throw err;
  }
  return transitionFn(db, settings, opts);
}
