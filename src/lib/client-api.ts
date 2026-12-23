/** An API error in a form the screens can show. */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: { field: string; message: string }[] = [],
    readonly retryAfterSeconds = 0,
  ) {
    super(message);
  }
}

/** Calls our own API. Sends a POST when `body` is given, otherwise a GET. */
export async function callApi<T>(
  path: string,
  body?: object,
): Promise<{ data: T; retryAfterSeconds: number }> {
  let response: Response;
  let data;
  try {
    response = await fetch(`/api${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body && JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new ApiFailure(
      "NETWORK",
      "We could not reach the server. Check your connection and try again.",
    );
  }

  const retryAfterSeconds = Number(response.headers.get("retry-after")) || 0;
  if (!response.ok) {
    const { code = "UNKNOWN", message = "Something went wrong.", details } = data.error ?? {};
    throw new ApiFailure(code, message, details, retryAfterSeconds);
  }
  return { data, retryAfterSeconds };
}

export function toFailure(error: unknown): ApiFailure {
  return error instanceof ApiFailure
    ? error
    : new ApiFailure("UNKNOWN", "Something went wrong. Please try again.");
}
