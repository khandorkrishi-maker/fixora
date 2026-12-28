class AppError extends Error {
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = "Invalid input data.") {
    super(message, 400, "VALIDATION_ERROR");
  }
}

class AuthError extends AppError {
  constructor(message = "Authentication required.") {
    super(message, 401, "AUTH_ERROR");
  }
}

class ForbiddenError extends AppError {
  constructor(message = "Access denied.", code = "FORBIDDEN") {
    super(message, 403, code);
  }
}

class NotFoundError extends AppError {
  constructor(message = "Resource not found.") {
    super(message, 404, "NOT_FOUND");
  }
}

class ConflictError extends AppError {
  constructor(message = "Resource conflict.") {
    super(message, 409, "CONFLICT");
  }
}

class RateLimitError extends AppError {
  constructor(message = "Too many requests. Please try again later.") {
    super(message, 429, "RATE_LIMITED");
  }
}

function mapPostgresError(err) {
  if (!err || !err.code) return null;
  switch (err.code) {
    case "23505":
      return new ConflictError("A record with these details already exists.");
    case "23503":
      return new ValidationError("Referenced record does not exist or cannot be removed.");
    case "23502":
      return new ValidationError("A required field is missing.");
    case "22P02":
    case "22001":
      return new ValidationError("Invalid parameter format or length.");
    case "42P01":
    case "42703":
      return new AppError(
        "Database schema is not initialized. Please run database migrations.",
        500,
        "SCHEMA_MISMATCH"
      );
    case "28P01":
    case "28000":
    case "3D000":
      return new AppError(
        "Database authentication or configuration failed.",
        503,
        "DB_AUTH_FAILED"
      );
    case "57014":
      return new AppError("Database query timed out. Please try again.", 504, "DB_TIMEOUT");
    case "08006":
    case "08001":
    case "08P01":
    case "57P01":
    case "53300":
    case "53000":
    case "ENOTFOUND":
    case "ECONNREFUSED":
    case "ETIMEDOUT":
    case "ECONNRESET":
    case "EAI_AGAIN":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
      return new AppError("Database service temporarily unavailable.", 503, "DB_UNAVAILABLE");
    default:
      return null;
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
  mapPostgresError
};
