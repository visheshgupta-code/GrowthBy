import { listCases } from "@/data/provider";
import { Workbench } from "@/components/workbench";
import { readSession } from "@/valuation/session";
import { overlayIssue } from "@/data/eligibility";
import { localNseOrigin } from "@/server/local-nse";

export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ snapshot?: string | string[] }>;
}) {
  const cases = await listCases();
  const { snapshot } = await searchParams;
  const session = typeof snapshot === "string" ? readSession(snapshot) : null;
  const chosen = cases.find((c) => c.id === session?.caseId);
  return (
    <Workbench
      cases={cases}
      localNseEnabled={localNseOrigin() !== null}
      initialSession={
        session && chosen && !overlayIssue(chosen, session.overlay)
          ? session
          : null
      }
    />
  );
}
