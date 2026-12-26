"""Home, analytics and Excel reports."""

import json
from datetime import date

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from api.security import current_user
from data_management.services import academic_year_service, payment_service, report_service, settings_service
from data_management.services.report_service import ReportFilter
from helper.school_calendar import academic_year_start_for
from reports.excel import build_workbook

router = APIRouter(tags=["dashboard"], dependencies=[Depends(current_user)])
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def table(frame: pd.DataFrame) -> dict:
    data = json.loads(frame.to_json(orient="split", date_format="iso", index=False))
    return {
        "columns": data["columns"],
        "rows": data["data"],
        "money": [c for c in data["columns"] if c in report_service.MONEY_COLUMNS],
    }


def workbook(sheets, title: str, stub: str) -> Response:
    school = settings_service.get_settings()[settings_service.SCHOOL_NAME]
    content = build_workbook(sheets, title, school, money_columns=report_service.MONEY_COLUMNS)
    name = "".join(c if c.isalnum() or c in "-_" else "_" for c in stub)
    return Response(
        content, media_type=XLSX, headers={"Content-Disposition": f'attachment; filename="{name}.xlsx"'}
    )


def report_filter(
    academic_year_id: int,
    as_of: date | None = None,
    student_class: str | None = None,
    section: str | None = None,
    category: str | None = None,
) -> ReportFilter:
    return ReportFilter(academic_year_id, as_of, student_class or None, section or None, category or None)


def _summary(filters: ReportFilter) -> dict:
    summary = report_service.dashboard(filters)
    milestone = summary["next_milestone"]
    summary["next_milestone"] = {"due_date": milestone[0], "percent": milestone[1]} if milestone else None
    return summary


@router.get("/dashboard/home")
def home():
    year = academic_year_service.get_current_year()
    return {
        "year": year,
        "summary": _summary(ReportFilter(academic_year_id=year.id)) if year else None,
        "recent": payment_service.list_payments(limit=10),
    }


@router.get("/dashboard/summary")
def summary(filters: ReportFilter = Depends(report_filter)):
    return _summary(filters)


@router.get("/dashboard/trend")
def trend(filters: ReportFilter = Depends(report_filter)):
    return table(report_service.monthly_trend(filters))


@router.get("/dashboard/defaulters")
def defaulters(filters: ReportFilter = Depends(report_filter)):
    return table(report_service.defaulters(filters))


@router.get("/dashboard/defaulters.xlsx")
def defaulters_file(filters: ReportFilter = Depends(report_filter)):
    year = academic_year_service.get_year(filters.academic_year_id)
    as_of = report_service.effective_as_of(year, filters.as_of)
    return workbook(
        {"Not paid": report_service.defaulters(filters)},
        f"Overdue fees {year.label} as of {as_of:%d-%m-%Y}",
        f"overdue_{year.label}_{as_of:%Y%m%d}",
    )


@router.get("/dashboard/breakdowns")
def breakdowns(filters: ReportFilter = Depends(report_filter)):
    return {
        "classes": table(report_service.class_breakdown(filters)),
        "methods": table(report_service.payment_method_split(filters)),
        "categories": table(report_service.category_breakdown(filters)),
    }


@router.get("/dashboard/terms")
def terms():
    return table(report_service.term_comparison())


@router.get("/dashboard/range")
def date_range(date_from: date, date_to: date, filters: ReportFilter = Depends(report_filter)):
    if date_from > date_to:
        raise HTTPException(409, "'From' must be before 'To'.")
    sheets = report_service.custom_report(date_from, date_to, filters)
    payments = sheets["Payments"]
    total = int(round(payments["Amount (Rs)"].sum() * 100)) if len(payments) else 0
    return {"total_paise": total, "by_fee_type": table(sheets["By fee type"]), "payments": table(payments)}


# ---------- Excel reports ----------


def report(
    kind: str,
    month: int | None = None,
    year: int | None = None,
    include_all: bool = False,
    start_year: int | None = None,
    academic_year_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    student_class: str | None = None,
    section: str | None = None,
    category: str | None = None,
    methods: list[str] = Query(default=[]),
    fee_types: list[str] = Query(default=[]),
):
    """Builds the sheets for one report. Returns (sheets, title, file name)."""
    years = academic_year_service.list_years()
    current_id = next((y.id for y in years if y.is_current), years[0].id if years else 0)

    def filters(year_id: int) -> ReportFilter:
        return report_filter(year_id, None, student_class, section, category)

    if kind == "monthly" and month and year and 1 <= month <= 12 and 2000 <= year <= 2100:
        first = date(year, month, 1)
        return (
            report_service.monthly_report(first, include_all, filters(current_id)),
            f"Monthly report {first:%b %Y}",
            f"monthly_{first:%Y_%m}",
        )
    if kind == "financial" and start_year and 2000 <= start_year <= 2100:
        label = f"{start_year}-{(start_year + 1) % 100:02d}"
        return (
            report_service.financial_year_report(start_year, filters(current_id)),
            f"Financial year {label}",
            f"financial_year_{start_year}",
        )
    if kind == "term" and academic_year_id:
        term = academic_year_service.get_year(academic_year_id)
        return (
            report_service.operational_year_report(filters(term.id)),
            f"School term {term.label}",
            f"school_term_{term.label}",
        )
    if kind == "custom" and date_from and date_to:
        if date_from > date_to:
            raise HTTPException(409, "'From' must be before 'To'.")
        year_id = next(
            (y.id for y in years if y.start_date.year == academic_year_start_for(date_from)), current_id
        )
        sheets = report_service.custom_report(
            date_from, date_to, filters(year_id), methods or None, fee_types or None
        )
        return (
            sheets,
            f"Collections {date_from:%d %b %Y} - {date_to:%d %b %Y}",
            f"custom_{date_from:%Y%m%d}_{date_to:%Y%m%d}",
        )
    raise HTTPException(422, "Choose the report options.")


@router.get("/reports/preview")
def preview(built=Depends(report)):
    sheets, title, _ = built
    return {"title": title, "sheets": [{"name": name, **table(frame)} for name, frame in sheets.items()]}


@router.get("/reports/download")
def download(built=Depends(report)):
    return workbook(*built)
