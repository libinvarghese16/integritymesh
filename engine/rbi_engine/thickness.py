"""Thickness monitoring: corrosion rates, remaining life and retirement dates.

All thicknesses are in millimetres, rates in mm/year and times in years.
Functions are pure: they take plain values and return plain values or
dataclasses, so they can be unit-tested and reused by any front end.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Iterable, Optional, Sequence

DAYS_PER_YEAR = 365.25


@dataclass(frozen=True)
class Reading:
    """One thickness survey at a CML.

    ``values`` holds every point measured in the survey (for example the
    four quadrants of an elbow). The governing value is the minimum.
    """

    taken_on: date
    values: tuple[float, ...]

    def __post_init__(self) -> None:
        if not self.values:
            raise ValueError("a reading needs at least one thickness value")
        if any(v <= 0 for v in self.values):
            raise ValueError("thickness values must be positive")

    @property
    def minimum(self) -> float:
        return min(self.values)


def years_between(start: date, end: date) -> float:
    """Elapsed time in years between two dates."""
    return (end - start).days / DAYS_PER_YEAR


def add_years(start: date, years: float) -> date:
    return start + timedelta(days=round(years * DAYS_PER_YEAR))


def _rate(t_older: float, t_newer: float, years: float) -> Optional[float]:
    if years <= 0:
        return None
    return (t_older - t_newer) / years


def sort_readings(readings: Iterable[Reading]) -> list[Reading]:
    out = sorted(readings, key=lambda r: r.taken_on)
    for a, b in zip(out, out[1:]):
        if a.taken_on == b.taken_on:
            raise ValueError(f"two readings on the same date {a.taken_on}")
    return out


def long_term_rate(readings: Sequence[Reading], t_initial: Optional[float] = None,
                   initial_date: Optional[date] = None) -> Optional[float]:
    """Long-term rate: (t_initial - t_actual) / years between them.

    ``t_initial`` defaults to the first reading. Pass the nominal or
    as-built thickness with its date to measure from installation.
    """
    rs = sort_readings(readings)
    if not rs:
        return None
    last = rs[-1]
    if t_initial is not None and initial_date is not None:
        return _rate(t_initial, last.minimum, years_between(initial_date, last.taken_on))
    if len(rs) < 2:
        return None
    return _rate(rs[0].minimum, last.minimum, years_between(rs[0].taken_on, last.taken_on))


def short_term_rate(readings: Sequence[Reading]) -> Optional[float]:
    """Short-term rate: (t_previous - t_actual) / years between the last two surveys."""
    rs = sort_readings(readings)
    if len(rs) < 2:
        return None
    prev, last = rs[-2], rs[-1]
    return _rate(prev.minimum, last.minimum, years_between(prev.taken_on, last.taken_on))


def regression_rate(readings: Sequence[Reading]) -> Optional[float]:
    """Least-squares slope of minimum thickness against time, as a positive loss rate."""
    rs = sort_readings(readings)
    if len(rs) < 3:
        return None
    t0 = rs[0].taken_on
    xs = [years_between(t0, r.taken_on) for r in rs]
    ys = [r.minimum for r in rs]
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return None
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    return -slope


@dataclass
class RateResult:
    long_term: Optional[float]
    short_term: Optional[float]
    regression: Optional[float]
    governing: Optional[float]
    basis: str
    warnings: list[str] = field(default_factory=list)


def governing_rate(readings: Sequence[Reading], *, t_initial: Optional[float] = None,
                   initial_date: Optional[date] = None, minimum_rate: float = 0.0,
                   assumed_rate: Optional[float] = None) -> RateResult:
    """Pick the governing corrosion rate.

    The governing rate is the higher of the long-term and short-term rates,
    which is the usual conservative choice. With fewer than two surveys the
    ``assumed_rate`` (for example from similar service) is used. A floor of
    ``minimum_rate`` stops a near-zero rate from giving an unrealistic life.
    """
    warnings: list[str] = []
    lt = long_term_rate(readings, t_initial, initial_date)
    st = short_term_rate(readings)
    reg = regression_rate(readings)

    candidates = {k: v for k, v in (("long-term", lt), ("short-term", st)) if v is not None}
    if candidates:
        basis, rate = max(candidates.items(), key=lambda kv: kv[1])
    elif assumed_rate is not None:
        basis, rate = "assumed", assumed_rate
        warnings.append("Fewer than two surveys: using the assumed corrosion rate.")
    else:
        return RateResult(lt, st, reg, None, "none",
                          ["Fewer than two surveys and no assumed rate: remaining life cannot be calculated."])

    for name, v in candidates.items():
        if v < 0:
            warnings.append(f"Negative {name} rate (thickness increased). Check probe position, calibration or scale.")
    if lt is not None and st is not None and lt > 0 and st > 1.25 * lt:
        warnings.append("Short-term rate is more than 25% above long-term: corrosion may be accelerating.")

    if rate < minimum_rate:
        warnings.append(f"Rate raised to the minimum of {minimum_rate:.3f} mm/y.")
        rate = minimum_rate
        basis = f"{basis} (raised to minimum)"
    return RateResult(lt, st, reg, rate, basis, warnings)


def remaining_life(t_actual: float, t_required: float, rate: Optional[float]) -> Optional[float]:
    """Remaining life in years: (t_actual - t_required) / rate.

    Returns 0 when already at or below t_required, ``None`` when the rate is
    unknown and ``float('inf')`` when there is no measurable loss.
    """
    if t_actual <= t_required:
        return 0.0
    if rate is None:
        return None
    if rate <= 0:
        return float("inf")
    return (t_actual - t_required) / rate


def retirement_date(last: date, life: Optional[float]) -> Optional[date]:
    if life is None or life == float("inf"):
        return None
    return add_years(last, life)
