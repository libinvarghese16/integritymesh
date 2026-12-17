"""Load demo data that matches the design mockups. Run: python -m app.seed"""

from __future__ import annotations

import json
from datetime import date

from sqlmodel import Session, select

from .db import engine, init_db
from .models import Cml, Equipment, ThicknessReading


def _series(dates: list[date], last_t: float, rate: float, spread=(0.09, 0.0, 0.18, 0.13)):
    """Readings that end at ``last_t`` and fall at ``rate`` mm/y, four quadrants each."""
    end = dates[-1]
    out = []
    for d in dates:
        t = last_t + rate * (end - d).days / 365.25
        out.append((d, [round(t + s, 2) for s in spread]))
    return out


SURVEYS = [date(2014, 11, 20), date(2018, 11, 14), date(2022, 11, 8), date(2026, 11, 12)]

DEMO = [
    dict(eq=dict(tag="P-CR-104", name="Crude overhead line", kind="piping", sector="refinery", unit="Unit 2",
                 piping_class="1", material="CS A106 Gr B", nominal_size="6 in Sch 40", nominal_thickness=7.11,
                 design_pressure=1.9, design_temperature=150, corrosion_allowance=3.0, outside_diameter=168.3,
                 allowable_stress=138, joint_efficiency=1.0, structural_min=3.2,
                 damage_mechanisms="HCl corrosion, CUI"),
         cmls=[("CML-01", "Straight run, inlet", 6.64, 0.039), ("CML-03", "Elbow 90°, upstream", 6.12, 0.083),
               ("CML-05", "Tee branch", 5.40, 0.142), ("CML-07", "Elbow after wash-water injection", None, None),
               ("CML-08", "Reducer 6 x 4 in", 4.21, 0.248), ("CML-10", "Straight run, outlet", 6.88, 0.020),
               ("CML-12", "Dead leg at drain", 3.48, 0.180)], surveys=SURVEYS),
    dict(eq=dict(tag="P-CR-110", name="Overhead reflux", kind="piping", sector="refinery", unit="Unit 2",
                 piping_class="1", material="CS A106 Gr B", nominal_size="4 in Sch 40", nominal_thickness=6.02,
                 t_required=2.8, damage_mechanisms="HCl corrosion"),
         cmls=[("CML-01", "Elbow at pump discharge", 5.62, 0.035), ("CML-02", "Straight run", 5.80, 0.020)],
         surveys=[date(2016, 12, 22), date(2021, 12, 22)]),
    dict(eq=dict(tag="V-2101", name="Desalter", kind="vessel", sector="refinery", unit="Unit 2",
                 material="SA-516 Gr 70", nominal_thickness=25.0, design_pressure=1.5, design_temperature=150,
                 corrosion_allowance=3.0, inside_radius=1500, allowable_stress=138, joint_efficiency=0.85,
                 damage_mechanisms="Chloride pitting, under-deposit corrosion"),
         cmls=[("TML-01", "Shell course 1, east", 24.1, 0.05), ("TML-02", "Bottom head", 23.6, 0.08)],
         surveys=[date(2007, 1, 8), date(2017, 1, 8)]),
    dict(eq=dict(tag="T-301", name="Crude storage tank", kind="tank", sector="refinery", unit="Tank farm",
                 material="A283 Gr C", nominal_thickness=14.0, t_required=9.5, damage_mechanisms="Bottom side corrosion"),
         cmls=[("SH-1", "Shell course 1", 13.2, 0.05)], surveys=[date(2002, 1, 19), date(2012, 1, 19)]),
    dict(eq=dict(tag="HRSG-1-ECO", name="HRSG-1 HP economiser", kind="piping", sector="power", unit="HRSG-1",
                 piping_class="2", material="SA-210 A1", nominal_thickness=4.5, t_required=2.6,
                 damage_mechanisms="Flow-accelerated corrosion"),
         cmls=[("TML-04", "Economiser bend, row 3", 4.04, 0.162), ("TML-05", "Header stub", 4.30, 0.04)],
         surveys=[date(2017, 11, 3), date(2022, 5, 3)]),
    dict(eq=dict(tag="P-CH-220", name="Caustic line", kind="piping", sector="chemical", unit="Caustic unit",
                 piping_class="3", material="CS A106 Gr B", nominal_size="3 in Sch 80", nominal_thickness=7.62,
                 t_required=3.0, damage_mechanisms="Caustic SCC, CUI"),
         cmls=[("CML-01", "Straight run", 7.2, 0.02)], surveys=[date(2007, 3, 11), date(2017, 3, 11)]),
]

CML07 = [(date(2014, 11, 20), [7.02, 6.95, 7.08, 7.04]), (date(2018, 11, 14), [6.30, 6.21, 6.38, 6.33]),
         (date(2022, 11, 8), [5.61, 5.52, 5.70, 5.66]), (date(2026, 11, 12), [4.71, 4.62, 4.80, 4.75])]


def seed(session: Session, force: bool = False) -> bool:
    if not force and session.exec(select(Equipment)).first() is not None:
        return False
    for item in DEMO:
        eq = Equipment(**item["eq"])
        session.add(eq)
        session.flush()
        for code, loc, last_t, rate in item["cmls"]:
            cml = Cml(equipment_id=eq.id, code=code, location=loc, injection_point=code == "CML-07")
            session.add(cml)
            session.flush()
            series = CML07 if last_t is None else _series(item["surveys"], last_t, rate)
            for d, vals in series:
                session.add(ThicknessReading(cml_id=cml.id, taken_on=d, values_json=json.dumps(vals),
                                             instrument="UT gauge", probe="5 MHz dual element", inspector="Demo"))
    session.commit()
    return True


if __name__ == "__main__":
    init_db()
    with Session(engine) as s:
        print("Seeded demo data" if seed(s) else "Database already has data; nothing added")
