# Таймер ежедневного бэкапа

`scripts/deploy.sh` при каждом деплое сам копирует `church40-backup.service` и
`church40-backup.timer` в `/etc/systemd/system/` и включает таймер — но только если
у пользователя, от которого идёт деплой, есть root или passwordless `sudo`. Если нет —
деплой не падает, а печатает предупреждение, и таймер нужно поставить вручную один раз
командами ниже (их же можно повторить, если файлы юнитов поменялись, а деплой их
подхватить не смог).

Бэкап (`scripts/backup.sh`) кладёт в `backups/` дамп PostgreSQL `church40-<штамп>.dump`
и архив оригиналов `event-files-<штамп>.tar.gz`. Пара хранится две недели.
Скачивайте файлы для хранения вне сервера через `scripts/fetch-backup.sh`.
Дамп публикуется после архива. При ошибке чтения тома скрипт завершится с ошибкой.

Для проверки восстановления используйте отдельную базу и новый том. Восстановите дамп
через `pg_restore`, распакуйте архив с тем же штампом в корень тома `eventfiles` и
сверьте SHA-256 оригиналов с `event_files.sha256` перед включением отправок.

## Поставить юниты вручную (если деплой не смог сам)

```bash
sudo cp deploy/systemd/church40-backup.service deploy/systemd/church40-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now church40-backup.timer
```

Проверить расписание и последний запуск:

```bash
systemctl list-timers church40-backup.timer
journalctl -u church40-backup.service --since -2d
```

Запустить вне расписания, для проверки:

```bash
sudo systemctl start church40-backup.service
```
