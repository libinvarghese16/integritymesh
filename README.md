# RBI Integrity

Web platform for risk-based inspection and asset integrity of piping, pressure vessels and storage tanks in refineries, chemical plants and power plants.

**Phase 1 (this release): thickness monitoring.** Equipment register, CMLs, UT readings, corrosion rates, remaining life, next inspection dates and a field entry screen that works on phone, tablet and desktop.

| Part | Folder | Stack |
| --- | --- | --- |
| Calculation engine | `engine/` | Pure Python, no dependencies, fully unit tested |
| API | `backend/` | FastAPI + SQLModel (SQLite for development, PostgreSQL in production) |
| Web app | `frontend/` | React + TypeScript + Vite, responsive (bottom tabs on phone, rail on tablet, sidebar on desktop) |

## What it calculates

For each CML, from its readings (each reading keeps every point measured, the minimum governs):

- **Long-term rate** = (t_first − t_actual) ÷ years between them
- **Short-term rate** = (t_previous − t_actual) ÷ years between them
- **Regression rate** (least squares, shown for reference)
- **Governing rate** = the higher of long-term and short-term. With one survey, an assumed rate can be entered. A warning shows when short-term exceeds long-term by more than 25%, or when thickness increased.
- **Remaining life** = (t_actual − t_required) ÷ governing rate
- **Next inspection**
  - Piping: lesser of half remaining life and the class maximum (or the injection point maximum)
  - Vessels: lesser of half remaining life and the internal maximum; a short remaining life allows the full life up to a cap
  - Tanks: lesser of RCA ÷ (2 × rate) and the shell maximum
- **t-required**: CML override, then equipment override, then the design equation with the structural minimum as a floor
  - Piping: t = P·D / (2·(S·E·W + P·Y))
  - Shells: the larger of P·R / (S·E − 0.6·P) and P·R / (2·S·E + 0.4·P)
- **Status**: Alert (at or below t-required, or remaining life under 2 years), Monitor (under 10 years or accelerating), OK

The interval limits are in `engine/rbi_engine/data/interval_rules.json`. They are editable settings, not code text: **check every value against your licensed code edition and your owner-user procedures before using results for real decisions.** Allowable stresses, joint efficiencies and structural minimums come from your own code tables.

## Run it locally

```bash
# 1. engine + API
cd engine && pip install -e . && cd ..
cd backend && pip install -r requirements-dev.txt
python -m app.seed               # optional: load the demo plant data
uvicorn app.main:app --reload    # http://localhost:8000/docs for the API

# 2. web app (second terminal)
cd frontend && npm install && npm run dev   # http://localhost:5173
```

Or build everything into one container: `docker compose up --build`, then open http://localhost:8000.

## Tests

```bash
cd engine && python -m pytest
cd backend && python -m pytest
cd frontend && npm run typecheck
```

## Roadmap

1. **Thickness, CML and remaining life** (this release)
2. Inspection planning and reports (PDF inspection reports, due-date calendar)
3. RBI core: API 581 Level 1 probability and consequence of failure, risk matrix
4. Full API 581 damage factors, 4th Edition and 3rd Edition side by side
5. Power plant models (boilers, HRSG, WHRB: creep, FAC, cycling) and integrations

API 581 tables are never shipped with the software: they are loaded as edition-keyed data from the owner's licensed copy.
