#!/bin/sh
# Ограниченный тест, а не включение общих рассылок. Скрипт ничего не ставит в очередь.
set -eu
cd "$(dirname "$0")/.."
docker compose exec -T bot node --input-type=module < scripts/event-test-audit.mjs
[ "${1:-audit}" = enable ] || exit 0
# Закреплённый адрес передаётся только через приватный файл сервера, не через журнал CI.
umask 077
TARGET=$(mktemp)
trap 'rm -f "$TARGET"' EXIT
# Проверка выполняется повторно непосредственно перед изменением конфигурации.
docker compose exec -T bot node --input-type=module - --target < scripts/event-test-audit.mjs > "$TARGET"
python3 - "$TARGET" <<'PY'
import json, pathlib, sys, os
config = pathlib.Path('.env')
target = json.loads(pathlib.Path(sys.argv[1]).read_text())
assert set(target) == {'message', 'person', 'address'}
text = config.read_text()
keys = ('EVENT_DELIVERY_ENABLED=', 'EVENT_DELIVERY_TEST_TARGET=')
lines = [line for line in text.splitlines() if not line.startswith(keys)]
lines += ['EVENT_DELIVERY_ENABLED=1', "EVENT_DELIVERY_TEST_TARGET='" + json.dumps(target, separators=(',', ':')) + "'"]
tmp = config.with_name('.env.event-test.tmp')
tmp.write_text('\n'.join(lines) + '\n')
os.chmod(tmp, 0o600)
os.replace(tmp, config)
PY
docker compose up -d --no-deps bot home-groups
# Проверяем конфигурацию обоих процессов, не выводя персональные адреса.
for service in bot home-groups; do
  docker compose exec -T "$service" node -e 'const t=JSON.parse(process.env.EVENT_DELIVERY_TEST_TARGET); if(process.env.EVENT_DELIVERY_ENABLED!=="1" || !t.message || !t.person || !t.address) process.exit(1); console.log("Ограниченный режим включён")'
done
docker compose exec -T bot node --input-type=module < scripts/event-test-audit.mjs
