"""Attach licensed NSE announcements to a locally supplied valuation snapshot."""

import argparse
from datetime import date, datetime, timedelta
import csv
import json
import os
from pathlib import Path
import re
import tempfile

from nse_eod_ca import IST, ca_archive, download, require, transport


MAX_BUNDLE = 256 * 1024
SOURCE_NOTE = ("NSE EOD announcement summary. Time conservatively rounded to the end of the "
               "reported minute. Confirm the original filing and terms before modelling.")
RULES = [
    ("Capital allocation", r"buy.back|dividend|tender|equity rais|fund.rais|share capital"),
    ("Intangible", r"trademark|royalt|licen[cs]|patent|intellectual property|brand|customer agreement"),
    ("Operations", r"commission|commercial (?:production|operation)|debottleneck|capacity expansi"),
    ("Governance", r"board meeting|appointment|resignation"),
]


def bundle_from(company_file, raw, day, captured, limit):
    require(company_file.stat().st_size <= MAX_BUNDLE, "Input exceeds the workbench's 256 KB limit")
    value = json.loads(company_file.read_text(encoding="utf-8"))
    require(isinstance(value, dict), "Expected company or saved snapshot JSON")
    if "input" in value:
        bundle = {k: value[k] for k in ("input", "historical", "evidence") if k in value}
        company = bundle["input"]["company"]
    else:
        company = value
        bundle = {"input": {"company": company, "assumptions": default_assumptions(), "solveFor": "growth", "overlay": None}}

    symbol = company["symbol"]
    require(company["exchange"] == "NSE" and re.fullmatch(r"[A-Z0-9][A-Z0-9&.-]{0,19}", symbol),
            "An NSE company snapshot matching the feed symbol is required")
    cutoff = datetime.fromisoformat(company["asOf"])
    require(cutoff.utcoffset() is not None and cutoff <= captured, "Expected a past offset-bearing snapshot cutoff")
    require(day <= cutoff.astimezone(IST).date(), "Feed date follows the snapshot cutoff")
    records = [r for r in ca_archive(raw, day, captured)["filings"] if r["symbol"] == symbol]
    evidence = bundle.get("evidence", [])
    require(isinstance(evidence, list) and len(evidence) <= 100, "Expected up to 100 existing evidence records")
    by_id = {r["id"]: r for r in evidence}
    require(len(by_id) == len(evidence), "Duplicate existing evidence ID")
    matched = []
    for row in records:
        # The feed only resolves to the minute, so its first safe eligible time is the next minute.
        at = datetime.fromisoformat(row["disseminatedAt"]) + timedelta(minutes=1)
        if at > cutoff:
            continue
        story = row["title"] + " " + row["summary"]
        category = next((c for c, pattern in RULES if re.search(pattern, story, re.I)), "Filing")
        matched.append({
            "id": "nse-ca-" + row["exchangeId"], "at": at.isoformat(), "title": row["title"][:150],
            "category": category, "fact": (row["summary"] or row["title"])[:2500],
            "treatment": SOURCE_NOTE + (" Attachment: " + row["attachmentName"][:200] if row["attachmentName"] else ""),
        })
    require(matched, "No eligible announcements for this issuer at the supplied cutoff")
    for row in sorted(matched, key=lambda r: (r["at"], r["id"]), reverse=True)[:limit]:
        if row["id"] in by_id:
            require(by_id[row["id"]] == row, "Same delivery ID has revised content; review before merging")
        by_id[row["id"]] = row
    bundle["evidence"] = list(by_id.values())
    require(len(bundle["evidence"]) <= 100, "Merged snapshot exceeds 100 evidence records")
    return bundle


def default_assumptions():
    source = Path(__file__).resolve().parents[1] / "examples" / "manual-snapshot.json"
    return json.loads(source.read_text(encoding="utf-8"))["input"]["assumptions"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--company", type=Path, required=True)
    parser.add_argument("--date", type=date.fromisoformat, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--file", type=Path, help="Use an already downloaded entitled CA CSV.gz instead of SFTP")
    parser.add_argument("--limit", type=int, default=30)
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    require(not args.output.resolve().is_relative_to(repo), "Write licensed snapshots outside the Git repository")
    require(not args.output.exists(), "Output already exists")
    require(1 <= args.limit <= 100, "Limit must be between 1 and 100")
    with tempfile.TemporaryDirectory() as path:
        now = datetime.now(IST)
        require(args.date < now.date(), "Use a completed exchange date")
        raw = args.file if args.file else download(args.date, Path(path), transport(os.environ))[0]
        bundle = bundle_from(args.company, raw, args.date, now, args.limit)
        payload = (json.dumps(bundle, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
        require(len(payload) <= MAX_BUNDLE, "Snapshot exceeds 256 KB; reduce the announcement limit")
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(payload)
    print(f"Created private snapshot with {len(bundle['evidence'])} evidence records.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, csv.Error, EOFError) as error:
        raise SystemExit(str(error)) from None
