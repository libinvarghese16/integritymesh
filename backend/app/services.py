"""Glue between the database models and the pure calculation engine."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Optional

from rbi_engine import CmlInput, Reading, assess_cml, required_piping_thickness, required_shell_thickness

from .models import Cml, Equipment, ThicknessReading


def resolve_t_required(eq: Equipment, cml: Optional[Cml] = None) -> tuple[Optional[float], str]:
    """t-required for a CML: CML override, then equipment override, then the design equation."""
    if cml is not None and cml.t_required:
        return cml.t_required, "CML override"
    if eq.t_required:
        return eq.t_required, "equipment override"
    try:
        if eq.kind == "piping" and eq.design_pressure and eq.outside_diameter and eq.allowable_stress:
            r = required_piping_thickness(eq.design_pressure, eq.outside_diameter, eq.allowable_stress,
                                          eq.joint_efficiency or 1.0, structural_min=eq.structural_min)
            return round(r.required_t, 3), f"calculated, {r.governed_by}"
        if eq.kind in ("vessel", "tank") and eq.design_pressure and eq.inside_radius and eq.allowable_stress:
            r = required_shell_thickness(eq.design_pressure, eq.inside_radius, eq.allowable_stress,
                                         eq.joint_efficiency or 1.0, structural_min=eq.structural_min)
            return round(r.required_t, 3), f"calculated, {r.governed_by}"
    except ValueError:
        pass
    if eq.structural_min:
        return eq.structural_min, "structural minimum"
    return None, "missing design data"


def to_engine_readings(rows: list[ThicknessReading], extra: Optional[Reading] = None) -> list[Reading]:
    rs = [Reading(r.taken_on, tuple(r.values)) for r in rows]
    if extra is not None:
        rs = [r for r in rs if r.taken_on != extra.taken_on] + [extra]
    return rs


def _round(v: Any, n: int = 4) -> Any:
    return round(v, n) if isinstance(v, float) and v != float("inf") else v


def assess(eq: Equipment, cml: Cml, extra: Optional[Reading] = None) -> dict[str, Any]:
    t_req, t_basis = resolve_t_required(eq, cml)
    readings = to_engine_readings(cml.readings, extra)
    if t_req is None:
        return {"status": "no-data", "t_required": None, "t_required_basis": t_basis,
                "warnings": ["Enter t-required or the design data needed to calculate it."]}
    nominal = cml.nominal_thickness or eq.nominal_thickness
    a = assess_cml(CmlInput(kind=eq.kind, t_required=t_req, readings=readings, piping_class=eq.piping_class,
                            injection_point=cml.injection_point, assumed_rate=cml.assumed_rate)).to_dict()
    out = {k: _round(v) for k, v in a.items() if k != "interval"}
    iv = a.get("interval")
    out["interval"] = None if iv is None else {**iv, "interval_years": _round(iv["interval_years"], 2)}
    out["next_due"] = iv["next_due"] if iv else None
    out["t_required_basis"] = t_basis
    out["nominal_thickness"] = nominal
    out["percent_of_nominal"] = round(100 * a["t_actual"] / nominal, 1) if nominal and a["t_actual"] else None
    return out


def cml_row(eq: Equipment, cml: Cml) -> dict[str, Any]:
    return {"id": cml.id, "code": cml.code, "location": cml.location, "equipment_id": eq.id,
            "equipment_tag": eq.tag, "equipment_name": eq.name, "assessment": assess(eq, cml)}


STATUS_ORDER = {"alert": 0, "monitor": 1, "ok": 2, "no-data": 3}


def equipment_summary(eq: Equipment) -> dict[str, Any]:
    rows = [cml_row(eq, c) for c in sorted(eq.cmls, key=lambda c: c.code)]
    lives = [(r["assessment"].get("remaining_life"), r) for r in rows if r["assessment"].get("remaining_life") is not None]
    governing = min(lives, key=lambda x: x[0])[1] if lives else None
    dues = [r["assessment"]["next_due"] for r in rows if r["assessment"].get("next_due")]
    rates = [(r["assessment"].get("governing_rate") or 0, r) for r in rows]
    worst = max(rates, key=lambda x: x[0])[1] if rates else None
    lasts = [r["assessment"]["last_reading"] for r in rows if r["assessment"].get("last_reading")]
    counts = {s: sum(1 for r in rows if r["assessment"]["status"] == s) for s in STATUS_ORDER}
    status = min((r["assessment"]["status"] for r in rows), key=lambda s: STATUS_ORDER[s], default="no-data")
    return {
        "governing_cml": governing and {"code": governing["code"], "remaining_life": governing["assessment"]["remaining_life"]},
        "next_due": min(dues) if dues else None,
        "worst_rate": worst and worst["assessment"].get("governing_rate") and
        {"code": worst["code"], "rate": worst["assessment"]["governing_rate"]},
        "last_survey": max(lasts) if lasts else None,
        "counts": counts, "status": status, "cmls": rows,
    }


LIFE_BANDS = [("< 2 yr", 0, 2), ("2 to 5", 2, 5), ("5 to 10", 5, 10), ("10 to 20", 10, 20), ("> 20 yr", 20, float("inf"))]


def dashboard(equipment: list[Equipment], sector: Optional[str] = None, today: Optional[date] = None) -> dict[str, Any]:
    today = today or date.today()
    eqs = [e for e in equipment if not sector or sector == "all" or e.sector == sector]
    summaries = [(e, equipment_summary(e)) for e in eqs]
    all_rows = [r for _, s in summaries for r in s["cmls"]]

    horizon = today + timedelta(days=90)
    due = []
    for e, s in summaries:
        nd = s["next_due"]
        if nd and nd <= horizon:
            due.append({"equipment_id": e.id, "tag": e.tag, "name": e.name, "kind": e.kind, "next_due": nd,
                        "overdue": nd < today, "cml_count": len(s["cmls"])})
    due.sort(key=lambda d: d["next_due"])

    bands = []
    for label, lo, hi in LIFE_BANDS:
        n = 0
        for _, s in summaries:
            g = s["governing_cml"]
            life = g["remaining_life"] if g else None
            if life is not None and lo <= life < hi:
                n += 1
        bands.append({"band": label, "count": n})

    rated = [r for r in all_rows if r["assessment"].get("short_term_rate") is not None]
    rated.sort(key=lambda r: r["assessment"]["short_term_rate"], reverse=True)

    near = sum(1 for _, s in summaries if s["governing_cml"] and s["governing_cml"]["remaining_life"] < 2)
    return {
        "kpis": {"equipment": len(eqs), "cmls": len(all_rows), "overdue": sum(1 for d in due if d["overdue"]),
                 "near_t_required": near},
        "due": due[:10], "life_bands": bands, "top_rates": rated[:5],
    }
