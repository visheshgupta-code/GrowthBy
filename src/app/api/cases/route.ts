import { listCases } from "@/data/provider";
import { apiError, noStore } from "@/server/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json({ cases: await listCases() }, { headers: noStore });
  } catch (error) {
    return apiError(error);
  }
}
