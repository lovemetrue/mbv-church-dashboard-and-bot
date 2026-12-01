-- Координаты меток фиксируются вместе со снимком, чтобы не менялись до «Обновить».
ALTER TABLE map_snapshots ADD COLUMN IF NOT EXISTS markers jsonb;
