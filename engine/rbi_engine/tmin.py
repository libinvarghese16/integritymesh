"""Required (minimum) thickness for pressure containment.

Units: pressure and stress in MPa, lengths in mm. Allowable stress, joint
efficiency and coefficients come from the user's licensed code tables; this
module only evaluates the published design equations.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass
class TminResult:
    pressure_t: float
    structural_t: Optional[float]
    required_t: float
    governed_by: str
    equation: str
    warnings: list[str]


def _check_positive(**kw: float) -> None:
    for k, v in kw.items():
        if v is None or v <= 0:
            raise ValueError(f"{k} must be positive")


def piping_pressure_thickness(P: float, D: float, S: float, E: float = 1.0, W: float = 1.0, Y: float = 0.4) -> float:
    """Straight pipe under internal pressure, t = P D / (2 (S E W + P Y)), with D the outside diameter."""
    _check_positive(P=P, D=D, S=S, E=E, W=W)
    return P * D / (2 * (S * E * W + P * Y))


def shell_circumferential_thickness(P: float, R: float, S: float, E: float = 1.0) -> float:
    """Cylindrical shell, circumferential stress: t = P R / (S E - 0.6 P), with R the inside radius."""
    _check_positive(P=P, R=R, S=S, E=E)
    denom = S * E - 0.6 * P
    if denom <= 0:
        raise ValueError("pressure is too high for this stress and efficiency")
    return P * R / denom


def shell_longitudinal_thickness(P: float, R: float, S: float, E: float = 1.0) -> float:
    """Cylindrical shell, longitudinal stress: t = P R / (2 S E + 0.4 P)."""
    _check_positive(P=P, R=R, S=S, E=E)
    return P * R / (2 * S * E + 0.4 * P)


def required_piping_thickness(P: float, D: float, S: float, E: float = 1.0, W: float = 1.0, Y: float = 0.4,
                              structural_min: Optional[float] = None) -> TminResult:
    t = piping_pressure_thickness(P, D, S, E, W, Y)
    warnings = []
    if t >= D / 6:
        warnings.append("t is at least D/6: the thin-wall equation does not apply, use a thick-wall method.")
    req, gov = t, "pressure"
    if structural_min is not None and structural_min > t:
        req, gov = structural_min, "structural minimum"
    return TminResult(t, structural_min, req, gov, "t = P·D / (2·(S·E·W + P·Y))", warnings)


def required_shell_thickness(P: float, R: float, S: float, E: float = 1.0,
                             structural_min: Optional[float] = None) -> TminResult:
    tc = shell_circumferential_thickness(P, R, S, E)
    tl = shell_longitudinal_thickness(P, R, S, E)
    t, eq = (tc, "t = P·R / (S·E − 0.6·P)") if tc >= tl else (tl, "t = P·R / (2·S·E + 0.4·P)")
    warnings = []
    if t > R / 2 or P > 0.385 * S * E:
        warnings.append("Outside the thin-shell limits: use the thick-shell equations.")
    req, gov = t, "pressure"
    if structural_min is not None and structural_min > t:
        req, gov = structural_min, "structural minimum"
    return TminResult(t, structural_min, req, gov, eq, warnings)
