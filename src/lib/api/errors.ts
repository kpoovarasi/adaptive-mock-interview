import { ZodError } from "zod";

/** Throw this anywhere in a route to send a specific error to the client. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { field: string; message: string }[],
    readonly retryAfterSeconds?: number, // sent as the Retry-After header
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const sessionNotFound = () =>
  new ApiError(404, "SESSION_NOT_FOUND", "Interview session not found.");

/** Reads the Prisma error code (such as "P2002") from an unknown error. */
export function prismaCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { code, errorCode } = error as { code?: unknown; errorCode?: unknown };
  const value = code ?? errorCode;
  return typeof value === "string" ? value : undefined;
}

// pg throws these as plain errors with no code, so the message is all we have.
const PG_TIMEOUTS = [
  "timeout exceeded when trying to connect", // every pooled connection is busy
  "Connection terminated due to connection timeout", // a new connection took too long
];

function isDatabaseUnavailable(error: unknown) {
  if (error instanceof Error && PG_TIMEOUTS.includes(error.message)) return true;
  const code = prismaCode(error);
  if (!code) return false;
  // P1xxx = cannot connect; P2024/P2028 = no free connection or transaction in time.
  return /^P1\d{3}$/.test(code) || ["P2024", "P2028", "ECONNREFUSED"].includes(code);
}

/** Turns any thrown value into a safe error for the client. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    return new ApiError(
      400,
      "VALIDATION_ERROR",
      "Some of the submitted data is invalid.",
      error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    );
  }
  if (isDatabaseUnavailable(error)) {
    return new ApiError(503, "SERVICE_UNAVAILABLE", "Temporarily unavailable. Please try again.");
  }
  return new ApiError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
}
