import { z } from "zod";
import { inputSchema, type Input } from "../valuation/schema";
import { inputForSession, sessionSchema } from "../valuation/session";
import { listCases } from "../data/provider";
import { overlayIssue } from "../data/eligibility";

const requestSchema = z.union([
  z.object({ input: inputSchema }),
  z.object({ session: sessionSchema }),
]);
export class RequestError extends Error {
  constructor(
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}
export async function readJsonBody(
  request: Request,
  max: number,
): Promise<unknown> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    throw new RequestError("Expected an application/json body.", 415);
  }
  if (Number(request.headers.get("content-length")) > max)
    throw new RequestError("Request is too large.", 413);
  if (!request.body) throw new RequestError("Request body is required.", 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    body = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new RequestError("Request is too large.", 413);
    }
    body += decoder.decode(value, { stream: true });
  }
  body += decoder.decode();
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new RequestError("Malformed JSON body.", 400);
  }
  return raw;
}

export async function readInput(request: Request): Promise<Input> {
  const raw = await readJsonBody(request, 12000);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    const check =
      raw && typeof raw === "object" && "input" in raw
        ? inputSchema.safeParse(raw.input)
        : raw && typeof raw === "object" && "session" in raw
          ? sessionSchema.safeParse(raw.session)
          : null;
    throw new RequestError(
      check && !check.success
        ? check.error.issues
            .map((issue) => issue.path.join(".") + ": " + issue.message)
            .join("; ")
        : "Provide a valid input or session.",
    );
  }
  if ("input" in parsed.data) return parsed.data.input;
  const session = parsed.data.session;
  const selected = (await listCases()).find(
    (item) => item.id === session.caseId,
  );
  if (!selected) throw new RequestError("Snapshot is not available.", 404);
  const issue = overlayIssue(selected, session.overlay);
  if (issue) throw new RequestError(issue);
  const input = inputForSession(selected.company, session);
  if (!input)
    throw new RequestError("Session assumptions do not fit this snapshot.");
  return input;
}

export const noStore = { "Cache-Control": "no-store" };
export function apiError(error: unknown) {
  if (error instanceof RequestError)
    return Response.json(
      { error: error.message },
      { status: error.status, headers: noStore },
    );
  console.error("Valuation request failed", error);
  return Response.json(
    { error: "Unable to complete the valuation request." },
    { status: 500, headers: noStore },
  );
}
