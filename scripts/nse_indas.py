"""Read annual figures from an NSE Integrated Filing - Ind AS rendered report."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from html.parser import HTMLParser
import re

from nse_eod_ca import IST, require

ARCHIVE_NAME = re.compile(r"INTEGRATED_FILING_INDAS_\d{1,15}_(\d{14})_iXBRL_WEB\.html", re.I)
ARCHIVE = "https://nsearchives.nseindia.com/corporate/ixbrl/"
CRORE = Decimal(10_000_000)
UNITS = {"rupees": Decimal(1), "actuals": Decimal(1), "thousands": Decimal(1000),
         "lakhs": Decimal(100_000), "millions": Decimal(1_000_000), "crores": CRORE}
SECTIONS = {
    "general information about company": "identity",
    "financial results ind as": "income",
    "statement of asset and liabilities": "balance",
    "statement of assets and liabilities": "balance",
    "cash flow statement indirect": "cashflow",
    "cash flow statement direct": "cashflow",
    "format for reporting segment wise revenue results and capital employed along with the company results": "",
    "other comprehensive income": "",
    "details of impact of audit qualification": "",
    "notes on financial results": "",
}
ABSENT = {"", "-", "--", "\u2013", "\u2014", "NA", "N/A", "null"}


def key(text):
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


class FilingHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows = []
        self.row = None
        self.cell = None
        self.muted = None

    def handle_starttag(self, tag, attrs):
        if self.muted:
            return
        if tag in ("script", "style"):
            self.muted = tag
        elif tag == "tr":
            self.close_row()
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.close_cell()
            self.cell = []

    def handle_endtag(self, tag):
        if self.muted:
            if self.muted == tag:
                self.muted = None
        elif tag in ("td", "th"):
            self.close_cell()
        elif tag == "tr":
            self.close_row()

    def handle_data(self, data):
        if self.muted:
            return
        if self.cell is not None:
            self.cell.append(data)
        elif self.row is None and (key(data) in SECTIONS or key(data).startswith("amount in ")):
            self.rows.append([data])

    def close_cell(self):
        if self.cell is not None:
            self.row.append(" ".join(" ".join(self.cell).split()))
            self.cell = None

    def close_row(self):
        self.close_cell()
        if self.row:
            self.rows.append(self.row)
        self.row = None


def group_rows(html):
    parser = FilingHTML()
    parser.feed(html)
    parser.close()
    parser.close_row()
    sections = {}
    section = ""
    for row in parser.rows:
        for i, value in enumerate(row):
            label = key(value)
            if label in SECTIONS and not any(row[i + 1:]):
                # A row labelled Other comprehensive income with data is not a section title.
                section = SECTIONS[label]
                break
            if not section:
                continue
            if label.startswith("amount in ") and not any(row[i + 1:]):
                sections.setdefault(section, {}).setdefault("section unit", []).append([label[10:]])
                break
            if label and not label.isdecimal() and not (len(label) == 1 and i == 0):
                sections.setdefault(section, {}).setdefault(label, []).append(row[i + 1:])
                break
    return sections


def cell(rows, *labels, required=True):
    # Published tables can have spacer cells before the data, but their data columns are last.
    matching = [row[-1] for label in labels for row in rows.get(key(label), [])
                if row and row[-1] not in ABSENT]
    require(len(set(matching)) <= 1, "Conflicting values in filing: " + labels[0])
    require(matching or not required, "Missing figure in filing: " + labels[0])
    return matching[0] if matching else None


def number(value):
    if value is None:
        return None
    value = value.strip().replace("\u2212", "-")
    if value.startswith("(") and value.endswith(")"):
        value = "-" + value[1:-1].strip()
    require(re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{2})*,[0-9]{3}|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?", value),
            "Unsupported numeric format in filing")
    return Decimal(value.replace(",", ""))


def calendar_date(value):
    if re.fullmatch(r"\d{2}-\d{2}-\d{4}", value):
        return datetime.strptime(value, "%d-%m-%Y").date()
    return date.fromisoformat(value)


@dataclass(frozen=True)
class AnnualFiling:
    end: date
    available_at: datetime
    scope: str
    url: str
    revenue: Decimal
    ebit: Decimal
    da: Decimal | None
    operating_cash: Decimal
    capex: Decimal | None
    net_income: Decimal
    cash: Decimal
    debt: Decimal
    equity: Decimal
    minority: Decimal
    shares: int

    def historical(self):
        return {"period": "FY " + self.end.isoformat(), "end": self.end.isoformat(),
                "availableAt": self.available_at.isoformat(), "url": self.url,
                "revenue": float(self.revenue), "ebit": float(self.ebit),
                "da": None if self.da is None else float(self.da), "operatingCash": float(self.operating_cash),
                "capex": None if self.capex is None else float(self.capex), "netIncome": float(self.net_income),
                "cash": float(self.cash), "equity": float(self.equity)}


def annual_filing(html, name, published, cutoff, symbol, isin, scope):
    archive = ARCHIVE_NAME.fullmatch(name)
    require(archive, "Keep the original NSE Integrated Filing Ind AS HTML filename")
    archived = datetime.strptime(archive[1], "%d%m%Y%H%M%S").replace(tzinfo=IST)
    require(published.utcoffset() is not None, "The exchange dissemination timestamp must include its UTC offset")
    available = max(archived, published.astimezone(IST))
    require(available <= cutoff, "Financial filing was not available by the valuation cutoff")
    sections = group_rows(html)
    require(all(name in sections for name in ("identity", "income", "balance", "cashflow")),
            "Expected NSE Integrated Filing Ind AS HTML with all three financial statements")
    info, income, balance, flow = (sections[name] for name in ("identity", "income", "balance", "cashflow"))
    require(cell(info, "NSE Symbol").upper() == symbol and cell(info, "ISIN").upper() == isin,
            "Filing symbol or ISIN does not match the NSE cash-equity price")
    require(key(cell(info, "Class of security")) == "equity" and key(cell(info, "Type of company")) == "main board",
            "Only NSE main-board equity filings are supported")
    require(key(cell(info, "Description of presentation currency")) in ("inr", "indian rupee", "indian rupees"),
            "Expected an INR filing")
    scope_label = "Nature of report standalone or consolidated"
    require(key(cell(info, scope_label)) == scope, "Filing does not match the requested accounting scope")
    start = calendar_date(cell(info, "Date of start of financial year"))
    end = calendar_date(cell(info, "Date of end of financial year"))
    require(364 <= (end - start).days <= 365 and end < available.date(), "Expected a complete prior financial year")

    unit = key(cell(info, "Level of rounding used in financial results"))
    require(unit in UNITS, "Unsupported rounding unit in filing")
    for rows in (income, balance, flow):
        section_unit = cell(rows, "section unit", required=False)
        require(section_unit is None or section_unit == unit, "Statement and filing units disagree")
        require(calendar_date(cell(rows, "Date of start of reporting period")) == start and
                calendar_date(cell(rows, "Date of end of reporting period")) == end and
                key(cell(rows, "Whether results are audited or unaudited")) == "audited" and
                key(cell(rows, scope_label)) == scope, "Expected matching audited annual statements in the requested scope")
    multiplier = UNITS[unit]
    income_width = max(len(row) for row in income["date of start of reporting period"])

    def statement_cell(rows, *labels, required=True):
        if rows is income and income_width >= 2:
            for label in labels:
                for row in rows.get(key(label), []):
                    require(len(row) >= income_width, "Cannot identify an annual data column for " + labels[0])
        return cell(rows, *labels, required=required)

    def amount(rows, *labels, required=True):
        value = number(statement_cell(rows, *labels, required=required))
        return None if value is None else value * multiplier / CRORE

    revenue = amount(income, "Revenue from operations")
    other_income = amount(income, "Other income")
    pre_exception = amount(income, "Total profit before exceptional items and tax", "Profit before exceptional items and tax")
    finance = amount(income, "Finance costs", "Finance cost")
    ebit = pre_exception + finance - other_income
    net_income = amount(income, "Total profit (loss) for period", "Total profit (loss) for the period",
                        "Profit (loss) for period", "Profit (loss) for the period")
    da = amount(income, "Depreciation, depletion and amortisation expense", "Depreciation and amortisation expense", required=False)
    cash = amount(balance, "Cash and cash equivalents")
    equity = amount(balance, "Total equity")
    assets = amount(balance, "Total assets")
    liabilities = amount(balance, "Total liabilities")
    tolerance = multiplier / CRORE * 2
    require(assets > 0 and liabilities >= 0 and abs(assets - equity - liabilities) <= tolerance,
            "Assets do not reconcile to equity and liabilities")
    debt_parts = [amount(balance, label, required=False) for label in ("Borrowings current", "Borrowings non-current",
                                                                       "Lease liabilities current", "Lease liabilities non-current")]
    leases = [number(v) * multiplier / CRORE for row in balance.get("lease liabilities", [])
              if row and (v := row[-1]) not in ABSENT]
    require(not (leases and any(v is not None for v in debt_parts[2:])) and len(leases) <= 2,
            "Ambiguous lease debt lines in balance sheet")
    reported_debt = [v for v in debt_parts if v is not None] + leases
    require(reported_debt and all(v >= 0 for v in reported_debt), "Missing or negative borrowing and lease disclosures")
    debt = sum(reported_debt, Decimal(0))
    minority = amount(balance, "Non controlling interest", "Non controlling interests", required=False) or Decimal(0)
    require(cash >= 0 and minority >= 0 and debt <= liabilities + tolerance and cash <= assets + tolerance,
            "Cash, debt or minority interests fail the balance sheet checks")

    operating = amount(flow, "Net cash flows from (used in) operating activities",
                       "Net cash flow from (used in) operating activities")
    purchases = [amount(flow, label, required=False) for label in ("Purchase of property, plant and equipment",
                                                                   "Purchase of intangible assets",
                                                                   "Purchase of intangible assets under development")]
    capex = None if purchases[0] is None else sum(abs(v) for v in purchases if v is not None)
    paid = amount(income, "Paid-up equity share capital", "Paid up equity share capital")
    face = number(statement_cell(income, "Face value of equity share capital", "Face value of equity share"))
    require(paid > 0 and face > 0 and revenue > 0, "Expected positive equity share capital, face value and revenue")
    shares = int((paid * CRORE / face).to_integral_value(rounding=ROUND_HALF_UP))
    return AnnualFiling(end, available, scope, ARCHIVE + name, revenue, ebit, da, operating, capex, net_income,
                        cash, debt, equity, minority, shares)
