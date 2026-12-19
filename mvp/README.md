# Seasonal Bouquets — локальный MVP

**Шаг 4.1:** серверный каталог и расчёт демонстрационной цены. Node.js 24.x, SQLite в памяти, без зависимостей и внешних интеграций. Код запускает локальный API по адресу 127.0.0.1; GitHub Pages не выполняет Node.js. Публичная страница остаётся прежней.

**Важно:** это тестовое ядро. Реальных заказов, персональных данных, банковских реквизитов, платежей и Telegram-сообщений нет. Цены взяты из демонстрационного PRICING.md, ни один расчёт нельзя оплатить.

## Запуск на Windows или Linux

Открыть терминал в корне репозитория:

```powershell
cd mvp
node --version
npm test
npm start
```

Node.js >= 24.0.0; npm install не нужен. По умолчанию http://127.0.0.1:3000. Если порт занят: в PowerShell `$env:PORT=3001; npm start`. Не выставлять сервер в Интернет. Остановка Ctrl+C. База SQLite создаётся в памяти при каждом запуске; постоянной БД и данных клиентов нет.

## Примеры проверки (PowerShell)

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3000/api/catalog | ConvertTo-Json -Depth 8
$body = @{kind="subscription";format="M";quantity=1;periodDays=14;vase="rent";deliveryZone="inside_mkad";oldComposition="leave"} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/quote -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 8
```

Ожидаемые суммы: `totalKopecks: 860000`, `nextTotalKopecks: 610000` (8 600 и 6 100 ₽); залог 250000 коп. отдельно, `demo: true`, `payable: false`. Зона individual возвращает `pricingComplete: false`, `totalKopecks: null`. Для разового заказа не указывать periodDays/oldComposition. Для сертификата: `{"kind":"certificate","nominalKopecks":500000}`.

## Результаты проверок

На Node.js 24.24.0 пройдено 266/266 тестов: 216 комбинаций расчёта, номиналы, интервалы, отрицательные сценарии, целостность SQLite и HTTP. `npm test` повторяет полный набор. Приёмка 4.1 владельцем ещё открыта.

## Структура

- `migrations/001_catalog.sql` — схема и синтетический неизменяемый тариф demo-1.
- `src/db.js` — создание SQLite in-memory, чтение каталога.
- `src/quote.js` — строгая валидация и расчёт в integer копейках.
- `src/server.js` — HTTP API, ограничение JSON, ошибки.
- `src/main.js` — запуск loopback-сервера.
- `test/` — независимые проверки расчётов, валидации и HTTP.
- [Полное ТЗ](../docs/MVP_SPECIFICATION.md), [план](../docs/MVP_PLAN.md).

После приёмки 4.1 перейти к 4.2: синтетические заказы, снимки цены и тестовые состояния. Платёжный и notification adapters позже. Настоящая обработка данных, оплата и размещение backend требуют отдельного согласования.
