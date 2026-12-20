# appointment API, patients only see their own rows
from datetime import datetime, timezone
from fastapi import FastAPI, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .auth import verify_token, require_role
from . import models, schemas

app = FastAPI(title="Healthcare Appointment API", docs_url=None, redoc_url=None)


def _roles(claims: dict) -> list[str]:
    return claims.get("realm_access", {}).get("roles", [])


@app.get("/health")
def health():
    return {"status": "ok"}


# profile, created on first login
@app.get("/me", response_model=schemas.MeOut)
def me(claims: dict = Depends(verify_token), db: Session = Depends(get_db)):
    sub = claims["sub"]
    patient = db.scalar(select(models.Patient).where(models.Patient.subject_id == sub))
    name = claims.get("name") or claims.get("preferred_username") or "Patient"
    if patient is None:
        patient = models.Patient(subject_id=sub, full_name=name)
        db.add(patient)
        db.commit()
    return schemas.MeOut(
        subject_id=sub,
        username=claims.get("preferred_username", ""),
        full_name=name,
        email=claims.get("email"),
        roles=_roles(claims),
    )


# notices are public
@app.get("/notices", response_model=list[schemas.NoticeOut])
def list_notices(db: Session = Depends(get_db)):
    return db.scalars(
        select(models.HealthNotice).order_by(models.HealthNotice.published_at.desc())
    ).all()


# appointments
@app.get("/appointments", response_model=list[schemas.AppointmentOut])
def my_appointments(claims: dict = Depends(verify_token), db: Session = Depends(get_db)):
    return db.scalars(
        select(models.Appointment)
        .where(models.Appointment.subject_id == claims["sub"])
        .order_by(models.Appointment.scheduled_at)
    ).all()


@app.post("/appointments", response_model=schemas.AppointmentOut, status_code=201)
def book_appointment(
    payload: schemas.AppointmentCreate,
    claims: dict = Depends(verify_token),
    db: Session = Depends(get_db),
):
    if payload.scheduled_at < datetime.now(timezone.utc):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Cannot book in the past")
    appt = models.Appointment(
        subject_id=claims["sub"],
        clinic=payload.clinic,
        scheduled_at=payload.scheduled_at,
    )
    db.add(appt)
    db.commit()
    db.refresh(appt)
    return appt


@app.post("/appointments/{appointment_id}/cancel", response_model=schemas.AppointmentOut)
def cancel_appointment(
    appointment_id: int,
    claims: dict = Depends(verify_token),
    db: Session = Depends(get_db),
):
    appt = db.get(models.Appointment, appointment_id)
    # 404 so other people's records look missing
    if appt is None or appt.subject_id != claims["sub"]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
    appt.status = "cancelled"   # soft cancel, kept for audit
    db.commit()
    db.refresh(appt)
    return appt


# assistance requests
@app.get("/assistance", response_model=list[schemas.AssistanceOut])
def my_assistance(claims: dict = Depends(verify_token), db: Session = Depends(get_db)):
    return db.scalars(
        select(models.AssistanceRequest)
        .where(models.AssistanceRequest.subject_id == claims["sub"])
        .order_by(models.AssistanceRequest.created_at.desc())
    ).all()


@app.post("/assistance", response_model=schemas.AssistanceOut, status_code=201)
def submit_assistance(
    payload: schemas.AssistanceCreate,
    claims: dict = Depends(verify_token),
    db: Session = Depends(get_db),
):
    req = models.AssistanceRequest(
        subject_id=claims["sub"],
        category=payload.category,
        details=payload.details,
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


# staff view
@app.get("/staff/appointments", response_model=list[schemas.StaffAppointmentOut])
def staff_appointments(
    claims: dict = Depends(require_role("clinical-staff", "admin")),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(models.Appointment, models.Patient.full_name)
        .join(
            models.Patient,
            models.Patient.subject_id == models.Appointment.subject_id,
            isouter=True,
        )
        .order_by(models.Appointment.scheduled_at)
    ).all()
    return [
        schemas.StaffAppointmentOut(
            id=a.id,
            clinic=a.clinic,
            scheduled_at=a.scheduled_at,
            status=a.status,
            patient_name=name or "Unknown patient",
        )
        for a, name in rows
    ]


# staff triage queue
@app.get("/staff/assistance", response_model=list[schemas.AssistanceOut])
def all_assistance(
    claims: dict = Depends(require_role("clinical-staff", "admin")),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(models.AssistanceRequest).order_by(models.AssistanceRequest.created_at.desc())
    ).all()


@app.post("/staff/assistance/{request_id}/resolve", response_model=schemas.AssistanceOut)
def resolve_assistance(
    request_id: int,
    claims: dict = Depends(require_role("clinical-staff", "admin")),
    db: Session = Depends(get_db),
):
    req = db.get(models.AssistanceRequest, request_id)
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Request not found")
    req.status = "resolved"
    db.commit()
    db.refresh(req)
    return req
