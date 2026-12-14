from datetime import date, datetime, time, timedelta
import csv
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from nse_fundamentals_test import CUTOFF, DAY, FILING, HEADER, PRICE_AT, PRICE_ROW, PUBLISHED, SYMBOL, annual_html, report_name
from nse_eod_ca import IST
from nse_lookup import LookupError, lookup
from build_nse_catalog import catalog, save_index


def write_delivery(folder, day=DAY, price_at=PRICE_AT, generated=CUTOFF):
    price_name = report_name(day)
    (folder / price_name).write_text(HEADER + PRICE_ROW.replace(DAY.isoformat(), day.isoformat()))
    (folder / FILING).write_text(annual_html())
    index = {
        "version": 1,
        "generatedAt": generated.isoformat(),
        "prices": [{"tradingDate": day.isoformat(), "availableAt": price_at.isoformat(), "file": price_name}],
        "filings": [{"symbol": SYMBOL, "scope": "consolidated", "periodEnd": "2025-03-31",
                     "publishedAt": PUBLISHED.isoformat(), "file": FILING}],
    }
    index_path = folder / "impliedby-catalog.json"
    index_path.write_text(json.dumps(index))
    config_path = folder / "impliedby-nse.config.json"
    config_path.write_text(json.dumps({"scope": "consolidated", **{
        name: {"directory": str(folder)} for name in ("index", "prices", "filings")
    }}))
    return config_path, index_path, index


class NseLookupTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        self.config, self.index_path, self.index = write_delivery(self.folder)

    def test_ticker_resolves_latest_close_and_latest_filing_revision(self):
        previous = self.index["prices"][0].copy()
        previous.update(tradingDate="2025-12-11", file=previous["file"].replace("20251212", "20251211"))
        self.index["prices"].insert(0, previous)
        revised = self.index["filings"][0].copy()
        revised.update(publishedAt=PUBLISHED.replace(day=12).isoformat(), file=FILING.replace("10052025", "12052025"))
        (self.folder / revised["file"]).write_text((self.folder / FILING).read_text().replace("1,20,000", "1,30,000"))
        self.index["filings"].insert(0, revised)
        self.index_path.write_text(json.dumps(self.index))
        result = lookup(SYMBOL, self.config, CUTOFF)
        company = result["input"]["company"]
        self.assertEqual((company["price"], company["revenue"]), (300.50, 1300))
        self.assertEqual(result["prices"][0]["date"], DAY.isoformat())
        self.assertTrue(result["historical"][0]["url"].endswith(revised["file"]))

    def test_stale_or_inconsistent_metadata_fails_closed(self):
        with self.assertRaisesRegex(LookupError, "stale"):
            lookup(SYMBOL, self.config, CUTOFF + timedelta(days=8))
        with self.assertRaisesRegex(LookupError, "no_filing"):
            lookup("UNKNOWN", self.config, CUTOFF)
        self.index["filings"][0]["periodEnd"] = "2025-03-30"
        self.index_path.write_text(json.dumps(self.index))
        with self.assertRaisesRegex(LookupError, "delivery"):
            lookup(SYMBOL, self.config, CUTOFF)

    def test_does_not_follow_symlinks_outside_configured_delivery(self):
        file = self.folder / FILING
        file.unlink()
        file.symlink_to(Path(__file__).resolve())
        with self.assertRaisesRegex(LookupError, "delivery"):
            lookup(SYMBOL, self.config, CUTOFF)

    def test_remote_mode_reads_only_the_catalog_and_two_selected_files(self):
        config = {"scope": "consolidated", **{
            kind: {"host": "example-" + kind, "remoteDirectory": "/" + kind}
            for kind in ("index", "prices", "filings")
        }}
        self.config.write_text(json.dumps(config))
        with patch("nse_lookup.fetch_asset") as fetch:
            def delivered(host, remote, name, work, limit, *, timeout):
                self.assertTrue(host.startswith("example-"))
                self.assertTrue(remote.endswith("/" + name))
                self.assertEqual(timeout, 15)
                return self.folder / name

            fetch.side_effect = delivered
            self.assertEqual(lookup(SYMBOL, self.config, CUTOFF)["input"]["company"]["price"], 300.50)
            self.assertEqual([call.args[2] for call in fetch.call_args_list],
                             ["impliedby-catalog.json", self.index["prices"][0]["file"], FILING])

    def test_normalized_delivery_metadata_generates_owner_only_catalog(self):
        def metadata(name):
            path = self.folder / (name + ".csv")
            rows = self.index[name]
            with path.open("w", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
                writer.writeheader()
                writer.writerows(rows)
            return path

        self.index_path.unlink()
        save_index(self.folder, catalog(metadata("prices"), metadata("filings"), CUTOFF, CUTOFF))
        self.assertEqual(self.index_path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(lookup(SYMBOL, self.config, CUTOFF)["input"]["company"]["price"], 300.50)


if __name__ == "__main__":
    now = datetime.now(IST)
    day = now.date() - timedelta(days=1)
    folder = Path(sys.argv[1]).resolve()
    _, index_path, index = write_delivery(folder, day, datetime.combine(day, time(18), IST), now)
    # Shift the synthetic fiscal year with the test clock.
    baseline = date(now.year - (1 if now.month < 6 else 0), 3, 31)
    new_name = FILING.replace("052025", "05" + str(baseline.year))
    html = annual_html().replace("2024", "PREVIOUS").replace("2025", str(baseline.year))
    (folder / new_name).write_text(html.replace("PREVIOUS", str(baseline.year - 1)))
    index["filings"][0].update(periodEnd=baseline.isoformat(), file=new_name,
                              publishedAt=datetime(baseline.year, 5, 10, 18, tzinfo=IST).isoformat())
    index_path.write_text(json.dumps(index))
