import type { ErrorCode } from "../../../../shared/space.ts";

/** Sent to the window when the online server no longer knows this device's space */
export const SPACE_LOST = "space-lost";

/** A failed request. The message can be shown as it is. */
export class ApiError extends Error {
  /** HTTP status; null when the server couldn't be reached */
  readonly status: number | null;
  /** Only the online server sends one */
  readonly code: ErrorCode | null;

  constructor(
    message: string,
    status: number | null,
    { code = null, ...options }: ErrorOptions & { code?: ErrorCode | null } = {},
  ) {
    super(message, options);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** fetch + JSON with a timeout; every failure becomes an ApiError. */
export async function requestJson<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  action: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new ApiError(`${action} timed out. Please try again.`, null, { cause: err });
    }
    throw new ApiError(`${action} failed: couldn't reach the server.`, null, { cause: err });
  }
  if (!res.ok) {
    // The backend reports failures as { error }, online with a code
    const body = (await res.json().catch(() => null)) as {
      error?: unknown;
      code?: ErrorCode;
    } | null;
    const detail = body?.error;
    if (body?.code === "no_space") dispatchEvent(new Event(SPACE_LOST));
    // Without a reason it's usually the dev proxy, saying that the server behind it is down
    const fallback =
      res.status >= 500 ? "the server isn't answering" : `server error ${res.status}`;
    const reason = typeof detail === "string" ? detail : fallback;
    throw new ApiError(`${action} failed: ${reason}.`, res.status, { code: body?.code });
  }
  return res.json();
}

export const sendJson = <T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  body: unknown,
  timeoutMs: number,
  action: string,
) =>
  requestJson<T>(
    url,
    { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    timeoutMs,
    action,
  );
