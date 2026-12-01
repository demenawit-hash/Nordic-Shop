/**
 * Errors carry two messages: an internal one for logs/Sentry and a
 * customer-safe one that may be shown in the UI.
 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly userMessage: string,
    public readonly status = 400,
    internalMessage?: string,
    /** Extra non-sensitive diagnostics (e.g. image dimensions), stored/logged but not shown raw. */
    public readonly details?: Record<string, unknown>,
  ) {
    super(internalMessage ?? `${code}: ${userMessage}`);
    this.name = "AppError";
  }
}

export const GENERIC_ERROR = "Something went wrong. Please try again.";

export class ProviderError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly retryable: boolean,
    public readonly httpStatus?: number,
  ) {
    super(`[${provider}] ${message}`);
    this.name = "ProviderError";
  }
}
