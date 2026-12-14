import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime
from decimal import Decimal
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_nse_snapshot import snapshot_for
from nse_bhavcopy import read_close, report_name
from nse_delivery import fetch_asset
from nse_eod_ca import IST
from nse_indas import annual_filing

SYMBOL = "EXAMPLE"
ISIN = "INE000X01011"
DAY = date(2025, 12, 12)
CUTOFF = datetime(2025, 12, 12, 18, tzinfo=IST)
PRICE_AT = CUTOFF.replace(hour=17)
PUBLISHED = datetime(2025, 5, 10, 18, tzinfo=IST)
FILING = "INTEGRATED_FILING_INDAS_1_10052025174500_iXBRL_WEB.html"
HEADER = "TradDt,Sgmt,Src,ISIN,TckrSymb,SctySrs,ClsPric,FinInstrmNm\n"
PRICE_ROW = f"{DAY},CM,NSE,{ISIN},{SYMBOL},EQ,300.50,Example Industries\n"


def annual_html():
    def table(title, rows):
        return "<h3>" + title + "</h3><table>" + "".join(
            "<tr>" + "".join(f"<td>{value}</td>" for value in row) + "</tr>" for row in rows
        ) + "</table>"

    def statement(title, rows):
        return table(title, [("Amount in (Lakhs)",),
                             ("A", "Date of start of reporting period", "01-01-2025", "01-04-2024"),
                             ("B", "Date of end of reporting period", "31-03-2025", "31-03-2025"),
                             ("C", "Whether results are audited or unaudited", "Audited", "Audited"),
                             ("D", "Nature of report standalone or consolidated", "Consolidated", "Consolidated"),
                             *rows])

    return (
        table("General information about company", [
            ("NSE Symbol", SYMBOL), ("ISIN", ISIN), ("Type of company", "Main Board"),
            ("Class of security", "Equity"), ("Date of start of financial year", "01-04-2024"),
            ("Date of end of financial year", "31-03-2025"), ("Description of presentation currency", "INR"),
            ("Level of rounding used in financial results", "Lakhs"),
            ("Nature of report standalone or consolidated", "Consolidated"),
        ]) + statement("Financial Results Ind-AS", [
            ("", "Revenue from operations", "3,000", "1,20,000"), ("", "Other income", "100", "2,500"),
            ("", "Total profit before exceptional items and tax", "200", "17,000"),
            ("", "Finance costs", "90", "3,000"),
            ("", "Total profit (loss) for period", "400", "12,000"),
            ("", "Depreciation, depletion and amortisation expense", "100", "4,000"),
            ("", "Paid-up equity share capital", "350", "350"),
            ("", "Face value of equity share capital", "1", "1"),
        ]) + statement("Statement of Asset and Liabilities", [
            ("", "Cash and cash equivalents", "5,000"), ("", "Total assets", "1,00,000"),
            ("", "Total equity", "62,000"), ("", "Total liabilities", "38,000"),
            ("", "Borrowings, current", "2,000"), ("", "Borrowings, non-current", "12,000"),
            ("1", "Lease liabilities", "1,000"), ("1", "Lease liabilities", "500"),
            ("", "Non controlling interest", "2,000"),
        ]) + statement("Cash flow statement, indirect", [
            ("", "Net cash flows from (used in) operating activities", "18,000"),
            ("", "Purchase of property, plant and equipment", "4,500"),
            ("", "Purchase of intangible assets", "(500)"),
        ])
    )


class NseFundamentalsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.price = self.directory / report_name(DAY)
        self.price.write_text(HEADER + PRICE_ROW)
        self.filing = self.directory / FILING
        self.filing.write_text(annual_html())

    def snapshot(self, **options):
        params = dict(symbol=SYMBOL, cutoff=CUTOFF, trading_day=DAY, price_at=PRICE_AT,
                      price_file=self.price, filings=[(self.filing, PUBLISHED)],
                      scope="consolidated", now=CUTOFF)
        return snapshot_for(**(params | options))

    def test_imports_closing_price_and_all_three_statements_without_financial_input(self):
        snapshot = self.snapshot()
        c = snapshot["input"]["company"]
        self.assertEqual((c["price"], c["revenue"], c["ebit"], c["shares"]), (300.5, 1200, 175, 35_000_000))
        self.assertEqual((c["cash"], c["debt"], c["otherClaims"]), (50, 155, 20))
        row = snapshot["historical"][0]
        self.assertEqual((row["da"], row["equity"], row["netIncome"], row["operatingCash"], row["capex"]),
                         (40, 620, 120, 180, 50))
        self.assertEqual(snapshot["prices"][0]["availableAt"], PRICE_AT.isoformat())
        self.assertEqual(row["availableAt"], PUBLISHED.isoformat())

    def test_validates_zip_session_source_duplicate_and_timing(self):
        zip_path = self.price.with_suffix(".csv.zip")
        with ZipFile(zip_path, "w") as zf:
            zf.writestr(self.price.name, HEADER + PRICE_ROW + PRICE_ROW.replace(",EQ,", ",BE,"))
        self.assertEqual(read_close(zip_path, DAY, SYMBOL)[2], Decimal("300.50"))
        self.price.write_text(HEADER + PRICE_ROW * 2)
        with self.assertRaisesRegex(ValueError, "one NSE EQ close"):
            self.snapshot()
        self.price.write_text(HEADER + PRICE_ROW.replace(",NSE,", ",BSE,"))
        with self.assertRaisesRegex(ValueError, "only the requested NSE CM"):
            self.snapshot()
        with self.assertRaisesRegex(ValueError, "after session close"):
            self.snapshot(price_at=PRICE_AT.replace(hour=14))
        with self.assertRaisesRegex(ValueError, "after session close"):
            self.snapshot(price_at=PRICE_AT.replace(hour=20))

    def test_rejects_late_mismatched_or_unreconciled_filing(self):
        html = annual_html()
        for changed, symptom in [
            (html.replace(ISIN, "INE000X01022"), "ISIN"),
            (html.replace("38,000", "34,000"), "do not reconcile"),
            (html.replace("Audited", "Unaudited"), "audited annual"),
            (html.replace("01-04-2024", "01-10-2024"), "complete prior financial year"),
            (html.replace("Lakhs)", "Crores)"), "units disagree"),
            (html.replace("<td>1,20,000</td>", ""), "annual data column"),
        ]:
            with self.subTest(symptom=symptom):
                with self.assertRaisesRegex(ValueError, symptom):
                    annual_filing(changed, FILING, PUBLISHED, CUTOFF, SYMBOL, ISIN, "consolidated")
        with self.assertRaisesRegex(ValueError, "not available"):
            annual_filing(html, FILING, PUBLISHED, PUBLISHED.replace(hour=17), SYMBOL, ISIN, "consolidated")
        with self.assertRaisesRegex(ValueError, "not available"):
            annual_filing(html, FILING.replace("10052025", "13122025"), PUBLISHED, CUTOFF,
                          SYMBOL, ISIN, "consolidated")

    def test_base_output_runs_offline_and_cannot_overwrite(self):
        output = self.directory / "valuation.snapshot.json"
        command = [sys.executable, str(ROOT / "scripts/build_nse_snapshot.py"), "--symbol", SYMBOL,
                   "--as-of", CUTOFF.isoformat(), "--price-date", DAY.isoformat(),
                   "--price-available-at", PRICE_AT.isoformat(), "--bhavcopy", str(self.price),
                   "--filing", str(self.filing), PUBLISHED.isoformat(), "--output", str(output)]
        subprocess.run(command, check=True, capture_output=True)
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
        self.assertEqual(json.loads(output.read_text()), self.snapshot())
        subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", """
            import assert from 'node:assert/strict';
            import { readFileSync } from 'node:fs';
            import { readSnapshot } from './src/data/import-snapshot.ts';
            import { analyse } from './src/valuation/analysis.ts';
            const parsed = readSnapshot(JSON.parse(readFileSync(process.argv[1], 'utf8')));
            assert.ok(parsed.success);
            assert.equal(parsed.data.prices[0].close, parsed.data.input.company.price);
            assert.ok(Number.isFinite(analyse(parsed.data.input).thesis.base.valuePerShare));
        """, str(output)], check=True, cwd=ROOT)
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertIn("Output already exists", result.stderr)

    def test_read_only_sftp_batch_requires_matching_path_and_host_key_checks(self):
        config = self.directory / "ssh_config"
        config.touch()
        remote = "/subscriber/" + self.price.name
        target = self.directory / "download"
        target.mkdir()
        with patch.dict(os.environ, {"IMPLIEDBY_NSE_SSH_CONFIG": str(config)}), patch("nse_delivery.subprocess.run") as run:
            def delivery(cmd, *, input, cwd, **_rest):
                self.assertIn("-oStrictHostKeyChecking=yes", cmd)
                self.assertEqual(cmd[-1], "nse-prices")
                self.assertEqual(input, f'get "{remote}" "{self.price.name}"\n')
                (cwd / self.price.name).write_text(HEADER + PRICE_ROW)
                return subprocess.CompletedProcess(cmd, 0)

            run.side_effect = delivery
            result = fetch_asset("nse-prices", remote, self.price.name, target, 1000)
            self.assertEqual(result, target / self.price.name)
            with self.assertRaisesRegex(ValueError, "expected file"):
                fetch_asset("nse-prices", "/subscriber/../" + self.price.name, self.price.name, target, 1000)
            self.assertEqual(run.call_count, 1)
