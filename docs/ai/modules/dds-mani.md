# ДДС ↔ «Мани» (Гринлайф), с 21.12.2026

Скрипт `tools/money-sync.py` живёт на сервере «Мани» (`/home/azat/money-sync.py`, cron пользователя
`azat` каждые 10 минут под `flock ~/.money-sync/lock`; прежняя версия — `money-sync.py.prev-20261221`,
прежний crontab — `~/crontab.bak-20261221`). База CRM — `db/204` (gitignored).

Порядок одного запуска:
1. **Отправка в «Мани»** (`money_push_pending` → вставка → `money_push_done`).
   - Новые: проводки партнёра Гринлайф (legacy 379) без `legacy_id`, созданные не раньше
     `money_sync_config.push_from` (11.12 22:00 — кабинет Гринлайфа 11.12 уже был в Мани), сумма > 0,
     касса с `legacy_id`.
   - Вставка как экран Мани (`OperationsHandler::ActionCreate`): остаток кассы/партнёра = остаток проводки
     с MAX(id) этой кассы/партнёра ± сумма, дата NOW(), country = cashboxes.id_parent, cattypes —
     categories.id_parent/id_parent2, автор System User (10000000), запись в ActionHistory.
   - Комментарий «Jyldam CRM: <наш> (<кто>, ДДС <дата>) [J#seq]»; по метке [J#seq] повторно не вставится.
   - Статья: `mani_cat` (Списание→56 «Оплата за товар», Услуги→198 «Такси», Ежедневная зп сотрудника→487,
     Налоги и комиссии→72 «Комиссия», Отправка и встреча заказов→13), иначе `legacy_id`, иначе 65/23 «Иное».
   - Правки и удаления наших связанных проводок — триггер `finance_entries_money_push` → `money_push_queue`;
     правка/удаление в Мани с пересчётом остатков более поздних проводок (как ActionUpdate/ActionDelete).
2. **Приём из «Мани»**: окно — проводки с id ≥ первого id за 30 дней. `money_sync_apply` берёт новые только
   за 3 дня и не берёт наши (метка [J#]); `money_sync_reconcile` — правки и удаления связанных проводок
   Гринлайфа по снимку `legacy_money_ops` (меняется только то, что поменяли в Мани после переноса).
   Удалений больше 20 за раз — стоп и отметка в `money_sync_config.rec_last`.
   Метка `jyldam.money_sync = '1'` глушит триггер — пинг-понга нет.

Пробный прогон: `python3 money-sync.py dry` (ничего не меняет, показывает, что отправил бы и что исправил бы).
Итоги: `money_sync_config.push_last`, `rec_last`, `last`; журнал — `activity_log` (kind money-push-greenlife,
money-reconcile-greenlife), на сервере — `~/.money-sync/log`.
