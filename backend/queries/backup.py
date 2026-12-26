"""Table-level SQL used by backup and restore (plain sqlite3 connections)."""

import sqlite3

# Parent tables first: the order used for inserting during an Excel restore.
TABLE_ORDER = [
    "academic_year",
    "identifier",
    "student",
    "guardian",
    "student_guardian",
    "student_enrollment",
    "fee_plan",
    "fee_milestone",
    "student_fee_due",
    "receipt_counter",
    "payment",
    "payment_allocation",
    "app_user",
    "app_setting",
]


def all_tables(conn: sqlite3.Connection) -> set:
    return {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def table_names(conn: sqlite3.Connection) -> list[str]:
    existing = all_tables(conn)
    return [table for table in TABLE_ORDER if table in existing]


def schema_version(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0] or 0


def integrity_ok(conn: sqlite3.Connection) -> bool:
    return conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def column_types(conn: sqlite3.Connection, table: str) -> dict[str, str]:
    return {row[1]: (row[2] or "").upper() for row in conn.execute(f'PRAGMA table_info("{table}")')}


def row_count(conn: sqlite3.Connection, table: str) -> int:
    return conn.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]


def insert(conn: sqlite3.Connection, table: str, record: dict) -> None:
    columns = ", ".join(f'"{column}"' for column in record)
    placeholders = ", ".join("?" for _ in record)
    conn.execute(f'INSERT INTO "{table}" ({columns}) VALUES ({placeholders})', list(record.values()))


def delete_all(conn: sqlite3.Connection, table: str) -> None:
    conn.execute(f'DELETE FROM "{table}"')


def drop_payment_delete_guard(conn: sqlite3.Connection) -> str:
    """Payments are normally undeletable; returns the trigger SQL so it can be put back."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_payment_no_delete'"
    ).fetchone()
    conn.execute("DROP TRIGGER IF EXISTS trg_payment_no_delete")
    return row[0] if row else ""


def void_payment(conn: sqlite3.Connection, payment_id: int, fields: dict) -> None:
    conn.execute(
        "UPDATE payment SET is_voided = 1, void_reason = ?, voided_on = ?, voided_by = ? WHERE id = ?",
        (fields["void_reason"], fields["voided_on"], fields["voided_by"], payment_id),
    )


def foreign_key_violations(conn: sqlite3.Connection) -> list:
    return conn.execute("PRAGMA foreign_key_check").fetchall()
