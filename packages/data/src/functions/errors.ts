import type { z } from "zod";
import { ERROR_ID_HEADER, noticeSchema } from "../generated/protocol.ts";

export function validationErrorDetails(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return `${path === "" ? "request" : path}: ${issue.message}`;
    })
    .join("; ");
}

/** What a user can do about each browser error, by the error's name. */
const ERROR_ADVICE: ReadonlyMap<string, string> = new Map([
  ["AbortError", "The operation was cancelled."],
  [
    "NotAllowedError",
    "Check browser permissions and retry from a button click.",
  ],
  ["NotFoundError", "The requested file or device is no longer available."],
  [
    "NotReadableError",
    "The file or device cannot be read; check access and try selecting it again.",
  ],
  [
    "NotSupportedError",
    "The browser does not support this resource or media format.",
  ],
  ["SecurityError", "The browser's security policy blocked this operation."],
  ["TimeoutError", "The operation exceeded its time limit."],
]);

export function errorDetails(error: unknown, operation: string): string {
  const name = error instanceof Error ? error.name : "UnknownError";
  const message =
    error instanceof Error ? error.message : "No error details were provided.";
  if (message.startsWith(`${operation} failed`)) {
    return message;
  }
  const hint = ERROR_ADVICE.get(name);
  return `${operation} failed (${name}): ${message}${hint === undefined ? "" : ` ${hint}`}`;
}

export async function httpError(
  response: Response,
  operation: string,
): Promise<Error> {
  const text = await response.text();
  const body = text.trim();
  let detail = body;
  const contentType = response.headers.get("content-type") ?? "";
  if (body !== "" && contentType.includes("application/json")) {
    try {
      const parsed = noticeSchema.safeParse(JSON.parse(body));
      if (parsed.success) {
        detail = parsed.data.message;
      }
    } catch {
      detail = "The server returned an invalid JSON error response.";
    }
  } else if (contentType.includes("text/html")) {
    detail =
      "The server returned an HTML error page instead of the expected response.";
  }
  const reference = response.headers.get(ERROR_ID_HEADER);
  const status = `${response.status}${response.statusText === "" ? "" : ` ${response.statusText}`}`;
  const explanation =
    detail === ""
      ? "The server returned no explanation."
      : detail.slice(0, 4096);
  const referenceText =
    reference === null || reference === "" || detail.includes(reference)
      ? ""
      : ` [Reference: ${reference}]`;
  return new Error(
    `${operation} failed (HTTP ${status}). ${explanation}${referenceText}`,
  );
}
