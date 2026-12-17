from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Annotated, Any, Optional

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from rbi_engine import Reading, required_piping_thickness, required_shell_thickness

from . import services
from .db import get_session, init_db
from .models import (Cml, CmlCreate, CmlUpdate, Equipment, EquipmentCreate, EquipmentRead, EquipmentUpdate,
                     ReadingCreate, ReadingRead, ThicknessReading)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="RBI Integrity API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(","),
                   allow_methods=["*"], allow_headers=["*"])

SessionDep = Annotated[Session, Depends(get_session)]


def _get(session: Session, model, id_: int):
    obj = session.get(model, id_)
    if obj is None:
        raise HTTPException(404, f"{model.__name__} {id_} not found")
    return obj


def _commit(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(409, "That record conflicts with an existing one (duplicate tag or code?)") from exc


def _reading_out(r: ThicknessReading) -> ReadingRead:
    vals = r.values
    return ReadingRead(**r.model_dump(exclude={"values_json", "created_at"}), values=vals, minimum=min(vals))


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# ---------- equipment ----------
@app.get("/api/equipment")
def list_equipment(session: SessionDep, sector: Optional[str] = None, q: Optional[str] = None) -> list[dict[str, Any]]:
    stmt = select(Equipment).order_by(Equipment.tag)
    if sector and sector != "all":
        stmt = stmt.where(Equipment.sector == sector)
    out = []
    for e in session.exec(stmt):
        if q and q.lower() not in f"{e.tag} {e.name}".lower():
            continue
        s = services.equipment_summary(e)
        out.append({**EquipmentRead.model_validate(e).model_dump(), "status": s["status"], "next_due": s["next_due"],
                    "cml_count": len(s["cmls"]), "governing_cml": s["governing_cml"]})
    return out


@app.post("/api/equipment", status_code=201)
def create_equipment(body: EquipmentCreate, session: SessionDep) -> EquipmentRead:
    eq = Equipment.model_validate(body)
    session.add(eq)
    _commit(session)
    session.refresh(eq)
    return EquipmentRead.model_validate(eq)


@app.get("/api/equipment/{eq_id}")
def get_equipment(eq_id: int, session: SessionDep) -> dict[str, Any]:
    eq = _get(session, Equipment, eq_id)
    t_req, basis = services.resolve_t_required(eq)
    return {"equipment": EquipmentRead.model_validate(eq), "t_required": t_req, "t_required_basis": basis,
            **services.equipment_summary(eq)}


@app.patch("/api/equipment/{eq_id}")
def update_equipment(eq_id: int, body: EquipmentUpdate, session: SessionDep) -> EquipmentRead:
    eq = _get(session, Equipment, eq_id)
    data = body.model_dump(exclude_unset=True)
    try:
        merged = EquipmentCreate.model_validate({**EquipmentRead.model_validate(eq).model_dump(), **data})
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_url=False, include_context=False)) from exc
    for k in data:
        setattr(eq, k, getattr(merged, k))
    _commit(session)
    session.refresh(eq)
    return EquipmentRead.model_validate(eq)


@app.delete("/api/equipment/{eq_id}", status_code=204)
def delete_equipment(eq_id: int, session: SessionDep) -> None:
    session.delete(_get(session, Equipment, eq_id))
    _commit(session)


# ---------- CMLs ----------
@app.post("/api/equipment/{eq_id}/cmls", status_code=201)
def create_cml(eq_id: int, body: CmlCreate, session: SessionDep) -> dict[str, Any]:
    eq = _get(session, Equipment, eq_id)
    if any(c.code == body.code for c in eq.cmls):
        raise HTTPException(409, f"{body.code} already exists on {eq.tag}")
    cml = Cml.model_validate(body, update={"equipment_id": eq_id})
    session.add(cml)
    _commit(session)
    session.refresh(cml)
    return services.cml_row(eq, cml)


@app.get("/api/cmls")
def list_cmls(session: SessionDep, status: Optional[str] = None) -> list[dict[str, Any]]:
    rows = [services.cml_row(c.equipment, c) for c in session.exec(select(Cml))]
    if status:
        rows = [r for r in rows if r["assessment"]["status"] == status]
    life = lambda r: r["assessment"].get("remaining_life")
    rows.sort(key=lambda r: (services.STATUS_ORDER[r["assessment"]["status"]], life(r) if life(r) is not None else 1e9))
    return rows


@app.get("/api/cmls/{cml_id}")
def get_cml(cml_id: int, session: SessionDep) -> dict[str, Any]:
    cml = _get(session, Cml, cml_id)
    eq = cml.equipment
    readings = sorted(cml.readings, key=lambda r: r.taken_on, reverse=True)
    return {**services.cml_row(eq, cml), "t_required_override": cml.t_required, "injection_point": cml.injection_point,
            "assumed_rate": cml.assumed_rate, "equipment": EquipmentRead.model_validate(eq),
            "readings": [_reading_out(r) for r in readings]}


@app.patch("/api/cmls/{cml_id}")
def update_cml(cml_id: int, body: CmlUpdate, session: SessionDep) -> dict[str, Any]:
    cml = _get(session, Cml, cml_id)
    data = body.model_dump(exclude_unset=True)
    try:
        merged = CmlCreate.model_validate({**CmlCreate.model_validate(cml, from_attributes=True).model_dump(), **data})
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_url=False, include_context=False)) from exc
    for k in data:
        setattr(cml, k, getattr(merged, k))
    _commit(session)
    session.refresh(cml)
    return services.cml_row(cml.equipment, cml)


@app.delete("/api/cmls/{cml_id}", status_code=204)
def delete_cml(cml_id: int, session: SessionDep) -> None:
    session.delete(_get(session, Cml, cml_id))
    _commit(session)


# ---------- readings ----------
@app.post("/api/cmls/{cml_id}/readings", status_code=201)
def add_reading(cml_id: int, body: ReadingCreate, session: SessionDep) -> dict[str, Any]:
    cml = _get(session, Cml, cml_id)
    if body.taken_on > date.today():
        raise HTTPException(422, "Reading date cannot be in the future")
    if any(r.taken_on == body.taken_on for r in cml.readings):
        raise HTTPException(409, f"{cml.code} already has a reading on {body.taken_on}")
    row = ThicknessReading(cml_id=cml_id, values_json=json.dumps(body.values),
                           **body.model_dump(exclude={"values"}))
    session.add(row)
    _commit(session)
    session.refresh(cml)
    return {"reading": _reading_out(row), "assessment": services.assess(cml.equipment, cml)}


@app.delete("/api/readings/{reading_id}", status_code=204)
def delete_reading(reading_id: int, session: SessionDep) -> None:
    session.delete(_get(session, ThicknessReading, reading_id))
    _commit(session)


class PreviewBody(BaseModel):
    taken_on: date
    values: list[float] = Field(min_length=1)


@app.post("/api/cmls/{cml_id}/preview")
def preview_reading(cml_id: int, body: PreviewBody, session: SessionDep) -> dict[str, Any]:
    """Assess the CML as if this reading were saved, without saving it (field live check)."""
    cml = _get(session, Cml, cml_id)
    try:
        extra = Reading(body.taken_on, tuple(body.values))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return services.assess(cml.equipment, cml, extra)


# ---------- calculators ----------
class TminBody(BaseModel):
    kind: str = "piping"
    pressure: float = Field(gt=0, description="MPa")
    outside_diameter: Optional[float] = Field(default=None, gt=0)
    inside_radius: Optional[float] = Field(default=None, gt=0)
    allowable_stress: float = Field(gt=0)
    joint_efficiency: float = Field(default=1.0, gt=0, le=1)
    weld_strength_factor: float = Field(default=1.0, gt=0, le=1)
    y_coefficient: float = Field(default=0.4, ge=0, le=0.7)
    structural_min: Optional[float] = Field(default=None, gt=0)


@app.post("/api/calc/tmin")
def calc_tmin(body: TminBody) -> dict[str, Any]:
    try:
        if body.kind == "piping":
            if not body.outside_diameter:
                raise ValueError("outside_diameter is required for piping")
            r = required_piping_thickness(body.pressure, body.outside_diameter, body.allowable_stress,
                                          body.joint_efficiency, body.weld_strength_factor, body.y_coefficient,
                                          body.structural_min)
        else:
            if not body.inside_radius:
                raise ValueError("inside_radius is required for shells")
            r = required_shell_thickness(body.pressure, body.inside_radius, body.allowable_stress,
                                         body.joint_efficiency, body.structural_min)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return r.__dict__


# ---------- dashboard ----------
@app.get("/api/dashboard")
def get_dashboard(session: SessionDep, sector: Optional[str] = Query(default=None)) -> dict[str, Any]:
    return services.dashboard(list(session.exec(select(Equipment))), sector)


# ---------- web app ----------
_dist = Path(os.environ.get("FRONTEND_DIST", Path(__file__).resolve().parents[2] / "frontend" / "dist"))
if _dist.is_dir():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = _dist / path
        if path and f.is_file() and _dist in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(_dist / "index.html")
