"""Resolve a ticker against an authorised, point-in-time NSE delivery index."""

import argparse
import csv
from datetime import date, datetime, time, timedelta
import json
from pathlib import Path, PurePosixPath
import re
import sys
import tempfile
from zipfile import BadZipFile

from build_nse_snapshot import MAX_HTML, instant, snapshot_for
from import_nse_snapshot import MAX_BUNDLE
from nse_bhavcopy import MAX_BYTES, report_name
from nse_delivery import fetch_asset
from nse_eod_ca import IST, require
from nse_indas import ARCHIVE_NAME

ROOT = Path(__file__).resolve().parents[1]
TICKER = re.compile(r"[A-Z0-9][A-Z0-9&.-]{0,19}")
ARCHIVE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,149}")
MAX_INDEX = 8 * 1024 * 1024


class LookupError(ValueError):
    def __init__(self, code):
        self.code = code
        super().__init__(code)


def outside_checkout(path):
    candidate = Path(path).expanduser()
    require(candidate.is_absolute(), "Local delivery paths must be absolute")
    candidate = candidate.resolve(strict=True)
    require(not candidate.is_relative_to(ROOT), "Keep licensed inputs outside the checkout")
    return candidate


def read_json(path, size):
    require(path.is_file() and 0 < path.stat().st_size <= size, "Delivery index or configuration exceeds bounds")

    def unique_pairs(pairs):
        parsed = dict(pairs)
        require(len(pairs) == len(parsed), "Duplicate JSON key")
        return parsed

    with path.open("rb") as handle:
        payload = handle.read(size + 1)
    require(len(payload) <= size, "Delivery index or configuration exceeds bounds")
    return json.loads(payload, object_pairs_hook=unique_pairs)


def shape(obj, keys):
    require(isinstance(obj, dict) and set(obj) == set(keys.split()), "Unsupported delivery index or config")


def source(raw):
    if isinstance(raw, dict) and "directory" in raw:
        shape(raw, "directory")
        directory = outside_checkout(raw["directory"])
        require(directory.is_dir(), "Expected a local delivery directory")
        return directory
    shape(raw, "host remoteDirectory")
    remote = raw["remoteDirectory"]
    require(re.fullmatch(r"/[A-Za-z0-9_./-]+", remote) and ".." not in remote.split("/"), "Invalid SFTP directory")
    return raw["host"], remote.rstrip("/")


def get(delivery, name, work, cap):
    require(ARCHIVE.fullmatch(name), "Invalid delivery filename")
    if isinstance(delivery, Path):
        candidate = (delivery / name).resolve(strict=True)
        require(candidate.parent == delivery and candidate.is_file(), "Delivery must be a file inside its directory")
        require(0 < candidate.stat().st_size <= cap, "Delivery size outside bounds")
        return candidate
    host, base = delivery
    return fetch_asset(host, str(PurePosixPath(base) / name), name, work, cap, timeout=15)


def load_index(raw, now):
    shape(raw, "version generatedAt prices filings")
    require(type(raw["version"]) is int and raw["version"] == 1, "Unsupported index version")
    generated = instant(raw["generatedAt"])
    if not (now - timedelta(days=7) <= generated <= now):
        raise LookupError("stale")
    require(isinstance(raw["prices"], list) and 0 < len(raw["prices"]) <= 370 and
            isinstance(raw["filings"], list) and len(raw["filings"]) <= 40000, "Unexpected index size")
    return raw["prices"], raw["filings"], generated


def newest_price(rows, generated, now):
    sessions = {}
    for row in rows:
        shape(row, "tradingDate availableAt file")
        day = date.fromisoformat(row["tradingDate"])
        at = instant(row["availableAt"])
        name = report_name(day)
        require(row["file"] in (name, name + ".zip") and datetime.combine(day, time(15, 30), IST) <= at <= generated
                and day not in sessions,
                "Invalid or duplicate price session")
        sessions[day] = at, row["file"]
    day = max(sessions)
    if now.date() - day > timedelta(days=7):
        raise LookupError("stale")
    return day, *sessions[day]


def newest_filing(rows, ticker, scope, generated):
    revisions = {}
    for row in rows:
        shape(row, "symbol scope periodEnd publishedAt file")
        if row["symbol"] != ticker or row["scope"] != scope:
            continue
        end = date.fromisoformat(row["periodEnd"])
        published = instant(row["publishedAt"])
        archive = ARCHIVE_NAME.fullmatch(row["file"])
        require(archive, "Unsupported annual filing filename")
        archived = datetime.strptime(archive[1], "%d%m%Y%H%M%S").replace(tzinfo=IST)
        at = max(published, archived)
        require(end < published.date() and at <= generated,
                "Invalid annual filing date or filename")
        key = end, at
        require(key not in revisions, "Duplicate annual filing revision")
        revisions[key] = published, row["file"]
    if not revisions:
        raise LookupError("no_filing")
    end, at = max(revisions)
    return end, *revisions[end, at]


def lookup(ticker, config_path, now):
    require(TICKER.fullmatch(ticker), "Invalid NSE ticker")
    try:
        config = read_json(outside_checkout(config_path), 16384)
        shape(config, "index prices filings scope")
        scope = config["scope"]
        require(scope in ("consolidated", "standalone"), "Invalid accounting scope")
        index_delivery, price_delivery, filing_delivery = (source(config[k]) for k in ("index", "prices", "filings"))
    except (ValueError, TypeError, OSError):
        raise LookupError("config") from None

    with tempfile.TemporaryDirectory(prefix="impliedby-nse-") as tmp:
        work = Path(tmp)
        try:
            prices, filings, generated = load_index(
                read_json(get(index_delivery, "impliedby-catalog.json", work, MAX_INDEX), MAX_INDEX), now)
            day, price_at, price_name = newest_price(prices, generated, now)
            end, published, filing_name = newest_filing(filings, ticker, scope, generated)
            price = get(price_delivery, price_name, work, MAX_BYTES)
            filing = get(filing_delivery, filing_name, work, MAX_HTML)
            try:
                snapshot = snapshot_for(ticker, now, day, price_at, price, [(filing, published)], scope, now)
            except ValueError as error:
                if str(error) == "Expected one NSE EQ close for the requested ticker and trading date":
                    raise LookupError("no_close") from None
                raise
            require(snapshot["input"]["company"]["periodEnd"] == end.isoformat(), "Index and filing period disagree")
            require(instant(snapshot["historical"][0]["availableAt"]) <= generated, "Archived filing follows index cutoff")
            return snapshot
        except LookupError:
            raise
        except (OSError, EOFError, TypeError, ValueError, csv.Error, BadZipFile, argparse.ArgumentTypeError, KeyError):
            raise LookupError("delivery") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ticker")
    parser.add_argument("--config", type=Path, required=True)
    args = parser.parse_args()
    try:
        payload = json.dumps(lookup(args.ticker.upper(), args.config, datetime.now(IST)), allow_nan=False)
        require(len(payload.encode()) <= MAX_BUNDLE, "Snapshot exceeds import limit")
        print(payload)
    except LookupError as error:
        print(error.code, file=sys.stderr)
        raise SystemExit(1) from None
    except (TypeError, ValueError):
        print("delivery", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
