import { analyse } from "@/valuation/analysis";
import { explain } from "@/valuation/insights";
import { apiError, noStore, readInput } from "@/server/request";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const input = await readInput(request);
    const result = analyse(input);
    return Response.json(
      { ...result, insights: explain(input, result) },
      { headers: noStore },
    );
  } catch (error) {
    return apiError(error);
  }
}
