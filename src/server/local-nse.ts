import "server-only";
import { execFile } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { maxImportBytes, readSnapshot } from "@/data/import-snapshot";
import { RequestError } from "./request";

export function localNseOrigin() {
  const origin = process.env.IMPLIEDBY_NSE_LOCAL_ORIGIN;
  if (
    process.env.VERCEL ||
    !origin ||
    !/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) ||
    Number(origin.split(":").at(-1)) > 65535 ||
    !isAbsolute(process.env.IMPLIEDBY_NSE_CONFIG ?? "")
  )
    return null;
  return origin;
}

export function allowLocalNse(request: Request) {
  const origin = localNseOrigin();
  return (
    origin !== null &&
    request.headers.get("origin") === origin &&
    request.headers.get("host") === new URL(origin).host &&
    (!request.headers.has("sec-fetch-site") ||
      request.headers.get("sec-fetch-site") === "same-origin")
  );
}

const failures: Record<string, [string, number]> = {
  stale: [
    "The NSE delivery index or latest close is stale. Check that your feed is up to date.",
    503,
  ],
  config: ["Check the local NSE configuration and delivery directories.", 503],
  no_filing: [
    "No supported audited annual filing was listed for this NSE ticker and scope.",
    404,
  ],
  no_close: [
    "This ticker has no unique EQ close in the latest delivered trading session.",
    404,
  ],
};

let running = false;

export async function lookupNse(symbol: string) {
  if (running) throw new RequestError("An NSE lookup is already running.", 429);
  running = true;
  try {
    const raw = await new Promise<string>((accept, reject) => {
      execFile(
        "python3",
        [
          "-B",
          "-E",
          resolve("scripts/nse_lookup.py"),
          symbol,
          "--config",
          process.env.IMPLIEDBY_NSE_CONFIG!,
        ],
        { timeout: 48_000, maxBuffer: maxImportBytes, windowsHide: true },
        (error, stdout, stderr) => {
          if (!error) {
            accept(stdout);
            return;
          }
          const code = stderr.trim();
          const [message, status] = Object.hasOwn(failures, code)
            ? failures[code]
            : [
                "Could not load a supported, reconciled NSE snapshot. Check your delivery and entitlement.",
                502,
              ];
          reject(new RequestError(message, status));
        },
      );
    });
    const snapshot = readSnapshot(JSON.parse(raw));
    if (!snapshot.success || snapshot.data.input.company.symbol !== symbol) {
      throw new RequestError(
        "The NSE delivery did not produce a valid snapshot.",
        502,
      );
    }
    return snapshot.data;
  } finally {
    running = false;
  }
}
