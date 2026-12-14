"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  Command,
  Download,
  FileSpreadsheet,
  FileText,
  Link2,
  Moon,
  Search,
  RefreshCw,
  Sun,
  Upload,
  X,
} from "lucide-react";
import type { Case } from "@/data/contracts";
import { brandName } from "@/brand";
import { overlayIssue } from "@/data/eligibility";
import {
  maxImportBytes,
  readSnapshot,
  toPrivateCase,
} from "@/data/import-snapshot";
import { demoCase } from "@/data/demo";
import { AssumptionPanel } from "./controls";
import { download } from "./chart";
import {
  EvidenceView,
  FinancialsView,
  Overview,
  ScenariosView,
  SensitivityView,
} from "./views";
import {
  analyse,
  scenarioDefaults,
  solveLabels,
  type Scenario,
} from "@/valuation/analysis";
import { dateLabel, num, pct, rupee, signedPct } from "@/valuation/format";
import { explain } from "@/valuation/insights";
import { disclaimer } from "@/valuation/report";
import {
  inputSchema,
  type Assumptions,
  type Overlay,
  type SolveMode,
} from "@/valuation/schema";
import {
  inputForSession,
  readSession,
  sessionOf,
  type Session,
} from "@/valuation/session";

const tabs = [
  "Overview",
  "Sensitivity",
  "Scenarios",
  "Evidence",
  "Financials",
] as const;
type Tab = (typeof tabs)[number];
const statusLabel = {
  solved: "Price matched",
  multiple: "Multiple roots",
  indeterminate: "Indeterminate",
  insensitive: "Insensitive",
  unattainable: "No root in range",
};
const preferenceKey = "impliedby.preferences.v1";
const viewKey = "impliedby.snapshot.v1";
const scenarioKey = "impliedby.scenarios.v1";
const issueText = (issues: { message: string; path: PropertyKey[] }[]) =>
  issues.map((i) => i.path.join(".") + ": " + i.message).join(" ");

function readLocal(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function saveLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function valueLabel(value: number | null, mode: SolveMode, digits = 1) {
  return mode === "salesToCapital" && value !== null
    ? num(value, digits) + "×"
    : pct(value, digits);
}
function makeInput(
  snapshot: Case,
  assumptions: Assumptions,
  solveFor: SolveMode,
  overlay: Overlay | null,
) {
  return inputSchema.safeParse({
    company: snapshot.company,
    assumptions,
    solveFor,
    overlay,
  });
}

export function Workbench({
  cases,
  initialSession,
  localNseEnabled = false,
}: {
  cases: Case[];
  initialSession: Session | null;
  localNseEnabled?: boolean;
}) {
  const first =
    cases.find((c) => c.mode === "research" && c.id.endsWith("-post")) ??
    cases[0];
  const firstCase = cases.find((c) => c.id === initialSession?.caseId) ?? first;
  const sharedInput =
    initialSession && !overlayIssue(firstCase, initialSession.overlay)
      ? inputForSession(firstCase.company, initialSession)
      : null;
  const [snapshot, setSnapshot] = useState(firstCase);
  const [assumptions, setAssumptions] = useState(
    sharedInput ? sharedInput.assumptions : firstCase.defaults,
  );
  const [solveFor, setSolve] = useState<SolveMode>(
    sharedInput ? sharedInput.solveFor : "growth",
  );
  const [overlay, setOverlay] = useState<Overlay | null>(
    sharedInput ? sharedInput.overlay : null,
  );
  const [tab, setTab] = useState<Tab>("Overview");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [pinned, setPinned] = useState<string[]>([]);
  const [casesConfig, setCasesConfig] = useState<Scenario[]>(scenarioDefaults);
  const [search, setSearch] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lookupController = useRef<AbortController | null>(null);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");
  const [status, setStatus] = useState("");
  const [exporting, setExporting] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [refreshed, startTransition] = useTransition();
  const searchDialog = useRef<HTMLDialogElement>(null);
  const importDialog = useRef<HTMLDialogElement>(null);
  const c = snapshot.company;
  const parsed = useMemo(
    () => makeInput(snapshot, assumptions, solveFor, overlay),
    [snapshot, assumptions, solveFor, overlay],
  );
  const evidenceError = overlayIssue(snapshot, overlay);
  const input = parsed.success && !evidenceError ? parsed.data : null;
  const result = useMemo(() => (input ? analyse(input) : null), [input]);
  const notes = useMemo(
    () => (input && result ? explain(input, result) : []),
    [input, result],
  );
  const matching = cases.filter((item) =>
    (item.company.symbol + " " + item.company.name + " " + item.description)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const ticker = search.trim().toUpperCase();
  const canLookup =
    localNseEnabled && /^[A-Z0-9][A-Z0-9&.-]{0,19}$/.test(ticker);
  const related = cases.filter(
    (item) => item.company.symbol === c.symbol && item.id !== snapshot.id,
  );
  const isPinned = pinned.includes(snapshot.id);

  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (searchDialog.current?.open) searchDialog.current.close();
        else searchDialog.current?.showModal();
      } else if (event.key === "Escape") setShowExport(false);
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  useEffect(() => {
    startTransition(() => {
      try {
        const prefs = JSON.parse(readLocal(preferenceKey) ?? "{}");
        if (prefs.theme === "dark" || prefs.theme === "light")
          setTheme(prefs.theme);
        if (Array.isArray(prefs.pinned))
          setPinned(
            prefs.pinned
              .filter((p: unknown) => typeof p === "string")
              .slice(0, 12),
          );
        const saved = JSON.parse(readLocal(scenarioKey) ?? "null");
        if (
          Array.isArray(saved) &&
          saved.length === 3 &&
          saved.every(
            (row, i) =>
              row?.label === scenarioDefaults[i].label &&
              ["growth", "margin", "wacc"].every(
                (k) => Number.isFinite(row[k]) && Math.abs(row[k]) <= 0.5,
              ) &&
              Number.isFinite(row.weight) &&
              row.weight >= 0 &&
              row.weight <= 100,
          )
        )
          setCasesConfig(saved);
        if (!initialSession) {
          const local = readSession(readLocal(viewKey));
          const selected = cases.find((item) => item.id === local?.caseId);
          const localInput =
            selected &&
            local &&
            !overlayIssue(selected, local.overlay) &&
            inputForSession(selected.company, local);
          if (selected && localInput) {
            setSnapshot(selected);
            setAssumptions(localInput.assumptions);
            setSolve(localInput.solveFor);
            setOverlay(localInput.overlay);
          }
        }
      } catch {
        /* Local preferences are optional. */
      }
    });
  }, [cases, initialSession]);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 4400);
    return () => window.clearTimeout(timer);
  }, [status]);

  function choose(item: Case, preserve = false) {
    setSnapshot(item);
    if (!preserve) {
      setAssumptions(item.defaults);
      setSolve("growth");
    }
    setOverlay(null);
    setTab("Overview");
    setSearch("");
    searchDialog.current?.close();
    if (window.location.search)
      window.history.replaceState(null, "", window.location.pathname);
  }
  function cancelLookup() {
    lookupController.current?.abort();
    lookupController.current = null;
    setLookupBusy(false);
    setLookupError("");
  }
  async function loadTicker() {
    if (!canLookup || lookupController.current) return;
    const controller = new AbortController();
    lookupController.current = controller;
    setLookupError("");
    setLookupBusy(true);
    try {
      const response = await fetch("/api/local-nse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker }),
        signal: controller.signal,
      });
      const value = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(value.error ?? "NSE lookup failed.");
      const imported = readSnapshot(value);
      if (!imported.success)
        throw new Error("The NSE delivery returned an invalid snapshot.");
      choose(toPrivateCase(imported.data));
      setStatus(ticker + " loaded from your NSE delivery");
    } catch (error) {
      if (!controller.signal.aborted)
        setLookupError(
          error instanceof Error ? error.message : "NSE lookup failed.",
        );
    } finally {
      if (lookupController.current === controller) {
        lookupController.current = null;
        setLookupBusy(false);
      }
    }
  }
  function togglePin() {
    const next = isPinned
      ? pinned.filter((id) => id !== snapshot.id)
      : [...pinned, snapshot.id].slice(-12);
    setPinned(next);
    saveLocal(preferenceKey, JSON.stringify({ theme, pinned: next }));
    setStatus(isPinned ? "Removed from watchlist" : "Added to watchlist");
  }
  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    saveLocal(preferenceKey, JSON.stringify({ theme: next, pinned }));
  }
  function editScenarios(next: Scenario[]) {
    setCasesConfig(next);
    saveLocal(scenarioKey, JSON.stringify(next));
  }
  function save() {
    if (!input) return;
    const local =
      snapshot.mode === "import"
        ? false
        : saveLocal(viewKey, JSON.stringify(sessionOf(snapshot.id, input)));
    setStatus(
      local ? "Snapshot saved in this browser" : "Snapshot download created",
    );
    download(
      new Blob(
        [
          JSON.stringify(
            snapshot.mode === "import"
              ? {
                  input,
                  evidence: snapshot.evidence,
                  historical: snapshot.historical,
                  prices: snapshot.prices,
                }
              : { input },
            null,
            2,
          ),
        ],
        {
          type: "application/json",
        },
      ),
      c.symbol + "-snapshot.json",
    );
  }
  async function share() {
    if (!input || snapshot.mode === "import") return;
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set(
      "snapshot",
      JSON.stringify(sessionOf(snapshot.id, input)),
    );
    try {
      await navigator.clipboard.writeText(url.toString());
      setStatus("Snapshot link copied");
    } catch {
      window.history.replaceState(null, "", url);
      setStatus("Snapshot link added to address bar");
    }
  }
  async function runExport(format: "csv" | "md" | "pdf") {
    if (!input || !result) return;
    setShowExport(false);
    setExporting(true);
    try {
      const { buildReport, reportMime } = await import("@/valuation/export");
      const body = await buildReport(input, format, result);
      download(
        new Blob([body], { type: reportMime[format] }),
        c.symbol + "-reverse-dcf." + format,
      );
      setStatus("Report exported");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }
  function importSnapshot() {
    try {
      if (new TextEncoder().encode(importText).length > maxImportBytes)
        throw new Error("Snapshot exceeds 256 KB.");
      const parsed = readSnapshot(JSON.parse(importText));
      if (!parsed.success) throw new Error(issueText(parsed.error.issues));
      choose(toPrivateCase(parsed.data));
      setSolve(parsed.data.input.solveFor);
      setOverlay(parsed.data.input.overlay);
      setImportText("");
      setImportError("");
      importDialog.current?.close();
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Import failed.");
    }
  }

  const mode =
    snapshot.mode === "research"
      ? "Historical replay"
      : snapshot.mode === "synthetic"
        ? "Synthetic dataset"
        : "Analyst data";
  const thesisDiff = result?.upside ?? null;
  const terminal = result?.thesis.base.terminalShare;
  return (
    <div className="terminal" data-theme={theme} aria-busy={refreshed}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="identity">
            <span className="brand-mark">
              <Activity size={17} strokeWidth={2.5} />
            </span>
            <strong>
              {brandName}
              <span>.</span>
            </strong>
            <i />
            <span className="workspace-label">Valuation workbench</span>
          </div>
          <button
            className="search-trigger"
            onClick={() => searchDialog.current?.showModal()}
          >
            <Search size={16} />
            <span>Search snapshots</span>
            <kbd>
              <Command size={12} /> K
            </kbd>
          </button>
          <div className="top-actions">
            <span className="mode-indicator">
              <b /> India equities
            </span>
            <button
              className="icon-button"
              onClick={toggleTheme}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
              aria-label={theme === "dark" ? "Light theme" : "Dark theme"}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="icon-button"
              title="Import snapshot"
              aria-label="Import snapshot"
              onClick={() => {
                setImportError("");
                importDialog.current?.showModal();
              }}
            >
              <Upload size={17} />
            </button>
          </div>
        </div>
      </header>
      <div className="shell">
        <header className="instrument">
          <div>
            <div className="ticker-meta">
              <span>
                {c.exchange} / {c.symbol}
              </span>
              <span className="pill">
                <i />
                {mode}
              </span>
            </div>
            <h1>{c.name}</h1>
            <div className="instrument-meta">
              <span>{snapshot.description}</span>
              <i />
              <span>{dateLabel(c.asOf)} IST</span>
              {related.map((item) => (
                <button
                  className="text-button"
                  key={item.id}
                  onClick={() => choose(item, true)}
                >
                  {item.id.endsWith("-pre") ? "Pre-event" : "Post-event"}{" "}
                  <ArrowUpRight size={12} />
                </button>
              ))}
            </div>
          </div>
          <div className="instrument-actions">
            {snapshot.mode !== "import" && (
              <button
                className={"icon-button bordered" + (isPinned ? " pinned" : "")}
                onClick={togglePin}
                aria-pressed={isPinned}
                title="Toggle watchlist"
                aria-label="Toggle watchlist"
              >
                <Bookmark size={16} fill={isPinned ? "currentColor" : "none"} />
              </button>
            )}
            {snapshot.mode !== "import" && (
              <button
                className="icon-button bordered"
                disabled={!input}
                onClick={share}
                title="Copy snapshot link"
                aria-label="Copy snapshot link"
              >
                <Link2 size={17} />
              </button>
            )}
            <div className="export-wrap">
              <button
                className="button primary export-button"
                disabled={!input || exporting}
                aria-expanded={showExport}
                onClick={() => setShowExport(!showExport)}
              >
                <Download size={15} />
                <span>{exporting ? "Exporting" : "Export"}</span>
                <ChevronDown size={13} />
              </button>
              {showExport && (
                <>
                  <button
                    className="menu-shade"
                    tabIndex={-1}
                    aria-label="Dismiss export options"
                    onClick={() => setShowExport(false)}
                  />
                  <div className="export-menu" aria-label="Export formats">
                    <button onClick={() => runExport("pdf")}>
                      <FileText size={15} /> Research PDF
                    </button>
                    <button onClick={() => runExport("csv")}>
                      <FileSpreadsheet size={15} /> Forecast CSV
                    </button>
                    <button onClick={() => runExport("md")}>
                      <FileText size={15} /> Markdown memo
                    </button>
                    <button
                      onClick={() => {
                        setShowExport(false);
                        save();
                      }}
                    >
                      <Bookmark size={15} /> Save snapshot
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        <div className="headline-metrics">
          <div>
            <span>Reference close</span>
            <strong>{rupee(c.price)}</strong>
            <small>INR / share</small>
          </div>
          <div className="focus-metric">
            <span>Market-implied input</span>
            <strong>
              {valueLabel(result?.solution.value ?? null, solveFor, 2)}
            </strong>
            <small>{solveLabels[solveFor]}</small>
          </div>
          <div>
            <span>Thesis value</span>
            <strong>{rupee(result?.thesis.expectedPrice)}</strong>
            <small
              className={
                thesisDiff !== null && thesisDiff >= 0 ? "positive" : "negative"
              }
            >
              {thesisDiff !== null &&
                (thesisDiff >= 0 ? (
                  <ArrowUpRight size={13} />
                ) : (
                  <ArrowDown size={13} />
                ))}{" "}
              {signedPct(thesisDiff)} vs close
            </small>
          </div>
          <div>
            <span>Terminal weight</span>
            <strong>{pct(terminal)}</strong>
            <small>Of baseline enterprise value</small>
          </div>
        </div>
        <div className="work-grid">
          <main id="workbench-main">
            <div className="analysis-nav">
              <nav aria-label="Analysis views">
                {tabs.map((t) => (
                  <button
                    key={t}
                    aria-current={t === tab ? "page" : undefined}
                    onClick={() => setTab(t)}
                  >
                    {t}
                    {t === "Evidence" && snapshot.evidence.length > 0 && (
                      <span>{snapshot.evidence.length}</span>
                    )}
                  </button>
                ))}
                <a className="assumptions-jump" href="#assumptions">
                  Inputs
                </a>
              </nav>
              {result && (
                <span
                  className={
                    "solve-badge " +
                    (result.solution.status === "solved" ? "positive" : "")
                  }
                >
                  {result.solution.status === "solved" ? (
                    <Check size={13} />
                  ) : (
                    <i />
                  )}{" "}
                  {statusLabel[result.solution.status]}
                </span>
              )}
            </div>
            {(!parsed.success || evidenceError) && (
              <div role="alert" className="warning">
                <strong>Check model inputs</strong>
                <p>
                  {evidenceError ??
                    (!parsed.success && issueText(parsed.error.issues))}
                </p>
              </div>
            )}
            {tab === "Evidence" && (
              <EvidenceView
                snapshot={snapshot}
                overlay={overlay}
                set={setOverlay}
                years={assumptions.years}
                result={result}
                peer={related[0]}
                input={input}
              />
            )}
            {input && result && (
              <>
                {tab === "Overview" && (
                  <Overview
                    snapshot={snapshot}
                    input={input}
                    result={result}
                    notes={notes}
                  />
                )}
                {tab === "Sensitivity" && <SensitivityView input={input} />}
                {tab === "Scenarios" && (
                  <ScenariosView
                    input={input}
                    cases={casesConfig}
                    edit={editScenarios}
                  />
                )}
                {tab === "Financials" && (
                  <FinancialsView snapshot={snapshot} result={result} />
                )}
              </>
            )}
          </main>
          <AssumptionPanel
            a={assumptions}
            set={setAssumptions}
            solveFor={solveFor}
            setSolve={setSolve}
            reset={() => {
              setAssumptions(snapshot.defaults);
              setOverlay(null);
              setSolve("growth");
              setStatus("Assumptions reset");
            }}
          />
        </div>
        <footer>
          <strong>
            {brandName.toUpperCase()} <span>/</span> INDIA
          </strong>
          <p>{disclaimer}</p>
          <span>INR · IST</span>
        </footer>
      </div>
      <div role="status" className={status ? "toast" : "sr-only"}>
        {status}
      </div>
      <dialog
        ref={searchDialog}
        aria-label="Search snapshots"
        onClose={cancelLookup}
      >
        <div className="section-heading">
          <h2>Search snapshots</h2>
          <button
            aria-label="Close search"
            className="icon-button"
            onClick={() => searchDialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <label className="search-field">
          <Search size={17} />
          <input
            placeholder="Ticker or issuer"
            aria-label="Ticker or issuer"
            value={search}
            onChange={(e) => {
              cancelLookup();
              setSearch(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              if (canLookup) void loadTicker();
              else if (matching[0]) choose(matching[0]);
            }}
          />
        </label>
        {localNseEnabled && (
          <div className="dialog-part">
            <button
              type="button"
              className="button primary"
              onClick={loadTicker}
              disabled={!canLookup || lookupBusy}
              aria-busy={lookupBusy}
            >
              <RefreshCw size={15} />{" "}
              {lookupBusy ? "Loading NSE data" : "Load from NSE"}
            </button>
            {lookupError && (
              <p role="alert" className="warning">
                {lookupError}
              </p>
            )}
          </div>
        )}
        {pinned.length > 0 && !search && (
          <div className="dialog-part">
            <span className="eyebrow">Watchlist</span>
            {cases
              .filter((item) => pinned.includes(item.id))
              .map((item) => (
                <button
                  className="result-button"
                  key={item.id}
                  onClick={() => choose(item)}
                >
                  <Bookmark size={15} />
                  <span>
                    {item.company.symbol} · {item.description}
                  </span>
                </button>
              ))}
          </div>
        )}
        <div className="dialog-part">
          <span className="eyebrow">Available snapshots</span>
          {matching.length ? (
            matching.map((item) => (
              <button
                className="result-button"
                key={item.id}
                onClick={() => choose(item)}
              >
                <strong>{item.company.symbol}</strong>
                <span>{item.description}</span>
                <small>{dateLabel(item.company.asOf)}</small>
              </button>
            ))
          ) : (
            <p className="empty">No matching snapshot.</p>
          )}
        </div>
      </dialog>
      <dialog ref={importDialog} aria-label="Import snapshot">
        <div className="section-heading">
          <h2>Import valuation snapshot</h2>
          <button
            aria-label="Close import"
            className="icon-button"
            onClick={() => importDialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <label className="import-field">
          <span>Snapshot JSON</span>
          <textarea
            rows={12}
            spellCheck={false}
            value={importText}
            onChange={(e) => setImportText(e.currentTarget.value)}
          />
        </label>
        <div className="inline-actions spaced">
          <button
            className="button small"
            onClick={() =>
              setImportText(
                JSON.stringify(
                  {
                    ...demoCase.company,
                    name: "Analyst snapshot",
                    symbol: "ANALYST",
                    source:
                      "Analyst-supplied example. Replace with sourced inputs.",
                  },
                  null,
                  2,
                ),
              )
            }
          >
            Load template
          </button>
          <label className="button small file-button">
            <Upload size={14} /> Open JSON
            <input
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                if (!file) return;
                if (file.size > maxImportBytes) {
                  setImportError("Snapshot exceeds 256 KB.");
                  return;
                }
                try {
                  setImportText(await file.text());
                  setImportError("");
                } catch {
                  setImportError("Unable to read the file.");
                }
              }}
            />
          </label>
          <button className="button primary small" onClick={importSnapshot}>
            Import
          </button>
        </div>
        {importError && (
          <p role="alert" className="warning">
            {importError}
          </p>
        )}
      </dialog>
    </div>
  );
}
