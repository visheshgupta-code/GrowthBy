import type { Assumptions, Company, Overlay } from "../valuation/schema";

export interface Historical {
  period: string;
  end: string;
  availableAt: string;
  revenue: number;
  ebit: number;
  da: number | null;
  operatingCash: number | null;
  capex: number | null;
  cash: number | null;
  equity: number | null;
  netIncome: number | null;
  url?: string;
}

export interface Evidence {
  id: string;
  at: string;
  title: string;
  category:
    | "Governance"
    | "Capital allocation"
    | "Intangible"
    | "Operations"
    | "Filing";
  fact: string;
  treatment: string;
  url?: string;
  overlay?: Overlay;
}

export interface Case {
  id: string;
  mode: "synthetic" | "research" | "import";
  company: Company;
  defaults: Assumptions;
  description: string;
  historical: Historical[];
  prices: { date: string; close: number; url: string; availableAt?: string }[];
  evidence: Evidence[];
  bridgeNotes: string[];
}

export interface SnapshotProvider {
  list(): Promise<Case[]>;
}
