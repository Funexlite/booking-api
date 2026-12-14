CREATE TABLE bookings (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id      INTEGER NOT NULL REFERENCES staff(id),
  service_id    INTEGER NOT NULL REFERENCES services(id),
  customer_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  starts_at     TIMESTAMPTZ NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL,                  
  blocked_until TIMESTAMPTZ NOT NULL,                  

  status        TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed', 'no_show')),
  customer_note TEXT,
  cancel_reason TEXT,
  cancelled_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK (ends_at > starts_at),
  CHECK (blocked_until >= ends_at),

  -- THE guarantee against double booking. Whatever the application code does, the database will not
  -- store two live bookings for one staff member whose time ranges overlap.
  CONSTRAINT bookings_no_staff_overlap
    EXCLUDE USING gist (staff_id WITH =, tstzrange(starts_at, blocked_until) WITH &&)
    WHERE (status IN ('pending', 'confirmed')),

  CONSTRAINT bookings_no_customer_overlap
    EXCLUDE USING gist (customer_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('pending', 'confirmed'))
);

CREATE INDEX bookings_business_start_idx ON bookings (business_id, starts_at);
CREATE INDEX bookings_customer_start_idx ON bookings (customer_id, starts_at);
CREATE INDEX bookings_pending_idx ON bookings (created_at) WHERE status = 'pending';