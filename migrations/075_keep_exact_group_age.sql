-- Повторный импорт не должен округлять возраст изменённых групп до пятилеток.
CREATE OR REPLACE FUNCTION normalize_group_fields() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  fixed integer;
  more integer;
BEGIN
  WITH parts AS (
    SELECT g.id,
           CASE WHEN btrim(x) IN ('Семейная', 'семейная', 'Служение', 'служение', 'Приватная', 'приватная')
                THEN 'Смешанная' ELSE btrim(x) END AS item,
           ord
      FROM groups g, unnest(string_to_array(g.composition, ',')) WITH ORDINALITY AS u(x, ord)
     WHERE btrim(x) <> ''
  ), composed AS (
    SELECT id,
           string_agg(item, ', ' ORDER BY array_position(ARRAY['Смешанная', 'Мужская', 'Женская', 'Ментальная'], item) NULLS LAST, first_ord) AS composition
      FROM (SELECT id, item, min(ord) AS first_ord FROM parts GROUP BY id, item) d
     GROUP BY id
  )
  UPDATE groups g
     SET composition = COALESCE(c.composition, g.composition),
         do_not_refer = g.do_not_refer OR btrim(COALESCE(g.open_to_new, '')) IN ('НЕТ', 'Нет', 'нет'),
         open_to_new = CASE WHEN btrim(COALESCE(g.open_to_new, '')) IN ('НЕТ', 'Нет', 'нет') THEN NULL ELSE g.open_to_new END
    FROM groups g0
    LEFT JOIN composed c ON c.id = g0.id
   WHERE g.id = g0.id
      AND (c.composition IS DISTINCT FROM g0.composition AND c.composition IS NOT NULL
           OR btrim(COALESCE(g0.open_to_new, '')) IN ('НЕТ', 'Нет', 'нет'));
  GET DIAGNOSTICS fixed = ROW_COUNT;

  -- 047: «Кампания» — не статус, а отметка «Работает только в кампанию» у действующей группы.
  UPDATE groups SET status = 'Функционирует', campaign_only = true WHERE status = 'Кампания';
  GET DIAGNOSTICS more = ROW_COUNT;
  fixed := fixed + more;

  -- 047: потенциальная группа по умолчанию участвует в «40 днях». Только у перенесённых из таблицы: у правленых в
  -- интерфейсе (source 'ui') галочку мог снять служитель, и перенос таблицы не должен ставить её обратно.
  UPDATE groups SET campaign_registered = true
   WHERE status = 'Потенциальная' AND source = 'таблица' AND archived_at IS NULL AND NOT campaign_registered;
  GET DIAGNOSTICS more = ROW_COUNT;
  fixed := fixed + more;

  -- Возраст сохраняем как записан: округление уничтожает точные включительные границы.
  RETURN fixed;
END
$$;
