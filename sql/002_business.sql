CREATE TABLE businesses (
  id                        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id                  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                      TEXT NOT NULL,
  slug                      TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  timezone                  TEXT NOT NULL,                        -- working hours are wall-clock times in THIS zone
  slot_interval_minutes     INTEGER NOT NULL DEFAULT 30  CHECK (slot_interval_minutes IN (5, 10, 15, 20, 30, 60)),
  min_notice_minutes        INTEGER NOT NULL DEFAULT 60  CHECK (min_notice_minutes >= 0),
  max_advance_days          INTEGER NOT NULL DEFAULT 60  CHECK (max_advance_days BETWEEN 1 AND 365),
  cancellation_window_hours INTEGER NOT NULL DEFAULT 24  CHECK (cancellation_window_hours >= 0),
  auto_confirm              BOOLEAN NOT NULL DEFAULT true,        -- false: new bookings start as "pending"
  pending_expiry_hours      INTEGER NOT NULL DEFAULT 24  CHECK (pending_expiry_hours >= 1),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX businesses_owner_idx ON businesses (owner_id);

CREATE TABLE services (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id      INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  buffer_minutes   INTEGER NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 120), -- cleanup time after the visit
  price_cents      INTEGER CHECK (price_cents >= 0),
  active           BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX services_business_idx ON services (business_id);

-- A bookable person. They don't log in; the owner manages them.
CREATE TABLE staff (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX staff_business_idx ON staff (business_id);

-- Which staff members perform which services (many-to-many)
CREATE TABLE staff_services (
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, service_id)
);

CREATE TABLE working_hours (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id     INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  weekday      SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_minute INTEGER NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute   INTEGER NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  CHECK (end_minute > start_minute),
  -- the database refuses overlapping intervals for the same person on the same day
  EXCLUDE USING gist (staff_id WITH =, weekday WITH =, int4range(start_minute, end_minute) WITH &&)
);

-- Absolute time off (holiday, sick day), stored as real instants
CREATE TABLE time_off (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  reason     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX time_off_staff_idx ON time_off (staff_id, starts_at);