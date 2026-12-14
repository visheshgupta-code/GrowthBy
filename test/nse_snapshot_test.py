import gzip
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from import_nse_snapshot import bundle_from
from nse_eod_ca import IST, transport


class NseSnapshotTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        self.company = ROOT / "examples/manual-snapshot.json"
        self.feed = self.directory / "daily.CSV.gz"
        self.rows = (
            "1004,1,EXAMPLE,Board meeting scheduled,Agenda notified,121220251750,board.pdf\n"
            "1004,2,EXAMPLE,Royalty agreement,Licence signed,121220251759,terms.pdf\n"
            "1004,3,EXAMPLE,Board decision,After cutoff,121220251800,late.pdf\n"
            "1004,4,OTHER,Board meeting,Wrong issuer,121220251701,no.pdf\n"
        )
        self.feed.write_bytes(gzip.compress(self.rows.encode()))
        self.day = date(2025, 12, 12)
        self.captured = datetime(2025, 12, 13, tzinfo=IST)

    def test_cutoff_issuer_and_categories(self):
        bundle = bundle_from(self.company, self.feed, self.day, self.captured, 30)
        self.assertEqual(bundle["input"]["overlay"], None)
        self.assertEqual([e["category"] for e in bundle["evidence"]], ["Intangible", "Governance"])
        self.assertEqual(bundle["evidence"][0]["at"], "2025-12-12T18:00:00+05:30")
        self.assertNotIn("After cutoff", json.dumps(bundle))
        self.assertNotIn("Wrong issuer", json.dumps(bundle))

    def test_invalid_delivery_is_not_a_zero(self):
        self.feed.write_bytes(gzip.compress((self.rows + self.rows).encode()))
        with self.assertRaisesRegex(ValueError, "duplicate NSE"):
            bundle_from(self.company, self.feed, self.day, self.captured, 30)
        self.feed.write_bytes(gzip.compress(self.rows.replace("EXAMPLE", "OTHER").encode()))
        with self.assertRaisesRegex(ValueError, "No eligible announcements"):
            bundle_from(self.company, self.feed, self.day, self.captured, 30)

    def test_cli_uses_local_file_and_never_overwrites_output(self):
        output = self.directory / "private.snapshot.json"
        command = [sys.executable, str(ROOT / "scripts/import_nse_snapshot.py"), "--company", str(self.company),
                   "--date", str(self.day), "--file", str(self.feed), "--output", str(output)]
        env = {k: v for k, v in os.environ.items() if not k.startswith("NSE_EOD_CA_")}
        subprocess.run(command, env=env, check=True, capture_output=True)
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
        self.assertEqual(len(json.loads(output.read_text())["evidence"]), 2)
        again = subprocess.run(command, env=env, capture_output=True, text=True)
        self.assertIn("Output already exists", again.stderr)
        command[-1] = str(ROOT / "test" / "unsafe.snapshot.json")
        refused = subprocess.run(command, env=env, capture_output=True, text=True)
        self.assertIn("outside the Git repository", refused.stderr)

    def test_ssh_requires_verified_host_keys_and_read_only_paths(self):
        key = self.directory / "id"
        known = self.directory / "verified"
        key.touch(mode=0o600)
        known.touch(mode=0o600)
        env = {"NSE_EOD_CA_USER": "example", "NSE_EOD_CA_IDENTITY_FILE": str(key), "NSE_EOD_CA_KNOWN_HOSTS": str(known),
               "NSE_EOD_CA_DATA_PATH": "/primary", "NSE_EOD_CA_BACKUP_PATH": "/backup"}
        argv, user, paths = transport(env)
        self.assertIn("-oStrictHostKeyChecking=yes", argv)
        self.assertIn("-oUserKnownHostsFile=" + str(known), argv)
        self.assertEqual((user, paths), ("example", ["/primary", "/backup"]))
        with self.assertRaisesRegex(ValueError, "exchange-provisioned"):
            transport({**env, "NSE_EOD_CA_DATA_PATH": "/path/../bad"})
