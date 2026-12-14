"""Convert subscription delivery metadata into ImpliedBy's discovery catalog."""

import argparse
import csv
from datetime import datetime
import json
import os
from pathlib import Path
import tempfile

from nse_eod_ca import IST, require
from nse_lookup import MAX_INDEX, load_index, newest_filing, newest_price, outside_checkout, TICKER


def read_metadata(path, columns, limit):
    path = outside_checkout(path)
    require(path.is_file() and 0 < path.stat().st_size <= MAX_INDEX, "Unexpected metadata file size")
    with path.open(encoding="utf-8-sig", newline="") as body:
        reader = csv.DictReader(body, strict=True)
        require(len(reader.fieldnames or []) == len(columns) and set(reader.fieldnames or []) == set(columns),
                "Expected CSV columns: " + ", ".join(columns))
        records = []
        for row in reader:
            require(len(records) < limit and None not in row and all(isinstance(v, str) for v in row.values()),
                    "Malformed or oversized metadata CSV")
            records.append({k: v.strip() for k, v in row.items()})
    return records


def catalog(prices_path, filings_path, as_of, now):
    prices = read_metadata(prices_path, ("tradingDate", "availableAt", "file"), 370)
    filings = read_metadata(filings_path, ("symbol", "scope", "periodEnd", "publishedAt", "file"), 40000)
    raw = {"version": 1, "generatedAt": as_of.isoformat(), "prices": prices, "filings": filings}
    _, _, timestamp = load_index(raw, now)
    newest_price(prices, timestamp, now)
    groups = {}
    for row in filings:
        require(TICKER.fullmatch(row["symbol"]) and row["scope"] in ("consolidated", "standalone"),
                "Invalid filing symbol or scope")
        groups.setdefault((row["symbol"], row["scope"]), []).append(row)
    require(groups, "Expected at least one supported annual filing")
    for (symbol, scope), rows in groups.items():
        newest_filing(rows, symbol, scope, timestamp)
    return raw


def save_index(directory, data):
    parent = outside_checkout(directory)
    require(parent.is_dir(), "Expected a private catalog directory")
    payload = (json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n").encode()
    require(len(payload) <= MAX_INDEX, "Delivery index exceeds size limit")
    with tempfile.NamedTemporaryFile(dir=parent, delete=False) as handle:
        pending = Path(handle.name)
        try:
            handle.write(payload)
            handle.close()
            os.replace(pending, parent / "impliedby-catalog.json")
        finally:
            pending.unlink(missing_ok=True)


def main():
    from build_nse_snapshot import instant

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prices", type=Path, required=True)
    parser.add_argument("--filings", type=Path, required=True)
    parser.add_argument("--as-of", type=instant, required=True, help="Confirmed watermark from the subscriber's delivery index")
    parser.add_argument("--directory", type=Path, required=True)
    args = parser.parse_args()
    save_index(args.directory, catalog(args.prices, args.filings, args.as_of, datetime.now(IST)))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, csv.Error) as error:
        raise SystemExit(str(error)) from None
