import { allowLocalNse, lookupNse } from "@/server/local-nse";
import {
  apiError,
  noStore,
  readJsonBody,
  RequestError,
} from "@/server/request";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!allowLocalNse(request)) {
    return Response.json(
      { error: "Local NSE lookup is not available." },
      { status: 404, headers: noStore },
    );
  }
  try {
    const body = await readJsonBody(request, 128);
    const ticker =
      body &&
      typeof body === "object" &&
      "ticker" in body &&
      typeof body.ticker === "string"
        ? body.ticker.trim().toUpperCase()
        : "";
    if (!/^[A-Z0-9][A-Z0-9&.-]{0,19}$/.test(ticker)) {
      throw new RequestError("Enter a valid NSE ticker.");
    }
    return Response.json(await lookupNse(ticker), { headers: noStore });
  } catch (error) {
    return apiError(error);
  }
}
