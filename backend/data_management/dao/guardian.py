from sqlmodel import Field

from data_management.dao.base import TimestampMixin


class Guardian(TimestampMixin, table=True):
    """A parent / guardian. Linked to one or more students through StudentGuardian."""

    __tablename__ = "guardian"

    id: int | None = Field(default=None, primary_key=True)
    name: str
    mobile_number: str | None = Field(default=None, index=True)
    year_of_birth: int | None = None
