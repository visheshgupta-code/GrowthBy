import { analyse } from "./analysis";
import { memoPdf } from "../server/pdf";
import { csvReport, memo } from "./report";
import type { Input } from "./schema";

export const reportMime = {
  csv: "text/csv; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  pdf: "application/pdf",
};
export type ReportFormat = keyof typeof reportMime;
export async function buildReport(input: Input, format: ReportFormat, result = analyse(input)) {
  if (format === "csv") return csvReport(input, result);
  const report = memo(input, result);
  return format === "md" ? report : memoPdf(report);
}
