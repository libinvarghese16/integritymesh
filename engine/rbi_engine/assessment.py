"""One-call assessment of a CML: rates, remaining life, interval and status."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import date
from typing import Any, Literal, Optional, Sequence

from .intervals import IntervalResult, piping_thickness_interval, tank_shell_interval, vessel_internal_interval
from .thickness import Reading, governing_rate, remaining_life, retirement_date, sort_readings

EquipmentKind = Literal["piping", "vessel", "tank"]
Status = Literal["ok", "monitor", "alert", "no-data"]


@dataclass
class Thresholds:
    alert_life_years: float = 2.0
    monitor_life_years: float = 10.0


@dataclass
class CmlInput:
    kind: EquipmentKind
    t_required: float
    readings: Sequence[Reading]
    piping_class: Optional[str] = None
    injection_point: bool = False
    t_initial: Optional[float] = None
    initial_date: Optional[date] = None
    assumed_rate: Optional[float] = None
    minimum_rate: float = 0.0


@dataclass
class CmlAssessment:
    t_actual: Optional[float]
    last_reading: Optional[date]
    t_required: float
    long_term_rate: Optional[float]
    short_term_rate: Optional[float]
    regression_rate: Optional[float]
    governing_rate: Optional[float]
    rate_basis: str
    remaining_life: Optional[float]
    retirement_date: Optional[date]
    interval: Optional[IntervalResult]
    status: Status
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        if d["remaining_life"] == float("inf"):
            d["remaining_life"] = None
            d["no_measurable_loss"] = True
        else:
            d["no_measurable_loss"] = False
        return d


def classify(life: Optional[float], t_actual: Optional[float], t_required: float, accelerating: bool,
             th: Thresholds) -> Status:
    if t_actual is None:
        return "no-data"
    if t_actual <= t_required or (life is not None and life < th.alert_life_years):
        return "alert"
    if (life is not None and life < th.monitor_life_years) or accelerating:
        return "monitor"
    return "ok"


def assess_cml(inp: CmlInput, thresholds: Optional[Thresholds] = None,
               rules: Optional[dict[str, Any]] = None) -> CmlAssessment:
    th = thresholds or Thresholds()
    rs = sort_readings(inp.readings)
    if not rs:
        return CmlAssessment(None, None, inp.t_required, None, None, None, None, "none", None, None, None,
                             "no-data", ["No readings recorded yet."])
    last = rs[-1]
    rate = governing_rate(rs, t_initial=inp.t_initial, initial_date=inp.initial_date,
                          minimum_rate=inp.minimum_rate, assumed_rate=inp.assumed_rate)
    life = remaining_life(last.minimum, inp.t_required, rate.governing)
    warnings = list(rate.warnings)

    interval: Optional[IntervalResult] = None
    if inp.kind == "piping":
        interval = piping_thickness_interval(life, inp.piping_class or "2", last.taken_on,
                                             injection_point=inp.injection_point, rules=rules)
    elif inp.kind == "vessel":
        interval = vessel_internal_interval(life, last.taken_on, rules=rules)
    elif inp.kind == "tank":
        interval = tank_shell_interval(last.minimum, inp.t_required, rate.governing, last.taken_on, rules=rules)

    if last.minimum <= inp.t_required:
        warnings.insert(0, "Latest thickness is at or below t-required.")
    accelerating = any("accelerating" in w for w in warnings)
    status = classify(life, last.minimum, inp.t_required, accelerating, th)
    return CmlAssessment(last.minimum, last.taken_on, inp.t_required, rate.long_term, rate.short_term,
                         rate.regression, rate.governing, rate.basis, life, retirement_date(last.taken_on, life),
                         interval, status, warnings)
