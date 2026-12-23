import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { metrics } from "@/lib/metrics";
import { ApiError, prismaCode, toApiError } from "./errors";

/**
 * Wraps every API route so they all share the same error format, request ID
 * and log line. Routes only contain their own logic.
 */
export function route<Params = unknown>(
  handler: (request: NextRequest, params: Params) => Promise<NextResponse>,
) {
  return async (request: NextRequest, context: { params: Promise<Params> }) => {
    const start = performance.now();
    let response: NextResponse;
    let failure: { code: string; cause?: object } | undefined;
    // Awaiting params first marks the route as "runs per request" for Next.js.
    const params = await context.params;
    const requestId = randomUUID();

    try {
      response = await handler(request, params);
    } catch (error) {
      const { status, code, message, details, retryAfterSeconds } = toApiError(error);
      failure = { code, cause: error instanceof ApiError || status < 500 ? undefined : describe(error) };
      response = NextResponse.json(
        { error: { code, message, details, requestId } },
        { status },
      );
      if (retryAfterSeconds) response.headers.set("retry-after", String(retryAfterSeconds));
    }

    response.headers.set("x-request-id", requestId);
    response.headers.set("cache-control", "no-store");
    const durationMs = performance.now() - start;
    metrics.request(request.method, request.nextUrl.pathname, response.status, durationMs);
    console[response.status >= 500 ? "error" : "log"](
      JSON.stringify({
        time: new Date().toISOString(),
        requestId,
        method: request.method,
        path: request.nextUrl.pathname,
        status: response.status,
        durationMs: Math.round(durationMs),
        ...failure,
      }),
    );
    return response;
  };
}

/** Error messages can contain student data, so log only the type and location. */
function describe(error: unknown) {
  if (!(error instanceof Error)) return { name: typeof error };
  const stack = error.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8);
  return { name: error.name, prismaCode: prismaCode(error), stack };
}

/** Parses and validates a JSON body. An empty body counts as {}. */
export async function readBody<T extends z.ZodType>(
  request: NextRequest,
  schema: T,
): Promise<z.output<T>> {
  const text = await request.text();
  let json: unknown = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "INVALID_JSON", "The request body is not valid JSON.");
    }
  }
  return schema.parse(json);
}
