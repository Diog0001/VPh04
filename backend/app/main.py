import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db import engine, get_db
from app.models import Base, Lead
from app.schemas import LeadIn, server_analysis

STATUSES = frozenset({"new", "in_progress", "contacted", "archived"})

logger = logging.getLogger("crm")


def wait_for_database() -> None:
    last_error: Exception | None = None
    for attempt in range(30):
        try:
            Base.metadata.create_all(engine)
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return
        except Exception as error:
            last_error = error
            logger.warning("База ещё не готова, попытка %s", attempt + 1)
            time.sleep(1)
    raise RuntimeError("Не удалось подключиться к PostgreSQL") from last_error


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logging.basicConfig(level=logging.INFO)
    wait_for_database()
    yield


app = FastAPI(title="CRM", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


def client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        hop = forwarded.split(",")[0].strip()
        return hop[:64] or None
    if request.client and request.client.host:
        return request.client.host[:64]
    return None


def field_errors(exc: RequestValidationError) -> dict[str, str]:
    fields: dict[str, str] = {}
    for error in exc.errors():
        location = [part for part in error.get("loc", ()) if part != "body"]
        key = str(location[-1]) if location else "form"
        message = error.get("msg", "Проверьте значение")
        if message.startswith("Value error, "):
            message = message.removeprefix("Value error, ")
        fields.setdefault(key, message)
    return fields


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": "Проверьте поля", "fields": field_errors(exc)},
    )


@app.get("/api/health")
def health() -> dict[str, str]:
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.post("/api/leads", status_code=201)
def create_lead(payload: LeadIn, request: Request, db: Session = Depends(get_db)) -> JSONResponse:
    try:
        payload.require_contact()
    except ValueError as error:
        message = str(error)
        return JSONResponse(
            status_code=422,
            content={"detail": "Проверьте поля", "fields": {"phone": message, "email": message}},
        )

    lead = Lead(
        name=payload.name,
        phone=payload.phone,
        email=payload.email,
        company=payload.company,
        business_info=payload.business_info,
        budget=payload.budget,
        contact_method=payload.contact_method,
        comment=payload.comment,
        client_ip=client_ip(request),
        metrics=payload.metrics.model_dump(),
        analysis={"client": payload.analysis.model_dump(), "server": server_analysis(payload)},
    )
    try:
        db.add(lead)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Не удалось записать заявку")
        return JSONResponse(status_code=500, content={"detail": "Не удалось сохранить заявку"})

    logger.info("Заявка сохранена id=%s", lead.id)
    return JSONResponse(status_code=201, content={"id": str(lead.id), "status": lead.status})


class StatusIn(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def known_status(cls, value: str) -> str:
        if value not in STATUSES:
            raise ValueError("Выберите статус из списка")
        return value


def lead_dict(lead: Lead) -> dict:
    created = lead.created_at.isoformat() if lead.created_at else None
    return {
        "id": str(lead.id),
        "created_at": created,
        "name": lead.name,
        "phone": lead.phone,
        "email": lead.email,
        "company": lead.company,
        "business_info": lead.business_info,
        "budget": lead.budget,
        "contact_method": lead.contact_method,
        "comment": lead.comment,
        "status": lead.status,
        "source": lead.source,
        "client_ip": lead.client_ip,
        "metrics": lead.metrics,
        "analysis": lead.analysis,
    }


@app.get("/api/leads")
def list_leads(db: Session = Depends(get_db)) -> list[dict]:
    rows = db.query(Lead).order_by(Lead.created_at.desc()).limit(200).all()
    return [lead_dict(row) for row in rows]


@app.get("/api/leads/{lead_id}")
def get_lead(lead_id: uuid.UUID, db: Session = Depends(get_db)) -> dict:
    lead = db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    return lead_dict(lead)


@app.patch("/api/leads/{lead_id}")
def update_lead_status(lead_id: uuid.UUID, payload: StatusIn, db: Session = Depends(get_db)) -> dict:
    lead = db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    lead.status = payload.status
    try:
        db.commit()
        db.refresh(lead)
    except Exception:
        db.rollback()
        logger.exception("Не удалось обновить заявку id=%s", lead_id)
        raise HTTPException(status_code=500, detail="Не удалось обновить заявку") from None
    return lead_dict(lead)
