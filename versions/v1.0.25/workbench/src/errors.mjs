export class ProjError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "ProjError";
    this.code = code;
    this.details = details;
  }
}

export function fail(code, message, details) {
  throw new ProjError(code, message, details);
}

export function assert(condition, code, message, details) {
  if (!condition) fail(code, message, details);
}
