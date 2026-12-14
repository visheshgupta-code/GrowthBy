import type { Case } from "./contracts";
import type { Overlay } from "../valuation/schema";

export function overlayIssue(snapshot: Case, overlay: Overlay | null) {
  if (!overlay || snapshot.mode === "import") return null;
  if (overlay.kind === "operating" && overlay.id === "analyst-operating")
    return null;
  const disclosed = snapshot.evidence.find(
    (item) =>
      item.id === overlay.id &&
      Date.parse(item.at) <= Date.parse(snapshot.company.asOf),
  )?.overlay;
  if (!disclosed || disclosed.kind !== overlay.kind)
    return "The selected evidence is not available at this cutoff.";
  if (
    disclosed.kind === "tender" &&
    overlay.kind === "tender" &&
    (overlay.sharesRetired > disclosed.sharesRetired ||
      overlay.tenderPrice !== disclosed.tenderPrice)
  ) {
    return "A sourced tender must use the disclosed price and cannot exceed the authorised share count.";
  }
  return null;
}
