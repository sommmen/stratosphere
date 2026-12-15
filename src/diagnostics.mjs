export const diagnostic = (code, file, message, extra = {}) => ({
  code,
  severity: 'error',
  file,
  ...extra,
  message,
});

export class UsageError extends Error {
  constructor(message, hint) {
    super(message);
    this.hint = hint;
  }
}
