# GrowthBy India

GrowthBy is an MIT-licensed reverse DCF workbench for Indian equities. Solve for implied growth, operating margin, capital efficiency or terminal ROIC. Test assumptions with scenario weights, sensitivity tables and Monte Carlo draws. The built-in case is fictional. No account, data subscription or API key is required to run the app.

## Run locally

With Node.js 24 and npm:

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [localhost:3000](http://127.0.0.1:3000).

## Bring your own data for free

Select **Import snapshot → Load template** to enter your own numbers, or use **Open JSON** with the [example snapshot](examples/manual-snapshot.json). You can paste a bare company object or open a complete saved snapshot. For a complete example, copy the example outside the repository, then replace the fictional numbers and source. Use nominal INR crore for company amounts, INR per share for the price, actual share counts, and fractional rates (0.12 = 12%). Use an offset-bearing as-of time and only information available by that time.

Optional `historical` rows supply statement periods with `end` and `availableAt`. Optional `prices` rows have `date`, `close`, `availableAt` and a source `url`. Optional `evidence` rows describe a board decision, intangible, capital allocation, operating event or other filing. The importer rejects later disclosures and duplicate evidence IDs. See the [snapshot schema](src/data/import-snapshot.ts) and [valuation inputs](src/valuation/schema.ts) for fields and bounds. Event evidence is descriptive only. Any valuation effect must be entered as a separate scenario with a quantified impact.

The browser reads the snapshot and runs valuations and PDF, CSV, Markdown and JSON exports locally. Imports are not stored in the browser or included in shareable links. Use **Export → Save snapshot** to retain a copy. If you call the optional HTTP analysis or export endpoints yourself, their request body is sent to the server you call; use your own local instance for sensitive data. Treat downloaded files as private.

## Connect an NSE subscription

Follow the [NSE connection guide](docs/NSE-ACCESS.md) to confirm entitlements, connect a private local mirror or SFTP delivery, refresh the catalog, and run a ticker-only lookup. GrowthBy supports final cash-equity closing prices and compatible audited annual Ind AS statements. An announcements-only subscription does not provide both. The guide also covers importing downloaded files without a live connection.

## Verify and deploy

```sh
npm run lint
npm run typecheck
npm test
npm run test:nse
npm run build
npm run verify:bundle
npx playwright install chromium
npm run test:e2e
```

For Vercel, import this checkout only. Use the **Next.js** preset, root `./`, Node.js **24.x**, install `npm ci`, build `npm run build`, and the preset's default output. No environment variables or NSE credentials are needed. The public provider can serve only the synthetic case; no private research datasets, forecast locks or validation results are included.

## How valuation works

`src/valuation/` contains the pure projection and solver. The model projects EBIT, cash taxes and sales-based reinvestment through two explicit growth stages; steady-state reinvestment is terminal NOPAT × terminal growth ÷ terminal ROIC. The next year's free cash flow is capitalized at WACC less terminal growth, and cash, debt and claims bridge enterprise to equity value. A bracketed Newton step with bisection fallback solves one assumption at a time against the input price; diagnostics flag non-unique or unattainable targets. Visuals and controls live in `src/components/`. API routes support `GET /api/cases`, `POST /api/analysis`, and `POST /api/export/{pdf,csv,md}`; POST accepts the `input` from a saved snapshot.

For research only. Not investment advice.
