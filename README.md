# Booking API

A REST API for managing appointments for small businesses such as salons, clinics, and repair shops. Customers can view public business pages and availability, while business owners manage services, staff, schedules, time off, and bookings.

Built with Node.js, Express 5, PostgreSQL, Luxon, Zod, and JWT authentication.

## Features

- JWT-based registration, login, profiles, and bearer authentication
- Public business pages and availability lookup without authentication
- Businesses, services, staff, staff-service assignments, and working hours
- Staff time off, including conflict checks against existing bookings
- IANA time-zone-aware scheduling and ISO 8601 instants
- Configurable booking notice, advance, buffer, and cancellation rules
- Pending and confirmed booking states with owner/customer/system transitions
- PostgreSQL exclusion constraints that prevent overlapping staff and customer bookings
- Idempotent booking creation for safe retries
- Booking event audit trails
- In-process reminder scheduling and pending-booking expiration
- In-app notifications
- Interactive OpenAPI/Swagger documentation

## Requirements

- Node.js 20.6 or later (the npm scripts use Node's `--env-file` option)
- PostgreSQL 14 or later
- npm

The migrations enable PostgreSQL's `btree_gist` extension. The database user needs permission to create this extension and the application tables.

## Quick Start

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the local environment file:

   ```bash
   cp .env.example .env
   ```

   On Windows Command Prompt, use `copy .env.example .env`.

3. Create a PostgreSQL database and update `DATABASE_URL` in `.env`.

   Example:

   ```dotenv
   DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/booking
   JWT_SECRET=replace_with_a_random_value_of_at_least_32_characters
   PORT=3000
   JWT_EXPIRES_IN=1h
   SCHEDULER_ENABLED=true
   SCHEDULER_INTERVAL_SECONDS=30
   ```

   Generate a JWT secret with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

4. Apply database migrations:

   ```bash
   npm run migrate
   ```

   Migrations are applied in filename order and recorded in `schema_migrations`, so the command is safe to run repeatedly.

5. Start the API:

   ```bash
   npm run dev
   ```

The API starts at `http://localhost:3000` by default.

- Health: `GET http://localhost:3000/api/health`
- Swagger UI: `http://localhost:3000/api/docs`
- OpenAPI JSON: `http://localhost:3000/api/openapi.json`

## Docker

Docker Compose starts PostgreSQL 16, runs all SQL migrations, and starts the API.

Before starting it, replace the development JWT secret in `docker-compose.yml` or supply a stronger secret through a deployment-specific override.

```bash
docker compose up --build
```

The API is available at `http://localhost:3000`. PostgreSQL is exposed on port `5432`.

Useful commands:

```bash
# Follow API and migration logs
docker compose logs -f migrate api

# Apply migrations again
docker compose run --rm migrate

# Stop containers and remove the application database volume
docker compose down -v
```

The Compose setup is intended for local development or self-hosted deployments. For production, manage secrets outside the compose file and use a persistent, backed-up PostgreSQL instance.

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | - | PostgreSQL connection string |
| `JWT_SECRET` | Yes | - | Secret used to sign JWTs; at least 32 characters |
| `JWT_EXPIRES_IN` | No | `1h` | JWT lifetime accepted by `jsonwebtoken`, such as `1h` or `7d` |
| `PORT` | No | `3000` | HTTP port |
| `SCHEDULER_ENABLED` | No | `true` | Runs reminders and pending-expiry jobs in the API process |
| `SCHEDULER_INTERVAL_SECONDS` | No | `30` | Scheduler interval |
| `DEMO_OWNER_EMAIL` | No | `owner@bookly.example` | Demo owner login |
| `DEMO_CUSTOMER_EMAIL` | No | `customer@bookly.example` | Demo customer login |
| `DEMO_PASSWORD` | No | `demo-password` | Password for both demo accounts |

Set `NODE_ENV=test` and use a test database when running the test suite.

## Demo Data

After migrations, seed a sample London salon with an owner, customer, staff, services, working hours, and sample bookings:

```bash
npm run seed:demo
```

The seed script creates:

- Public page: `GET /api/public/businesses/glow-studio`
- Owner: `owner@bookly.example`
- Customer: `customer@bookly.example`
- Password: `demo-password`

These credentials can be overridden with `DEMO_OWNER_EMAIL`, `DEMO_CUSTOMER_EMAIL`, and `DEMO_PASSWORD`.

## API Overview

Public routes:

- `GET /api/health`
- `GET /api/public/businesses/:slug`
- `GET /api/public/businesses/:slug/availability`
- `GET /api/docs`
- `GET /api/openapi.json`

Authentication:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `PATCH /api/auth/me`

Business owners:

- `GET|POST /api/businesses`
- `GET|PATCH /api/businesses/:businessId`
- `GET|POST /api/businesses/:businessId/services`
- `GET|POST /api/businesses/:businessId/staff`
- `GET /api/businesses/:businessId/bookings`
- `PATCH /api/services/:serviceId`
- `PATCH /api/staff/:staffId`
- `GET|PUT /api/staff/:staffId/working-hours`
- `PUT /api/staff/:staffId/services`
- `GET|POST /api/staff/:staffId/time-off`
- `DELETE /api/time-off/:timeOffId`

Bookings and notifications:

- `POST /api/bookings`
- `GET /api/bookings/mine`
- `GET /api/bookings/:id`
- `GET /api/bookings/:id/events`
- `POST /api/bookings/:id/reschedule`
- `POST /api/bookings/:id/:action`
- `GET /api/notifications`
- `POST /api/notifications/read-all`

The `:action` booking action can be `confirm`, `cancel`, `complete`, or `no-show`. Ownership and status rules are enforced by the booking state machine.

## Authentication

Register or log in to receive a JWT:

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"owner@example.com\",\"password\":\"password123\",\"name\":\"Business Owner\",\"timezone\":\"Europe/London\"}"
```

Send the token on protected routes:

```bash
curl http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer YOUR_TOKEN"
```

The `Authorization` header format is `Bearer <token>`.

## Booking a Slot

Availability is calculated in the business's IANA time zone:

```bash
curl "http://localhost:3000/api/public/businesses/glow-studio/availability?serviceId=1&date=2027-03-14&days=1"
```

Create a booking with an offset-bearing ISO 8601 instant:

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-booking-001" \
  -d "{\"serviceId\":1,\"startsAt\":\"2027-03-14T10:00:00Z\",\"note\":\"First appointment\"}"
```

Times without a UTC designator or offset are rejected. API responses use UTC instants, while public availability also includes the business-local time.

## Scheduling and Data Safety

- Working hours are stored as wall-clock minutes for each weekday in the business's time zone.
- Existing bookings are absolute UTC instants and do not move when a business changes its time zone.
- Staff and customer overlap constraints are enforced in PostgreSQL with `EXCLUDE` constraints.
- Staff rows are locked during booking creation and schedule changes to serialize writes.
- The booking creation transaction supports idempotency keys from 8 to 128 characters.
- Pending bookings can expire automatically based on the business's `pendingExpiryHours` setting.
- The scheduler creates 24-hour and 2-hour reminder records by default and can retry failed notifications with backoff.

## Tests

The test suite uses Jest and Supertest. It requires a separate PostgreSQL database whose name contains `test`, because test setup truncates database tables.

1. Copy the test environment example:

   ```bash
   cp .env.test.example .env.test
   ```

2. Set `DATABASE_URL` to the test database.

3. Run:

   ```bash
   npm test
   ```

Tests create the schema themselves if the four core tables are missing. They intentionally refuse to run when `DATABASE_URL` does not point to a database name containing `test`.

## Project Structure

```text
src/
  app.js                 Express app and route mounting
  server.js              HTTP server and graceful shutdown
  config.js              Environment configuration
  db.js                  PostgreSQL pool and transactions
  routes/                HTTP route modules
  services/              Booking, reminder, notification, and access logic
  middleware/            Authentication and error handling
  availability.js        Slot and working-hours calculations
  stateMachine.js        Booking transition rules
  validation.js          Zod request validation
  time.js                Time and IANA zone helpers
sql/                     Ordered numbered SQL migrations
scripts/                 Migration and demo-seed scripts
tests/                   Jest and Supertest coverage
openapi.yaml             OpenAPI 3 specification
Dockerfile               Production Node.js container
docker-compose.yml       Local API and PostgreSQL stack
.github/workflows/ci.yml Pull-request and push CI
```

## Production Notes

- Run one or more API instances only if PostgreSQL-backed advisory locking and the existing reminder claim strategy meet your deployment requirements.
- Use a strong, persistent `JWT_SECRET`.
- Restrict database credentials and expose only the API port.
- Put the API behind a reverse proxy for TLS and request limits.
- Monitor `/api/health`, scheduler errors, failed reminders, and database connection errors.
- Disable the in-process scheduler with `SCHEDULER_ENABLED=false` only when a replacement worker process owns scheduled jobs.

## License

MIT
