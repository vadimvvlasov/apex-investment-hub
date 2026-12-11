# ApexLedger — доработки по аудиту

- [x] Сделать режимный отбор явным: Bull — сильнейшие Long по убыванию RS, Bear — слабейшие Short по возрастанию RS, корректная сортировка после смены режима.
- [x] Добавить индикацию volume dry-up и подтверждённого breakout/breakdown spike на графике и в карточке кандидата.
- [x] Добавить Decision Alerts для нарушений trailing stop, смешанного режима и смены режима с подтверждением предупреждения.
- [x] Добавить тесты режимного ранжирования, volume-индикации и правил предупреждений.
- [x] Проверить основные сценарии в браузере, прогнать тесты и проверить сборку.

## Новый аудит 4PS — первый этап

- [x] Согласовать первый этап P0.1–P0.2: достоверность демонстрационных данных, точные SMA и Monthly history.
- [x] Реализовать явный SIMULATION, источник/дату/свежесть данных, отделить scan timestamp от котировок и исключить искусственную переоценку.
- [x] Добавить контракт quote/OHLCV, проверки провайдера и запрет свежих сигналов на mock/stale/missing данных.
- [x] Исправить SMA20/50/200, добавить 1300 дневных баров, полную Weekly SMA200 и закрытые календарные месяцы.
- [x] Сохранить пользовательские обзоры и позиции при миграции; хранить сырые бары без вычисленных SMA.
- [x] Проверить тесты, автоматическую сборку и браузерный путь Overview → Screener → Monthly/Weekly/Daily → Portfolio; сканирование не меняет цены, дата источника неизменна, мобильная карточка не выходит за ширину экрана.

Реальные котировки не подключены; фазовый движок, Bull Flag, ATR, ограничения риска, campaigns и backtest остаются вне этого согласованного этапа. Приложение остаётся экспериментальной симуляцией.

Дальнейшая очередь из аудита (не входит в первый этап): Phase 1–4 → Bull Flag → ATR и блокировки риска → историческая проверка → campaigns и журнал → достоверный screener → последовательный UI.

## UX prototype — undecided trading rules
- [ ] Disable shorts and retain strongest-first long ranking in Bear.
- [ ] Replace computed trading verdicts with UNKNOWN and decision IDs; remove hardcoded trading thresholds.
- [ ] Separate append-only, reason-required local manual reviews from measured data.
- [ ] Move framework-free calculation logic to src/domain and render timeframe evidence Monthly → Weekly → Daily.
- [ ] Show provider errors/stale/missing states without mock fallback; add Data Health.
- [ ] Update affected tests, verify browser workflows and commit.
