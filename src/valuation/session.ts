import { z } from "zod";
import {
  assumptionsSchema,
  inputSchema,
  overlaySchema,
  solveModeSchema,
  type Input,
} from "./schema";

export const sessionSchema = z.object({
  v: z.literal(1),
  caseId: z.string().regex(/^[a-z0-9-]{1,60}$/),
  assumptions: assumptionsSchema,
  overlay: overlaySchema.nullable(),
  solveFor: solveModeSchema,
});
export type Session = z.infer<typeof sessionSchema>;
export function sessionOf(caseId: string, input: Input): Session {
  return {
    v: 1,
    caseId,
    assumptions: input.assumptions,
    overlay: input.overlay,
    solveFor: input.solveFor,
  };
}
export function readSession(value: string | null) {
  if (!value || value.length > 4000) return null;
  try {
    const result = sessionSchema.safeParse(JSON.parse(value));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function inputForSession(company: Input["company"], session: Session) {
  const result = inputSchema.safeParse({
    company,
    assumptions: session.assumptions,
    overlay: session.overlay,
    solveFor: session.solveFor,
  });
  return result.success ? result.data : null;
}
