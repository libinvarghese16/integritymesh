
import json
from datetime import date, datetime, timezone
from typing import Literal, Optional

from pydantic import field_validator
from sqlmodel import Field, Relationship, SQLModel

Kind = Literal["piping", "vessel", "tank"]
Sector = Literal["refinery", "chemical", "power", "other"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- Equipment ----------
class EquipmentBase(SQLModel):
    tag: str = Field(index=True, unique=True, min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    kind: str = Field(default="piping", description="piping, vessel or tank")
    sector: str = Field(default="refinery", description="refinery, chemical, power or other")
    unit: Optional[str] = None
    piping_class: Optional[str] = Field(default=None, description="1 to 4 for piping")
    material: Optional[str] = None
    nominal_size: Optional[str] = None
    nominal_thickness: Optional[float] = Field(default=None, gt=0)
    design_pressure: Optional[float] = Field(default=None, gt=0, description="MPa")
    design_temperature: Optional[float] = Field(default=None, description="°C")
    corrosion_allowance: Optional[float] = Field(default=None, ge=0)
    outside_diameter: Optional[float] = Field(default=None, gt=0, description="mm, piping")
    inside_radius: Optional[float] = Field(default=None, gt=0, description="mm, vessel shell")
    allowable_stress: Optional[float] = Field(default=None, gt=0, description="MPa at design temperature")
    joint_efficiency: Optional[float] = Field(default=1.0, gt=0, le=1)
    structural_min: Optional[float] = Field(default=None, gt=0)
    t_required: Optional[float] = Field(default=None, gt=0, description="override for every CML")
    damage_mechanisms: Optional[str] = None

    @field_validator("kind")
    @classmethod
    def _kind(cls, v: str) -> str:
        if v not in ("piping", "vessel", "tank"):
            raise ValueError("kind must be piping, vessel or tank")
        return v

    @field_validator("sector")
    @classmethod
    def _sector(cls, v: str) -> str:
        if v not in ("refinery", "chemical", "power", "other"):
            raise ValueError("sector must be refinery, chemical, power or other")
        return v

    @field_validator("piping_class")
    @classmethod
    def _cls(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in ("1", "2", "3", "4"):
            raise ValueError("piping_class must be 1, 2, 3 or 4")
        return v


class Equipment(EquipmentBase, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=_now)
    cmls: list["Cml"] = Relationship(back_populates="equipment", sa_relationship_kwargs={"cascade": "all, delete-orphan"})


class EquipmentCreate(EquipmentBase):
    pass


class EquipmentUpdate(SQLModel):
    name: Optional[str] = None
    unit: Optional[str] = None
    sector: Optional[str] = None
    piping_class: Optional[str] = None
    material: Optional[str] = None
    nominal_size: Optional[str] = None
    nominal_thickness: Optional[float] = None
    design_pressure: Optional[float] = None
    design_temperature: Optional[float] = None
    corrosion_allowance: Optional[float] = None
    outside_diameter: Optional[float] = None
    inside_radius: Optional[float] = None
    allowable_stress: Optional[float] = None
    joint_efficiency: Optional[float] = None
    structural_min: Optional[float] = None
    t_required: Optional[float] = None
    damage_mechanisms: Optional[str] = None


class EquipmentRead(EquipmentBase):
    id: int


# ---------- CML ----------
class CmlBase(SQLModel):
    code: str = Field(min_length=1, max_length=32)
    location: str = Field(default="", max_length=200)
    t_required: Optional[float] = Field(default=None, gt=0, description="override for this CML")
    nominal_thickness: Optional[float] = Field(default=None, gt=0)
    injection_point: bool = False
    assumed_rate: Optional[float] = Field(default=None, ge=0, description="mm/y when fewer than two surveys")


class Cml(CmlBase, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    equipment_id: int = Field(foreign_key="equipment.id", index=True)
    equipment: Optional[Equipment] = Relationship(back_populates="cmls")
    readings: list["ThicknessReading"] = Relationship(back_populates="cml", sa_relationship_kwargs={"cascade": "all, delete-orphan"})


class CmlCreate(CmlBase):
    pass


class CmlUpdate(SQLModel):
    code: Optional[str] = None
    location: Optional[str] = None
    t_required: Optional[float] = None
    nominal_thickness: Optional[float] = None
    injection_point: Optional[bool] = None
    assumed_rate: Optional[float] = None


# ---------- Readings ----------
class ReadingBase(SQLModel):
    taken_on: date
    method: str = "UT"
    instrument: Optional[str] = None
    probe: Optional[str] = None
    surface_temperature: Optional[float] = None
    inspector: Optional[str] = None
    notes: Optional[str] = None


class ThicknessReading(ReadingBase, table=True):
    __tablename__ = "reading"
    id: Optional[int] = Field(default=None, primary_key=True)
    cml_id: int = Field(foreign_key="cml.id", index=True)
    values_json: str = Field(description="JSON list of thickness values in mm")
    created_at: datetime = Field(default_factory=_now)
    cml: Optional[Cml] = Relationship(back_populates="readings")

    @property
    def values(self) -> list[float]:
        return json.loads(self.values_json)


class ReadingCreate(ReadingBase):
    values: list[float] = Field(min_length=1, max_length=64)

    @field_validator("values")
    @classmethod
    def _positive(cls, v: list[float]) -> list[float]:
        if any(x <= 0 or x > 500 for x in v):
            raise ValueError("thickness values must be between 0 and 500 mm")
        return v


class ReadingRead(ReadingBase):
    id: int
    cml_id: int
    values: list[float]
    minimum: float
