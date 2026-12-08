#!/bin/sh
# Бэкап базы участников и оригиналов мероприятий. Запускать из корня проекта.
# На сервере запускается systemd-таймером (см. deploy/systemd/), не cron.
set -eu

KEEP_DAYS=14
DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUPS="$DIR/backups"
mkdir -p "$BACKUPS"

# shellcheck source=/dev/null
POSTGRES_USER=$(grep -E '^POSTGRES_USER=' "$DIR/.env" | cut -d= -f2-)
POSTGRES_DB=$(grep -E '^POSTGRES_DB=' "$DIR/.env" | cut -d= -f2-)
: "${POSTGRES_USER:=church}"
: "${POSTGRES_DB:=church40}"

STAMP=$(date +%Y-%m-%d_%H%M)
FILE="$BACKUPS/church40-$STAMP.dump"

# -Fc это сжатый формат, восстанавливается через pg_restore.
docker compose exec -T db pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$FILE"
echo "$(date '+%Y-%m-%d %H:%M') бэкап готов: $FILE ($(du -h "$FILE" | cut -f1))"

# Оригиналы неизменяемы: архив сразу после снимка БД содержит файлы, на которые он ссылается.
ASSETS="$BACKUPS/event-files-$STAMP.tar.gz"
if docker compose exec -T home-groups tar -czf - -C /app/event-files . > "$ASSETS.tmp"; then
  mv "$ASSETS.tmp" "$ASSETS"
else
  rm -f "$ASSETS.tmp"
  echo 'Не удалось сохранить оригиналы мероприятий' >&2
  exit 1
fi

# Чистим старые копии.
find "$BACKUPS" -name 'church40-*.dump' -type f -mtime "+$KEEP_DAYS" -delete
find "$BACKUPS" -name 'event-files-*.tar.gz' -type f -mtime "+$KEEP_DAYS" -delete

# Восстановление:
#   docker compose exec -T db pg_restore -U church -d church40 --clean --if-exists < backups/файл.dump
