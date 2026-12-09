/**
 * Errors that are safe and meant to be shown to the person who triggered them.
 * Anything else (database, provider, programming errors) is logged server-side and replaced by a generic message,
 * so internals never leak into URLs, flash messages or pages.
 */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

export function safeMessage(e: unknown, fallback = "Something went wrong. Please try again."): string {
  if (e instanceof UserError) return e.message;
  console.error("[unexpected error]", e);
  return fallback;
}
