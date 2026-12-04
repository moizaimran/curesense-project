class AppError extends Error {
  // code: optional machine-readable string the client can branch on (e.g. "EMAIL_NOT_VERIFIED")
  constructor(message, statusCode, code) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

module.exports = { AppError };
