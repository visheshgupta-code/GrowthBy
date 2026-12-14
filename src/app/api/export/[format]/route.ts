import { buildReport, reportMime } from "@/valuation/export";
import { apiError, noStore, readInput, RequestError } from "@/server/request";

export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ format: string }> },
) {
  try {
    const { format } = await context.params;
    if (format !== "csv" && format !== "md" && format !== "pdf")
      throw new RequestError("Unsupported export format.", 404);
    const input = await readInput(request);
    const body = await buildReport(input, format);
    const filename = input.company.symbol + "-reverse-dcf." + format;
    return new Response(body, {
      headers: {
        ...noStore,
        "Content-Type": reportMime[format],
        "Content-Disposition": 'attachment; filename="' + filename + '"',
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
