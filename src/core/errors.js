'use strict';

/**
 * Domain & HTTP error hierarchy.
 * Every error carries an HTTP status so the HTTP layer can respond uniformly.
 */

class AppError extends Error {
  constructor(message, status = 500, code = 'INTERNAL') {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
  }
}

class ValidationError extends AppError {
  constructor(message, fields = {}) {
    super(message || 'ورودی نامعتبر است', 422, 'VALIDATION');
    this.fields = fields;
  }
}

class AuthError extends AppError {
  constructor(message = 'احراز هویت ناموفق بود') {
    super(message, 401, 'AUTH');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'شما دسترسی لازم به این عملیات را ندارید') {
    super(message, 403, 'FORBIDDEN');
  }
}

class NotFoundError extends AppError {
  constructor(message = 'موردی یافت نشد') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'تعارض داده: عملیات درخواستی قابل انجام نیست') {
    super(message, 409, 'CONFLICT');
  }
}

class RateLimitError extends AppError {
  constructor(message = 'تلاش‌های ناموفق بیش از حد؛ لطفاً دقایقی بعد مجدداً تلاش کنید') {
    super(message, 429, 'RATE_LIMIT');
  }
}

module.exports = {
  AppError,
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  RateLimitError,
};
