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

umask 077
WORK=$(mktemp -d "$BACKUPS/.paired-$(date +%Y-%m-%d_%H%M%S)-XXXXXX")
STAMP=${WORK##*/.paired-}
trap 'rm -f "$WORK/postgres.dump" "$WORK/event-files.tar.gz"; rmdir "$WORK"' EXIT
trap 'exit 1' HUP INT TERM

# Оригиналы неизменяемы: архив сразу после снимка БД содержит файлы, на которые он ссылается.
docker compose exec -T db pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$WORK/postgres.dump"
docker compose exec -T home-groups tar -czf - -C /app/event-files . > "$WORK/event-files.tar.gz"
FILE="$BACKUPS/church40-$STAMP.dump"
ASSETS="$BACKUPS/event-files-$STAMP.tar.gz"
# Скрипт скачивания ищет *.dump, поэтому дамп публикуем последним.
mv "$WORK/event-files.tar.gz" "$ASSETS"
mv "$WORK/postgres.dump" "$FILE"
echo "$(date '+%Y-%m-%d %H:%M') готовы $FILE и $ASSETS"

# Чистим старые копии.
find "$BACKUPS" -name 'church40-*.dump' -type f -mtime "+$KEEP_DAYS" -delete
find "$BACKUPS" -name 'event-files-*.tar.gz' -type f -mtime "+$KEEP_DAYS" -delete

# Восстановление:
#   docker compose exec -T db pg_restore -U church -d church40 --clean --if-exists < backups/файл.dump
