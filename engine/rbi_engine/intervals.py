"""Inspection interval rules for piping, pressure vessels and storage tanks.

The maximum intervals live in ``data/interval_rules.json`` so each owner-user
can load the values from their own licensed code edition and procedures.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from importlib import resources
from typing import Any, Optional

from .thickness import add_years


@lru_cache(maxsize=1)
def default_rules() -> dict[str, Any]:
    with resources.files(__package__).joinpath("data/interval_rules.json").open(encoding="utf-8") as fh:
        return json.load(fh)


@dataclass
class IntervalResult:
    interval_years: Optional[float]
    next_due: Optional[date]
    governed_by: str
    explanation: str


def _finish(last: date, years: Optional[float], governed_by: str, explanation: str) -> IntervalResult:
    nxt = add_years(last, years) if years is not None else None
    return IntervalResult(years, nxt, governed_by, explanation)


def piping_thickness_interval(remaining_life: Optional[float], piping_class: str, last_inspection: date, *,
                              injection_point: bool = False,
                              rules: Optional[dict[str, Any]] = None) -> IntervalResult:
    r = (rules or default_rules())["piping"]
    cls = r["classes"].get(str(piping_class))
    if cls is None:
        raise ValueError(f"unknown piping class {piping_class!r}")
    class_max = r["injection_point_thickness"] if injection_point else cls["thickness"]
    label = "injection point limit" if injection_point else f"Class {piping_class} limit"

    if remaining_life == 0:
        return _finish(last_inspection, 0.0, "at or below t-required",
                       "Thickness is at or below t-required: repair, replace or fitness-for-service review now.")
    half = None if remaining_life is None or remaining_life == float("inf") else remaining_life * r["half_life_factor"]

    if half is None and class_max is None:
        return _finish(last_inspection, None, "owner-defined",
                       "No measurable loss and no class maximum: set the interval by owner-user procedure.")
    if half is None:
        return _finish(last_inspection, class_max, label,
                       f"No remaining life limit, so the {label} of {class_max} yr applies.")
    if class_max is None or half <= class_max:
        return _finish(last_inspection, half, "half remaining life",
                       f"Half of the {remaining_life:.1f} yr remaining life is {half:.1f} yr"
                       + (f", inside the {label} of {class_max} yr." if class_max is not None else "."))
    return _finish(last_inspection, class_max, label,
                   f"Half remaining life is {half:.1f} yr, so the {label} of {class_max} yr governs.")


def vessel_internal_interval(remaining_life: Optional[float], last_inspection: date, *,
                             rules: Optional[dict[str, Any]] = None) -> IntervalResult:
    r = (rules or default_rules())["vessel"]
    mx = r["internal_max"]
    if remaining_life == 0:
        return _finish(last_inspection, 0.0, "at or below t-required",
                       "Thickness is at or below t-required: repair, re-rate or fitness-for-service review now.")
    if remaining_life is None or remaining_life == float("inf"):
        return _finish(last_inspection, mx, "maximum interval", f"No remaining life limit, so the {mx} yr maximum applies.")
    if remaining_life <= r["short_life_threshold"]:
        yrs = min(remaining_life, r["short_life_cap"])
        return _finish(last_inspection, yrs, "short remaining life",
                       f"Remaining life is {remaining_life:.1f} yr, so the interval is the full life up to {r['short_life_cap']} yr.")
    half = remaining_life * r["half_life_factor"]
    if half <= mx:
        return _finish(last_inspection, half, "half remaining life", f"Half of {remaining_life:.1f} yr is {half:.1f} yr.")
    return _finish(last_inspection, mx, "maximum interval", f"Half remaining life is {half:.1f} yr, so the {mx} yr maximum governs.")


def tank_shell_interval(t_actual: float, t_required: float, rate: Optional[float], last_inspection: date, *,
                        rules: Optional[dict[str, Any]] = None) -> IntervalResult:
    r = (rules or default_rules())["tank"]
    if t_actual <= t_required:
        return _finish(last_inspection, 0.0, "at or below t-required", "Shell course is at or below minimum: evaluate now.")
    if rate is None:
        u = r["shell_ut_unknown_rate"]
        return _finish(last_inspection, u, "unknown rate", f"Corrosion rate unknown, so the {u} yr interval applies.")
    mx = r["shell_ut_max"]
    if rate <= 0:
        return _finish(last_inspection, mx, "maximum interval", f"No measurable loss, so the {mx} yr maximum applies.")
    rca = t_actual - t_required
    yrs = rca * r["half_life_factor"] / rate
    if yrs <= mx:
        return _finish(last_inspection, yrs, "RCA over twice the rate",
                       f"Remaining corrosion allowance {rca:.2f} mm over twice {rate:.3f} mm/y is {yrs:.1f} yr.")
    return _finish(last_inspection, mx, "maximum interval", f"RCA based interval is {yrs:.1f} yr, so the {mx} yr maximum governs.")
