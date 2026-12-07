# API contracts

JSON Schemas for the API responses the web portal depends on. They are checked
from **both sides**, so the two can't silently drift apart:

- **backend** (`backend/tests/contracts.test.js`): real responses from the real
  routes must match.
- **web** (`web/src/__tests__/contracts.test.js`): the fake responses used by the
  browser tests (`web/e2e/helpers/fixtures.ts`) must match.

Each schema lists only the fields the web app actually reads, so it isn't a full
copy of the API. If you change one of these responses on purpose, update the
schema here and both test suites will tell you what else needs updating.

| Schema | Response |
|---|---|
| `session.schema.json` | `POST /api/auth/login` and `/refresh` |
| `appointment.doctor.schema.json` | `GET /api/appointments/:id` (doctor) |
| `report.doctor.schema.json` | `GET /api/reports/:id` (doctor) |
| `admin-appointments.schema.json` | `GET /api/appointments/admin` |
