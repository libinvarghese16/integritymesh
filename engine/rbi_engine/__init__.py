"""RBI Integrity calculation engine (Phase 1: thickness monitoring)."""

from .assessment import CmlAssessment, CmlInput, Thresholds, assess_cml
from .intervals import IntervalResult, piping_thickness_interval, tank_shell_interval, vessel_internal_interval
from .thickness import (Reading, governing_rate, long_term_rate, regression_rate, remaining_life,
                        retirement_date, short_term_rate)
from .tmin import required_piping_thickness, required_shell_thickness

__all__ = [
    "CmlAssessment", "CmlInput", "Thresholds", "assess_cml",
    "IntervalResult", "piping_thickness_interval", "tank_shell_interval", "vessel_internal_interval",
    "Reading", "governing_rate", "long_term_rate", "regression_rate", "remaining_life", "retirement_date",
    "short_term_rate", "required_piping_thickness", "required_shell_thickness",
]
__version__ = "0.1.0"
