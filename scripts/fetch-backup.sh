#!/bin/sh
# Скачивает последнюю резервную копию базы и архив материалов с тем же штампом.
# Запускать локально, у себя на компьютере, а не на сервере.
#
# Репозиторий публичный, поэтому адрес сервера и путь к ключу сюда не зашиты —
# задайте их переменными окружения (у каждого разработчика свои):
#   export CHURCH40_HOST=root@5.23.48.25
#   export CHURCH40_KEY=~/.ssh/mbv-church-ssh       # необязательно
#   export CHURCH40_REMOTE_DIR=/opt/church40bot      # необязательно, это и есть умолчание
#
# Использование: scripts/fetch-backup.sh [куда сохранить, по умолчанию — текущая папка]
set -eu

: "${CHURCH40_HOST:?Задайте CHURCH40_HOST, например: export CHURCH40_HOST=root@1.2.3.4}"
REMOTE_DIR="${CHURCH40_REMOTE_DIR:-/opt/church40bot}"
DEST="${1:-.}"
remote() {
  if [ -n "${CHURCH40_KEY:-}" ]; then ssh -i "$CHURCH40_KEY" "$CHURCH40_HOST" "$@"; else ssh "$CHURCH40_HOST" "$@"; fi
}
copy() {
  if [ -n "${CHURCH40_KEY:-}" ]; then scp -i "$CHURCH40_KEY" "$@"; else scp "$@"; fi
}
# Кавычки нужны и на удалённой стороне, где shell разворачивает шаблон.
QUOTED_DIR=$(printf '%s' "$REMOTE_DIR" | sed "s/'/'\\\\''/g")
NAMES=$(remote "cd '$QUOTED_DIR/backups' && dump=\$(ls -1t church40-*.dump 2>/dev/null | head -1) &&
  if [ -n \"\$dump\" ]; then
    printf '%s\\n' \"\$dump\"
    stamp=\${dump#church40-}; stamp=\${stamp%.dump}
    assets=event-files-\$stamp.tar.gz
    if [ -f \"\$assets\" ]; then printf '%s\\n' \"\$assets\"; fi
  fi")
DUMP=$(printf '%s\n' "$NAMES" | sed -n '1p')
ASSETS=$(printf '%s\n' "$NAMES" | sed -n '2p')
case "$DUMP" in
  church40-*.dump) ;;
  *) echo "на сервере нет ни одного дампа в $REMOTE_DIR/backups/" >&2; exit 1 ;;
esac
STAMP=${DUMP#church40-}
STAMP=${STAMP%.dump}
case "$STAMP" in
  *[!a-zA-Z0-9_-]*|'') echo 'неожиданное имя резервной копии' >&2; exit 1 ;;
esac

EXPECTED_ASSETS=event-files-$STAMP.tar.gz
if [ -z "$ASSETS" ]; then
  case "$STAMP" in
    *_??????-??????) echo 'У выбранного дампа нет парного архива материалов.' >&2; exit 1 ;;
  esac
  echo 'Старый формат резервной копии. Качаю только дамп базы.' >&2
elif [ "$ASSETS" != "$EXPECTED_ASSETS" ]; then
  echo 'Имя архива не совпало со штампом дампа.' >&2
  exit 1
fi

WORK=$(mktemp -d "$DEST/.church40-backup-XXXXXX")
trap 'rm -f "$WORK/$DUMP" "$WORK/$EXPECTED_ASSETS"; rmdir "$WORK"' EXIT
trap 'exit 1' HUP INT TERM
if [ -n "$ASSETS" ]; then copy "$CHURCH40_HOST:$REMOTE_DIR/backups/$ASSETS" "$WORK/"; fi
copy "$CHURCH40_HOST:$REMOTE_DIR/backups/$DUMP" "$WORK/"
if [ -n "$ASSETS" ]; then mv "$WORK/$ASSETS" "$DEST/"; fi
mv "$WORK/$DUMP" "$DEST/"
echo "готово: $DEST/$DUMP${ASSETS:+ и $DEST/$ASSETS}"
