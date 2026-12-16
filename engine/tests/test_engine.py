from datetime import date

import pytest

from rbi_engine import (CmlInput, Reading, assess_cml, governing_rate, long_term_rate, piping_thickness_interval,
                        regression_rate, remaining_life, required_piping_thickness, required_shell_thickness,
                        short_term_rate, tank_shell_interval, vessel_internal_interval)

CML07 = [
    Reading(date(2014, 11, 20), (7.02, 6.95, 7.08, 7.04)),
    Reading(date(2018, 11, 14), (6.30, 6.21, 6.38, 6.33)),
    Reading(date(2022, 11, 8), (5.61, 5.52, 5.70, 5.66)),
    Reading(date(2026, 11, 12), (4.71, 4.62, 4.80, 4.75)),
]


def test_reading_minimum_and_validation():
    assert CML07[-1].minimum == 4.62
    with pytest.raises(ValueError):
        Reading(date(2020, 1, 1), ())
    with pytest.raises(ValueError):
        Reading(date(2020, 1, 1), (5.0, -1.0))


def test_rates_worked_example():
    # (6.95 - 4.62) / 11.98 yr and (5.52 - 4.62) / 4.01 yr
    assert long_term_rate(CML07) == pytest.approx(0.1945, abs=5e-4)
    assert short_term_rate(CML07) == pytest.approx(0.2244, abs=5e-4)
    g = governing_rate(CML07)
    assert g.basis == "short-term"
    assert g.governing == pytest.approx(0.2244, abs=5e-4)


def test_long_term_from_nominal():
    r = long_term_rate(CML07, t_initial=7.11, initial_date=date(2006, 11, 12))
    assert r == pytest.approx((7.11 - 4.62) / 20.0, abs=1e-3)


def test_regression_rate_on_straight_line():
    rs = [Reading(date(2010 + 2 * i, 1, 1), (10.0 - 0.2 * 2 * i,)) for i in range(4)]
    assert regression_rate(rs) == pytest.approx(0.2, abs=2e-3)


def test_unordered_and_duplicate_readings():
    assert short_term_rate(list(reversed(CML07))) == short_term_rate(CML07)
    with pytest.raises(ValueError):
        short_term_rate([CML07[0], CML07[0]])


def test_single_reading_needs_assumed_rate():
    g = governing_rate(CML07[:1])
    assert g.governing is None
    g = governing_rate(CML07[:1], assumed_rate=0.1)
    assert g.governing == 0.1 and g.basis == "assumed"


def test_negative_rate_warns_and_minimum_rate_floor():
    rs = [Reading(date(2020, 1, 1), (5.0,)), Reading(date(2024, 1, 1), (5.2,))]
    g = governing_rate(rs, minimum_rate=0.05)
    assert any("Negative" in w for w in g.warnings)
    assert g.governing == 0.05


def test_remaining_life_edge_cases():
    assert remaining_life(4.62, 3.20, 0.225) == pytest.approx(6.311, abs=1e-3)
    assert remaining_life(3.1, 3.2, 0.1) == 0.0
    assert remaining_life(5.0, 3.2, None) is None
    assert remaining_life(5.0, 3.2, 0.0) == float("inf")


def test_piping_interval_half_life_and_class_cap():
    r = piping_thickness_interval(6.31, "1", date(2026, 11, 12))
    assert r.governed_by == "half remaining life"
    assert r.interval_years == pytest.approx(3.155, abs=1e-3)
    assert r.next_due.year == 2030 and r.next_due.month == 1
    r = piping_thickness_interval(30, "1", date(2026, 11, 12))
    assert r.interval_years == 5 and "Class 1" in r.governed_by
    r = piping_thickness_interval(30, "2", date(2026, 11, 12))
    assert r.interval_years == 10
    r = piping_thickness_interval(30, "1", date(2026, 11, 12), injection_point=True)
    assert r.interval_years == 3
    r = piping_thickness_interval(0.0, "1", date(2026, 11, 12))
    assert r.interval_years == 0.0
    r = piping_thickness_interval(float("inf"), "4", date(2026, 11, 12))
    assert r.interval_years is None
    with pytest.raises(ValueError):
        piping_thickness_interval(5, "9", date(2026, 1, 1))


def test_vessel_interval_rules():
    d = date(2026, 1, 1)
    assert vessel_internal_interval(30, d).interval_years == 10
    assert vessel_internal_interval(12, d).interval_years == 6
    assert vessel_internal_interval(3, d).interval_years == 2
    assert vessel_internal_interval(1.5, d).interval_years == 1.5


def test_tank_shell_interval():
    d = date(2026, 1, 1)
    assert tank_shell_interval(10.0, 6.0, None, d).interval_years == 5
    assert tank_shell_interval(10.0, 6.0, 0.2, d).interval_years == pytest.approx(10.0)
    assert tank_shell_interval(10.0, 6.0, 0.05, d).interval_years == 15


def test_piping_tmin_b31_3_style():
    # 6 in pipe, OD 168.3 mm, P 1.9 MPa, S 138 MPa: 1.9*168.3 / (2*(138 + 0.76))
    r = required_piping_thickness(1.9, 168.3, 138.0, structural_min=3.2)
    assert r.pressure_t == pytest.approx(1.1523, abs=1e-3)
    assert r.required_t == 3.2 and r.governed_by == "structural minimum"
    r = required_piping_thickness(1.9, 168.3, 138.0)
    assert r.governed_by == "pressure"


def test_shell_tmin_circumferential_governs():
    r = required_shell_thickness(2.0, 1000.0, 138.0, 0.85)
    assert r.pressure_t == pytest.approx(2000 / (117.3 - 1.2), abs=1e-3)
    assert "0.6" in r.equation
    with pytest.raises(ValueError):
        required_shell_thickness(-1, 1000, 138)


def test_assess_cml_matches_mockup_example():
    a = assess_cml(CmlInput(kind="piping", t_required=3.20, readings=CML07, piping_class="1"))
    assert a.t_actual == 4.62
    assert a.remaining_life == pytest.approx(6.33, abs=0.02)
    assert a.status == "monitor"
    assert a.interval.next_due.year == 2030
    d = a.to_dict()
    assert d["no_measurable_loss"] is False


def test_assess_status_alert_and_no_data():
    rs = [Reading(date(2022, 1, 1), (4.0,)), Reading(date(2026, 1, 1), (3.3,))]
    assert assess_cml(CmlInput("piping", 3.2, rs, "1")).status == "alert"
    assert assess_cml(CmlInput("piping", 3.2, [], "1")).status == "no-data"
    rs = [Reading(date(2022, 1, 1), (3.3,)), Reading(date(2026, 1, 1), (3.1,))]
    a = assess_cml(CmlInput("vessel", 3.2, rs))
    assert a.status == "alert" and a.remaining_life == 0.0
