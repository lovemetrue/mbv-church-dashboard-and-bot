-- Явно подтверждённая служителем связь аккаунта с общей карточкой.
CREATE TABLE event_user_aliases (
  alias_user_id bigint PRIMARY KEY REFERENCES users(id),
  canonical_user_id bigint NOT NULL REFERENCES users(id),
  linked_by text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  CHECK (alias_user_id <> canonical_user_id)
);
CREATE INDEX event_user_canonical ON event_user_aliases (canonical_user_id);
