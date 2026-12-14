"""Build a private valuation snapshot from NSE CM UDiFF and audited annual Ind AS."""

import argparse
import csv
from datetime import date, datetime, time
from decimal import Decimal
import os
from pathlib import Path, PurePosixPath
import re
import tempfile
from zipfile import BadZipFile

from import_nse_snapshot import add_announcements, check_snapshot_output, default_assumptions, write_snapshot
from nse_bhavcopy import MAX_BYTES, REPORTS, read_close, report_name
from nse_delivery import fetch_asset
from nse_eod_ca import IST, download, require, transport
from nse_indas import ARCHIVE_NAME, CRORE, annual_filing

MAX_HTML = 16 * 1024 * 1024


def instant(value):
    at = datetime.fromisoformat(value)
    if at.utcoffset() is None:
        raise argparse.ArgumentTypeError("Timestamp must include a UTC offset, for example +05:30")
    return at.astimezone(IST)


def check_timing(cutoff, trading_day, price_at, now):
    require(cutoff <= now and trading_day <= cutoff.date(), "Use a past cutoff and a trading date at or before it")
    require(datetime.combine(trading_day, time(15, 30), IST) <= price_at <= cutoff,
            "Close must be marked available after session close and by the cutoff")


def snapshot_for(symbol, cutoff, trading_day, price_at, price_file, filings, scope, now):
    require(re.fullmatch(r"[A-Z0-9][A-Z0-9&.-]{0,19}", symbol), "Invalid NSE symbol")
    require(1 <= len(filings) <= 20, "Supply one to twenty annual filings")
    check_timing(cutoff, trading_day, price_at, now)
    isin, name, price = read_close(price_file, trading_day, symbol)
    history = {}
    for path, published in filings:
        require(0 < path.stat().st_size <= MAX_HTML, "Filing is empty or exceeds the supported size")
        filing = annual_filing(path.read_text(encoding="utf-8-sig"), path.name, published, cutoff, symbol, isin, scope)
        prior = history.get(filing.end)
        if prior is None or filing.available_at > prior.available_at:
            history[filing.end] = filing
        elif filing.available_at == prior.available_at:
            require(filing == prior, "Conflicting filings for the same period and publication timestamp")
    ordered = sorted(history.values(), key=lambda f: f.end, reverse=True)
    latest = ordered[0]
    require(latest.end <= trading_day, "Base financial period ends after the reference trading date")
    require((cutoff.date() - latest.end).days <= 550, "Latest audited annual filing is more than 550 days old")
    require(1 <= latest.shares <= 10**13 and latest.revenue >= Decimal("0.0001") and abs(latest.ebit) <= latest.revenue * 2 and
            max(latest.cash, latest.debt, latest.revenue, abs(latest.ebit), latest.minority) <= 10**10,
            "Filing amounts or share count are outside valuation bounds")
    require(price * latest.shares / CRORE + latest.debt + latest.minority > latest.cash,
            "Positive reference enterprise value is required")
    company = {
        "symbol": symbol, "name": name[:100], "exchange": "NSE", "currency": "INR",
        "asOf": cutoff.isoformat(), "periodEnd": latest.end.isoformat(), "price": float(price),
        "revenue": float(latest.revenue), "ebit": float(latest.ebit), "shares": latest.shares,
        "cash": float(latest.cash), "debt": float(latest.debt), "otherClaims": float(latest.minority),
        "source": f"NSE CM UDiFF {trading_day} / {scope} Ind AS FY {latest.end} ({isin}); cash equivalents, FY-end shares and book minority interests are proxies. Review cash and later capital changes."
    }
    return {
        "input": {"company": company, "assumptions": default_assumptions(), "solveFor": "growth", "overlay": None},
        "historical": [filing.historical() for filing in ordered],
        "prices": [{"date": trading_day.isoformat(), "close": float(price), "url": REPORTS,
                    "availableAt": price_at.isoformat()}],
        "evidence": [],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--symbol", required=True)
    parser.add_argument("--as-of", required=True, type=instant)
    parser.add_argument("--price-date", required=True, type=date.fromisoformat)
    parser.add_argument("--price-available-at", type=instant, required=True, help="Actual publication time of the final close")
    parser.add_argument("--scope", choices=("consolidated", "standalone"), default="consolidated")
    prices = parser.add_mutually_exclusive_group(required=True)
    prices.add_argument("--bhavcopy", type=Path, help="Local final UDiFF .csv or .csv.zip")
    prices.add_argument("--price-remote", help="Entitled absolute SFTP path to the final UDiFF .csv or .csv.zip")
    parser.add_argument("--price-host", help="OpenSSH alias for the price entitlement")
    parser.add_argument("--filing-host", help="OpenSSH alias for entitled Integrated Filing HTML")
    parser.add_argument("--filing", action="append", nargs=2, default=[], metavar=("LOCAL_HTML", "PUBLISHED_AT"))
    parser.add_argument("--filing-remote", action="append", nargs=2, default=[], metavar=("REMOTE_HTML", "PUBLISHED_AT"))
    parser.add_argument("--announcements", action="append", nargs=2, default=[], metavar=("DATE", "CA_FILE"))
    parser.add_argument("--fetch-announcements", action="append", default=[], type=date.fromisoformat, metavar="DATE")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    check_snapshot_output(args.output)
    now = datetime.now(IST)
    check_timing(args.as_of, args.price_date, args.price_available_at, now)
    require(1 <= len(args.filing) + len(args.filing_remote) <= 20, "Supply one to twenty --filing or --filing-remote pairs")
    require(bool(args.price_remote) == bool(args.price_host), "Use --price-remote and --price-host together")
    require(bool(args.filing_remote) == bool(args.filing_host), "Use --filing-remote and --filing-host together")
    require(len(args.announcements) + len(args.fetch_announcements) <= 10, "Supply at most ten announcement dates")
    filings = [(Path(path), instant(at)) for path, at in args.filing]
    remotes = [(remote, instant(at)) for remote, at in args.filing_remote]
    require(all(at <= args.as_of for _, at in [*filings, *remotes]), "Financial filing was not available by the valuation cutoff")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        price_file = args.bhavcopy
        if args.price_remote:
            name = report_name(args.price_date) + (".zip" if args.price_remote.endswith(".zip") else "")
            price_file = fetch_asset(args.price_host, args.price_remote, name, directory, MAX_BYTES)
        for remote, at in remotes:
            name = PurePosixPath(remote).name
            require(ARCHIVE_NAME.fullmatch(name), "Expected the original NSE Integrated Filing Ind AS HTML filename")
            filings.append((fetch_asset(args.filing_host, remote, name, directory, MAX_HTML), at))
        result = snapshot_for(args.symbol.upper(), args.as_of, args.price_date, args.price_available_at,
                              price_file, filings, args.scope, now)
        for day, path in args.announcements:
            add_announcements(result, Path(path), date.fromisoformat(day), now, 30, require_match=False)
        for day in args.fetch_announcements:
            require(day <= args.as_of.date() and day < now.date(), "Use completed announcement dates at or before the cutoff")
            raw, _, _ = download(day, directory, transport(os.environ))
            add_announcements(result, raw, day, now, 30, require_match=False)
        write_snapshot(args.output, result)
    print(f"Created private snapshot: {len(result['historical'])} annual statement set(s), "
          f"{len(result['prices'])} close, {len(result['evidence'])} announcement(s).")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, OSError, EOFError, csv.Error, BadZipFile, argparse.ArgumentTypeError) as error:
        raise SystemExit(str(error)) from None
