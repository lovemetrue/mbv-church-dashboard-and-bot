CREATE TABLE event_programs (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('campaign', 'marathon', 'step')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '',
  start_date date NOT NULL,
  duration_days integer NOT NULL CHECK (duration_days BETWEEN 1 AND 3660),
  end_date date GENERATED ALWAYS AS (start_date + (duration_days - 1)) STORED,
  registration_open date NOT NULL,
  registration_close date NOT NULL,
  archived_at timestamptz,
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  creation_key uuid NOT NULL UNIQUE,
  creation_payload jsonb NOT NULL,
  CHECK (registration_open <= registration_close AND registration_close <= end_date)
);
CREATE UNIQUE INDEX one_current_event_campaign ON event_programs (kind)
  WHERE kind = 'campaign' AND archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX event_program_history ON event_programs (kind, start_date DESC, id) WHERE deleted_at IS NULL;

CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid REFERENCES event_programs(id),
  event_date date NOT NULL,
  day_index integer CHECK (day_index > 0),
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  link_url text NOT NULL DEFAULT '',
  link_label text NOT NULL DEFAULT '',
  starts_at time,
  ends_at time,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  UNIQUE (program_id, day_index),
  CHECK (day_index IS NULL OR program_id IS NOT NULL),
  CHECK (ends_at IS NULL OR (starts_at IS NOT NULL AND starts_at < ends_at))
);
CREATE INDEX calendar_events_by_date ON calendar_events (event_date, program_id) WHERE deleted_at IS NULL;

-- Номера старых и новых регистраций выдаёт одна последовательность, чтобы старый QR оставался однозначным.
CREATE TABLE event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES event_programs(id),
  user_id bigint REFERENCES users(id),
  person_id bigint REFERENCES persons(id),
  person_ref text GENERATED ALWAYS AS (coalesce('p' || person_id::text, 'u' || user_id::text)) STORED,
  registration_no integer NOT NULL UNIQUE DEFAULT nextval('registration_no_seq'),
  registered_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('bot', 'manual', 'legacy', 'web_form', 'google_form')),
  CHECK (num_nonnulls(user_id, person_id) = 1),
  UNIQUE (program_id, person_ref),
  UNIQUE (program_id, id)
);
CREATE INDEX event_registration_by_person ON event_registrations (person_ref, program_id);
CREATE TABLE event_surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES event_registrations(id),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  source text NOT NULL CHECK (source IN ('bot', 'manual', 'legacy', 'web_form', 'google_form')),
  submission_id text,
  answers jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, submission_id)
);
CREATE INDEX event_surveys_by_registration ON event_surveys (registration_id, submitted_at DESC);
CREATE TABLE event_kit_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES event_registrations(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by text NOT NULL,
  undone_at timestamptz,
  undone_by text,
  CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE UNIQUE INDEX one_active_event_kit ON event_kit_issues (registration_id) WHERE undone_at IS NULL;

ALTER TABLE requests
  ADD COLUMN event_program_id uuid REFERENCES event_programs(id),
  ADD COLUMN event_registration_id uuid,
  ADD COLUMN replaced_by_request_id bigint REFERENCES requests(id) ON DELETE RESTRICT,
  ADD CONSTRAINT request_event_registration FOREIGN KEY (event_program_id, event_registration_id)
    REFERENCES event_registrations(program_id, id),
  ADD CONSTRAINT request_event_program_required CHECK (event_registration_id IS NULL OR event_program_id IS NOT NULL);
CREATE INDEX requests_by_event_registration ON requests (event_program_id, event_registration_id) WHERE event_program_id IS NOT NULL;

CREATE TABLE event_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key uuid NOT NULL UNIQUE,
  filename text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'application/pdf')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 20971520),
  sha256 text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE calendar_event_files (
  event_id uuid REFERENCES calendar_events(id),
  file_id uuid REFERENCES event_files(id),
  PRIMARY KEY (event_id, file_id)
);

CREATE TABLE event_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid REFERENCES event_programs(id),
  source_id uuid REFERENCES event_templates(id),
  source_version integer,
  title text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('max', 'email')),
  content jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE event_template_files (
  template_id uuid REFERENCES event_templates(id),
  file_id uuid REFERENCES event_files(id),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 10),
  PRIMARY KEY (template_id, position),
  UNIQUE (template_id, file_id)
);
CREATE TABLE event_program_settings (
  program_id uuid PRIMARY KEY REFERENCES event_programs(id),
  defaults jsonb NOT NULL DEFAULT '{}',
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE event_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES calendar_events(id),
  title text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('max', 'email')),
  content jsonb NOT NULL,
  audience jsonb NOT NULL,
  scheduled_at timestamptz,
  schedule_spec jsonb,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'scheduled', 'started', 'cancelled')),
  version integer NOT NULL DEFAULT 1,
  template_slot text,
  CHECK (state <> 'scheduled' OR scheduled_at IS NOT NULL),
  UNIQUE (event_id, template_slot)
);
CREATE INDEX event_messages_due ON event_messages (scheduled_at, id) WHERE state = 'scheduled';
CREATE INDEX event_messages_by_event ON event_messages (event_id);
CREATE TABLE event_message_files (
  message_id uuid REFERENCES event_messages(id),
  file_id uuid REFERENCES event_files(id),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 10),
  PRIMARY KEY (message_id, position),
  UNIQUE (message_id, file_id)
);
CREATE TABLE event_message_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL UNIQUE REFERENCES event_messages(id),
  message_version integer NOT NULL,
  snapshot jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE TABLE event_message_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES event_message_runs(id),
  person_ref text NOT NULL CHECK (person_ref ~ '^[up][0-9]+$'),
  address text,
  excluded_reason text,
  UNIQUE (run_id, person_ref),
  CHECK (address IS NOT NULL OR excluded_reason IS NOT NULL)
);
CREATE TABLE event_delivery_parts (
  recipient_id uuid REFERENCES event_message_recipients(id),
  position integer CHECK (position > 0),
  payload jsonb NOT NULL,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'sending', 'accepted', 'failed', 'unknown', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  provider_id text,
  accepted_at timestamptz,
  error_code text,
  PRIMARY KEY (recipient_id, position),
  CHECK ((state = 'sending') = (lease_until IS NOT NULL))
);
CREATE INDEX event_deliveries_due ON event_delivery_parts (next_attempt_at) WHERE state = 'pending';
CREATE INDEX event_deliveries_leased ON event_delivery_parts (lease_until) WHERE state = 'sending';

CREATE TABLE event_person_emails (
  person_ref text PRIMARY KEY CHECK (person_ref ~ '^[up][0-9]+$'),
  email text NOT NULL,
  consent_source text NOT NULL,
  consented_at timestamptz NOT NULL,
  disabled_at timestamptz
);

-- Принадлежность исторических записей подтверждается явным сопоставлением при выпуске.
CREATE TABLE event_legacy_links (
  source text NOT NULL CHECK (source IN ('campaign_days', 'users', 'requests', 'broadcasts')),
  source_key text NOT NULL,
  program_id uuid NOT NULL REFERENCES event_programs(id),
  target_id uuid,
  PRIMARY KEY (source, source_key)
);
