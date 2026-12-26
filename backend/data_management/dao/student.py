from datetime import date

from sqlmodel import Field

from data_management.dao.base import TimestampMixin
from statics import StudentStatus


class Student(TimestampMixin, table=True):
    """Permanent student identity. Class, section and roll number live on StudentEnrollment."""

    __tablename__ = "student"

    id: int | None = Field(default=None, primary_key=True)
    admission_no: str = Field(unique=True)
    name: str = Field(index=True)
    date_of_birth: date | None = None
    category: str | None = None
    status: str = Field(default=StudentStatus.ACTIVE.value)
    date_of_join: date | None = None
    class_joined: str | None = None
    date_of_leaving: date | None = None
    identifier_id: int | None = Field(default=None, foreign_key="identifier.id", unique=True)
    notes: str | None = None
