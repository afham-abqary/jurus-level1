from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class MeOut(BaseModel):
    subject_id: str
    username: str
    full_name: str
    email: str | None = None
    roles: list[str]


class AppointmentCreate(BaseModel):
    clinic: str = Field(min_length=2, max_length=120)
    scheduled_at: datetime


class AppointmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    clinic: str
    scheduled_at: datetime
    status: str


class StaffAppointmentOut(BaseModel):
    id: int
    clinic: str
    scheduled_at: datetime
    status: str
    patient_name: str


class AssistanceCreate(BaseModel):
    category: str = Field(min_length=2, max_length=80)
    details: str = Field(min_length=2, max_length=2000)


class AssistanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    category: str
    details: str
    status: str


class NoticeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    body: str
    published_at: datetime
