const formatter = (digits: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits });
export const num = (n: number | null | undefined, digits = 1) =>
  n == null || !Number.isFinite(n) ? "–" : formatter(digits).format(n);
export const rupee = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n)
    ? "–"
    : (n < 0 ? "−" : "") + "₹" + num(Math.abs(n), digits);
export const pct = (n: number | null | undefined, digits = 1) =>
  n == null || !Number.isFinite(n) ? "–" : num(n * 100, digits) + "%";
export const signedPct = (n: number | null | undefined) =>
  n == null ? "–" : (n > 0 ? "+" : "") + pct(n);
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(new Date(date));
export const compact = (n: number) =>
  Math.abs(n) >= 1e5
    ? num(n / 1e5, 2) + " L"
    : Math.abs(n) >= 1000
      ? num(n / 1000, 1) + "k"
      : num(n, 0);
