# ImpliedBy India

ImpliedBy is an MIT-licensed reverse DCF workbench for Indian equities. Solve for implied growth, operating margin, capital efficiency or terminal ROIC. Test assumptions with scenario weights, sensitivity tables and Monte Carlo draws. The built-in case is fictional. No account, data subscription or API key is required to run the app.

## Run locally

With Node.js 24 and npm:

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [localhost:3000](http://127.0.0.1:3000).

## Bring your own data for free

Select **Import snapshot → Load template** to enter your own numbers, or use **Open JSON** with the [example snapshot](examples/manual-snapshot.json). You can paste a bare company object or open a complete saved snapshot. For a complete example, copy the example outside the repository, then replace the fictional numbers and source. Use nominal INR crore for company amounts, INR per share for the price, actual share counts, and fractional rates (0.12 = 12%). Use an offset-bearing as-of time and only information available by that time.

Optional `historical` rows supply statement periods with `end` and `availableAt`. Optional `evidence` rows describe a board decision, intangible, capital allocation, operating event or other filing. The importer rejects later disclosures and duplicate evidence IDs. See the [snapshot schema](src/data/import-snapshot.ts) and [valuation inputs](src/valuation/schema.ts) for fields and bounds. Filings are evidence only. Any valuation effect must be entered as a separate scenario with a quantified impact.

The browser reads the snapshot and runs valuations and PDF, CSV, Markdown and JSON exports locally. Imports are not stored in the browser or included in shareable links. Use **Export → Save snapshot** to retain a copy. If you call the optional HTTP analysis or export endpoints yourself, their request body is sent to the server you call; use your own local instance for sensitive data. Treat downloaded files as private.

## Connect an NSE subscription

The included local connector supports **NSE Corporate Data EOD v1.2 corporate announcements (CA)** only. It does not fetch market prices, historical financial statements or live quotations. Supply your own valuation inputs in JSON, then attach entitled announcements for that issuer and date.

Use Python 3.11+ and OpenSSH `sftp` on macOS or Linux. Confirm the product, access route, entitlement and usage rights with NSE. Set these variables in your local shell, outside the repository:

| Variable | Value from your onboarding |
| --- | --- |
| `NSE_EOD_CA_USER` | Provisioned read-only username |
| `NSE_EOD_CA_IDENTITY_FILE` | Path to your private SSH key (permissions `0600` or stricter) |
| `NSE_EOD_CA_KNOWN_HOSTS` | Absolute path to the host keys independently verified with NSE |
| `NSE_EOD_CA_DATA_PATH` | Primary provisioned data directory |
| `NSE_EOD_CA_BACKUP_PATH` | Backup provisioned directory (use the primary value if only one is assigned) |

```sh
python3 scripts/import_nse_snapshot.py \
  --company "$HOME/impliedby-inputs/company.json" \
  --date YYYY-MM-DD \
  --output "$HOME/impliedby-inputs/with-announcements.snapshot.json"
```

Use a completed exchange date at or before your valuation cutoff. With a previously downloaded entitled file, add `--file /absolute/path/CA_DDMMYYYY.CSV.gz`; that mode makes no network connection. Open the resulting JSON in the workbench. It is written as a new owner-only file outside the repository. The connector treats an announcement as eligible only after the reported minute has elapsed. An unavailable file or a lack of eligible rows is not proof of zero announcements. The exchange is the authority on corrections and access; verify original filings before assigning any effect.

Keep licensed data, inputs, exports, credentials and known-host files outside the repository and out of Vercel. The [NSE data usage policy](https://www.nseindia.in/static/market-data/nse-data-policy) and your subscription agreement govern the data, including permitted use and redistribution. The MIT license covers software, not NSE material.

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
