"""NSE Corporate Data EOD v1.2 transport and announcement decoder."""

import csv
from datetime import datetime, time, timedelta
import gzip
import io
from pathlib import Path
import re
import stat
import subprocess
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")


def require(condition, message):
    if not condition:
        raise ValueError(message)


SOURCE = "https://www.nseindia.com/static/market-data/corporate-data-subscription"
FIELD_LIMIT = 4096
MAX_UNCOMPRESSED = 96 * 1024 * 1024
MAX_RAW = 32 * 1024 * 1024


def candidates(data_path, backup_path):
    for candidate in (data_path, backup_path):
        require(re.fullmatch(r"/[A-Za-z0-9_./-]+", candidate) and ".." not in candidate.split("/"),
                "Use an absolute exchange-provisioned directory with no shell syntax")
    return [data_path.rstrip("/"), backup_path.rstrip("/")]


def transport(env):
    user, identity, known_host, route, backup = (
        env.get("NSE_EOD_CA_" + key) for key in ("USER", "IDENTITY_FILE", "KNOWN_HOSTS", "DATA_PATH", "BACKUP_PATH")
    )
    require(all((user, identity, known_host, route, backup)), "NSE EOD CA is not provisioned; see the onboarding runbook")
    require(re.fullmatch(r"[A-Za-z0-9_.-]+", user), "Invalid provisioned SFTP user")
    require(Path(identity).is_file() and Path(known_host).is_file(), "Identity key or verified host-key file unavailable")
    require(not Path(identity).stat().st_mode & (stat.S_IRWXG | stat.S_IRWXO), "Identity file must be private")
    return [
        "sftp", "-F", "/dev/null", "-b", "-", "-P", "6010", "-i", identity,
        "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oIdentitiesOnly=yes",
        "-oConnectTimeout=12", "-oServerAliveInterval=10", "-oServerAliveCountMax=2",
        "-oUserKnownHostsFile=" + known_host, "-oGlobalKnownHostsFile=/dev/null",
    ], user, candidates(route, backup)


def download(day, local, config):
    command, user, paths = config
    suffix = day.strftime("%d%m%Y")
    trigger = f"CORP_EOD_{suffix}.trg"
    ca = f"CA_{suffix}.CSV.gz"
    failures = []
    for directory in dict.fromkeys(paths):
        for n, host in enumerate(("eodsftp1.nseindia.com", "eodsftp2.nseindia.com"), start=1):
            marker, raw = local / "trigger", local / "ca.csv.gz"
            marker.unlink(missing_ok=True)
            raw.unlink(missing_ok=True)
            # SFTP batch commands stop on failure, so data cannot be fetched before the trigger succeeds.
            job = f'get "{directory}/{trigger}" trigger\nget "{directory}/{ca}" ca.csv.gz\n'
            try:
                got = subprocess.run([*command, user + "@" + host], input=job, cwd=local,
                                     text=True, capture_output=True, timeout=75)
                if got.returncode == 0 and marker.is_file() and raw.is_file():
                    require(0 < raw.stat().st_size <= MAX_RAW and marker.stat().st_size <= 65536, "Unexpected feed file size")
                    return raw, marker, host
                failures.append(f"server {n}: " + ("CA absent or unreadable after trigger" if marker.exists() else "trigger or connection unavailable"))
            except subprocess.TimeoutExpired:
                failures.append(f"server {n}: connection or transfer timed out")
    raise ValueError("No verified delivery; record a coverage gap. " + "; ".join(failures))


def ca_archive(raw, day, at):
    require(0 < raw.stat().st_size <= MAX_RAW, "Unexpected feed file size")
    with gzip.open(raw, "rb") as body:
        payload = body.read(MAX_UNCOMPRESSED + 1)
    require(len(payload) <= MAX_UNCOMPRESSED, "Oversized CA feed")
    csv.field_size_limit(FIELD_LIMIT)
    rows, sequences = [], set()
    for row in csv.reader(io.StringIO(payload.decode("utf-8-sig"), newline=""), strict=True):
        require(len(row) == 7 and row[0].strip() == "1004", "Unsupported CA row layout; check the delivered schema")
        _, seq, symbol, desc, details, raw_time, attachment = (part.strip() for part in row)
        require(re.fullmatch(r"[0-9]{1,10}", seq) and int(seq) > 0 and int(seq) not in sequences,
                "Invalid or duplicate NSE daily sequence")
        sequences.add(int(seq))
        require(re.fullmatch(r"[0-9]{12}", raw_time), "Invalid NSE minute timestamp")
        disclosed = datetime.strptime(raw_time, "%d%m%Y%H%M").replace(tzinfo=IST)
        require(disclosed.date() == day and disclosed <= at, "CA date/time inconsistent with delivery")
        require(re.fullmatch(r"[A-Z0-9&_.-]{1,25}", symbol) and desc, "Invalid symbol or announcement description")
        rows.append({
            "exchangeId": day.strftime("%Y%m%d") + "-" + str(int(seq)),
            "symbol": symbol, "disseminatedAt": disclosed.isoformat(), "timestampPrecision": "minute",
            "title": desc, "summary": details, "attachmentName": attachment or None,
        })
    require(rows, "Empty CA data is not verified zero announcements")
    begin = datetime.combine(day, time(), IST)
    return {"from": begin.isoformat(), "to": (begin + timedelta(days=1)).isoformat(),
            "capturedAt": at.isoformat(), "source": SOURCE, "coverage": "partial",
            "coverageNote": "Licensed CA daily extract parsed; close-of-day completeness, corrections and second-level chronology need reconciliation.",
            "filings": rows}
