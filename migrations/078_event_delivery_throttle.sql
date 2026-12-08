CREATE TABLE event_channel_throttle (
  channel text NOT NULL CHECK (channel IN ('max', 'email')),
  address text NOT NULL,
  next_allowed_at timestamptz NOT NULL,
  PRIMARY KEY (channel, address)
);
