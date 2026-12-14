"""Import a final NSE cash-market UDiFF close, never an intraday last price."""

import csv
from datetime import date
from decimal import Decimal
from io import StringIO
import re
from zipfile import ZipFile

from nse_eod_ca import require

REPORTS = "https://www.nseindia.in/all-reports"
MAX_BYTES = 16 * 1024 * 1024


def report_name(day):
    return f"BhavCopy_NSE_CM_0_0_0_{day:%Y%m%d}_F_0000.csv"


def read_close(path, day, symbol):
    require(0 < path.stat().st_size <= MAX_BYTES, "Unexpected bhavcopy size")
    if path.suffix.lower() == ".zip":
        with ZipFile(path) as archive:
            entries = [entry for entry in archive.infolist() if not entry.is_dir()]
            require(len(entries) == 1 and entries[0].filename == report_name(day),
                    "Expected one final NSE CM UDiFF CSV for the requested trading date")
            with archive.open(entries[0]) as handle:
                payload = handle.read(MAX_BYTES + 1)
    else:
        require(path.name == report_name(day), "Expected the original final NSE CM UDiFF CSV filename")
        payload = path.read_bytes()
    require(len(payload) <= MAX_BYTES, "Bhavcopy exceeds size limit")
    reader = csv.DictReader(StringIO(payload.decode("utf-8-sig"), newline=""), strict=True)
    required = {"TradDt", "Sgmt", "Src", "ISIN", "TckrSymb", "SctySrs", "ClsPric", "FinInstrmNm"}
    headers = reader.fieldnames or []
    require(required.issubset(headers) and len(set(headers)) == len(headers), "Unsupported UDiFF headers")
    matches = []
    for row in reader:
        require(None not in row and None not in row.values(), "Incomplete UDiFF row")
        require(row["Sgmt"] == "CM" and row["Src"] == "NSE" and date.fromisoformat(row["TradDt"]) == day,
                "Bhavcopy must contain only the requested NSE CM trading day")
        if row["TckrSymb"] == symbol and row["SctySrs"] == "EQ":
            matches.append(row)
    require(len(matches) == 1, "Expected one NSE EQ close for the requested ticker and trading date")
    row = matches[0]
    require(re.fullmatch(r"IN[A-Z0-9]{9}[0-9]", row["ISIN"]), "Missing or invalid bhavcopy ISIN")
    raw_close = row["ClsPric"]
    require(re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", raw_close) and Decimal("0.0001") <= Decimal(raw_close) <= 10**7,
            "Invalid closing price")
    return row["ISIN"], " ".join(row["FinInstrmNm"].split()) or symbol, Decimal(raw_close)
