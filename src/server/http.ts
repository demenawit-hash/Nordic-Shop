import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, GENERIC_ERROR } from "@/lib/errors";
import { log } from "@/lib/logger";

/**
 * Wrap a route handler: customer-safe error responses, full details to logs
 * and Sentry, a request id on every response.
 */
export function route<A extends unknown[]>(name: string, handler: (req: Request, ...args: A) => Promise<Response>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const started = Date.now();
    try {
      const res = await handler(req, ...args);
      res.headers.set("x-request-id", requestId);
      log.info("request", { route: name, requestId, status: res.status, durationMs: Date.now() - started });
      return res;
    } catch (err) {
      if (err instanceof AppError) {
        if (err.status >= 500) log.error("request_failed", { route: name, requestId, code: err.code, err });
        else log.info("request_rejected", { route: name, requestId, code: err.code, status: err.status });
        return NextResponse.json({ error: err.userMessage, code: err.code, requestId }, { status: err.status, headers: { "x-request-id": requestId } });
      }
      if (err instanceof ZodError) {
        const first = err.issues[0];
        return NextResponse.json(
          { error: first?.message && !first.message.startsWith("Expected") && !first.message.startsWith("Required") ? first.message : "Please check the form and try again.", code: "VALIDATION", fields: err.flatten().fieldErrors, requestId },
          { status: 400, headers: { "x-request-id": requestId } },
        );
      }
      log.error("request_error", { route: name, requestId, durationMs: Date.now() - started, err });
      try {
        const Sentry = await import("@sentry/nextjs");
        Sentry.captureException(err, { tags: { route: name, requestId } });
      } catch {
        /* sentry optional */
      }
      return NextResponse.json({ error: GENERIC_ERROR, code: "INTERNAL", requestId }, { status: 500, headers: { "x-request-id": requestId } });
    }
  };
}
