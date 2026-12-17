import os
from datetime import date

os.environ["DATABASE_URL"] = "sqlite://"  # in-memory, set before the app imports

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import main
from app.db import get_session
from app.seed import seed


@pytest.fixture()
def client():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    SQLModel.metadata.create_all(eng)

    def _session():
        with Session(eng) as s:
            yield s

    main.app.dependency_overrides[get_session] = _session
    with Session(eng) as s:
        seed(s)
    with TestClient(main.app) as c:
        yield c
    main.app.dependency_overrides.clear()


def _eq(client, tag):
    return next(e for e in client.get("/api/equipment").json() if e["tag"] == tag)


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_equipment_list_and_summary(client):
    eqs = client.get("/api/equipment").json()
    assert len(eqs) == 6
    p = _eq(client, "P-CR-104")
    d = client.get(f"/api/equipment/{p['id']}").json()
    assert d["t_required"] == 3.2 and "structural" in d["t_required_basis"]
    assert d["governing_cml"]["code"] == "CML-12"
    assert d["status"] == "alert"
    assert len(d["cmls"]) == 7


def test_cml07_assessment(client):
    p = _eq(client, "P-CR-104")
    cml = next(c for c in client.get(f"/api/equipment/{p['id']}").json()["cmls"] if c["code"] == "CML-07")
    a = client.get(f"/api/cmls/{cml['id']}").json()["assessment"]
    assert a["t_actual"] == 4.62
    assert a["remaining_life"] == pytest.approx(6.33, abs=0.02)
    assert a["interval"]["governed_by"] == "injection point limit"
    assert a["next_due"].startswith("2029-11")
    assert a["status"] == "monitor"


def test_add_reading_preview_and_validation(client):
    p = _eq(client, "P-CR-104")
    cml = client.get(f"/api/equipment/{p['id']}").json()["cmls"][0]
    url = f"/api/cmls/{cml['id']}"
    prev = client.post(url + "/preview", json={"taken_on": "2026-12-01", "values": [6.6, 6.62]}).json()
    assert prev["t_actual"] == 6.6
    assert len(client.get(url).json()["readings"]) == 4  # preview saved nothing
    r = client.post(url + "/readings", json={"taken_on": "2026-12-01", "values": [6.6, 6.62]})
    assert r.status_code == 201 and r.json()["reading"]["minimum"] == 6.6
    assert client.post(url + "/readings", json={"taken_on": "2026-12-01", "values": [6.6]}).status_code == 409
    assert client.post(url + "/readings", json={"taken_on": "2099-01-01", "values": [6.6]}).status_code == 422
    assert client.post(url + "/readings", json={"taken_on": "2026-12-02", "values": [-1]}).status_code == 422


def test_create_equipment_cml_and_duplicates(client):
    body = {"tag": "P-NEW-1", "name": "New line", "kind": "piping", "sector": "chemical", "piping_class": "2",
            "design_pressure": 2.0, "outside_diameter": 114.3, "allowable_stress": 138, "structural_min": 2.5}
    r = client.post("/api/equipment", json=body)
    assert r.status_code == 201
    assert client.post("/api/equipment", json=body).status_code == 409
    assert client.post("/api/equipment", json={**body, "tag": "X", "kind": "boat"}).status_code == 422
    eid = r.json()["id"]
    c = client.post(f"/api/equipment/{eid}/cmls", json={"code": "CML-01", "location": "Elbow"})
    assert c.status_code == 201 and c.json()["assessment"]["status"] == "no-data"
    assert client.post(f"/api/equipment/{eid}/cmls", json={"code": "CML-01"}).status_code == 409
    assert client.patch(f"/api/equipment/{eid}", json={"piping_class": "7"}).status_code == 422
    assert client.delete(f"/api/equipment/{eid}").status_code == 204
    assert client.get(f"/api/equipment/{eid}").status_code == 404


def test_tmin_calculator(client):
    r = client.post("/api/calc/tmin", json={"pressure": 1.9, "outside_diameter": 168.3, "allowable_stress": 138})
    assert r.json()["pressure_t"] == pytest.approx(1.152, abs=1e-3)
    assert client.post("/api/calc/tmin", json={"pressure": 1.9, "allowable_stress": 138}).status_code == 422


def test_dashboard(client):
    d = client.get("/api/dashboard").json()
    assert d["kpis"]["equipment"] == 6
    assert d["top_rates"][0]["code"] == "CML-08"
    assert sum(b["count"] for b in d["life_bands"]) == 6
    power = client.get("/api/dashboard?sector=power").json()
    assert power["kpis"]["equipment"] == 1


def test_cml_update_validates(client):
    p = _eq(client, "P-CR-104")
    cml = client.get(f"/api/equipment/{p['id']}").json()["cmls"][0]
    assert client.patch(f"/api/cmls/{cml['id']}", json={"t_required": -2}).status_code == 422
    r = client.patch(f"/api/cmls/{cml['id']}", json={"t_required": 4.0})
    assert r.status_code == 200 and r.json()["assessment"]["t_required_basis"] == "CML override"


def test_list_cmls_sorted_by_risk(client):
    rows = client.get("/api/cmls").json()
    assert rows[0]["assessment"]["status"] == "alert"
    assert rows[0]["code"] == "CML-12"
    assert all(r["assessment"]["status"] == "monitor" for r in client.get("/api/cmls?status=monitor").json())
