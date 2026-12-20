# Seasonal Bouquets — локальный MVP

**Шаг 4.2:** серверный каталог, расчёт демонстрационной цены и синтетические заказы с постоянным хранением. Node.js 24.x, SQLite, без зависимостей и внешних интеграций. Код запускает локальный API по адресу 127.0.0.1; GitHub Pages не выполняет Node.js. Публичная страница остаётся прежней.

**Важно:** это тестовое ядро. Реальных заказов, персональных данных, банковских реквизитов, платежей и Telegram-сообщений нет. Цены взяты из демонстрационного PRICING.md, ни один расчёт нельзя оплатить.

## Запуск на Windows или Linux

Открыть терминал в корне репозитория:

```powershell
cd mvp
node --version
npm test
npm start
```

Node.js >= 24.0.0; npm install не нужен. По умолчанию http://127.0.0.1:3000. Если порт занят: в PowerShell `$env:PORT=3001; npm start`. Не выставлять сервер в Интернет. Остановка Ctrl+C. Тестовая база создаётся вне репозитория: `~/.seasonal-bouquets-demo/stage42.sqlite` (Windows: `$HOME\.seasonal-bouquets-demo\stage42.sqlite`). Заказы сохраняются между запусками. Для чистого сеанса в памяти: `$env:DEMO_STORAGE='memory'; npm start` (Linux: `DEMO_STORAGE=memory npm start`). Для возврата в файловый режим установите DEMO_STORAGE=file. Никогда не вводить реальные данные. Чтобы сбросить только эту демонстрационную историю, остановить сервер и удалить выделенный файл stage42.sqlite; это необратимо удалит синтетические заказы.

## Примеры проверки (PowerShell)

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3000/api/catalog | ConvertTo-Json -Depth 8
$body = @{kind="subscription";format="M";quantity=1;periodDays=14;vase="rent";deliveryZone="inside_mkad";oldComposition="leave"} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/quote -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 8
```

Ожидаемые суммы: `totalKopecks: 860000`, `nextTotalKopecks: 610000` (8 600 и 6 100 ₽); залог 250000 коп. отдельно, `demo: true`, `payable: false`. Зона individual возвращает `pricingComplete: false`, `totalKopecks: null`. Для разового заказа не указывать periodDays/oldComposition. Для сертификата: `{"kind":"certificate","nominalKopecks":500000}`.

## Проверка заказа (PowerShell)

В новом терминале при запущенном сервере:

```powershell
$base = "http://127.0.0.1:3000"
Invoke-RestMethod "$base/api/test/locations"
$key = [guid]::NewGuid().ToString()
$selection = @{kind="subscription"; format="M"; quantity=1; periodDays=14; vase="rent"; deliveryZone="inside_mkad"}
$body = @{selection=$selection; locationCode="demo_cafe"} | ConvertTo-Json -Depth 8
$headers = @{"Idempotency-Key"=$key}
$created = Invoke-RestMethod -Method Post -Uri "$base/api/test/orders" -ContentType "application/json" -Headers $headers -Body $body
$created.order | ConvertTo-Json -Depth 10
$replay = Invoke-RestMethod -Method Post -Uri "$base/api/test/orders" -ContentType "application/json" -Headers $headers -Body $body
$replay.replay
$replay.order.id -eq $created.order.id
$access = @{Authorization=("Bearer " + $created.accessToken)}
$id = $created.order.id
Invoke-RestMethod "$base/api/test/orders/$id" -Headers $access | ConvertTo-Json -Depth 10
Invoke-RestMethod -Method Post -Uri "$base/api/test/orders/$id/transition" -Headers $access -ContentType "application/json" -Body '{"action":"confirm"}' | ConvertTo-Json -Depth 10
```

Ожидается: первый заказ `awaiting_confirmation`, 8 600 ₽, повтор возвращает тот же id, `replay=true`. Тестовое подтверждение → `awaiting_payment`, но `payable=false`. При повторном запуске сервера в режиме file прежние id и токен действуют; для отмены action=cancel. Ключ и токен являются временными локальными credentials, не публиковать их. [Подробный контракт и ограничения](../docs/MVP_ORDERS.md).

## Результаты проверок

На Node.js 24.24.0 пройдено 322/322 тестов (266 прежних + 56 новых: 43 проверки заказов/БД, 12 HTTP-проверок, 1 запуск/перезапуск с сохранением базы). Проверено в Linux; инструкция Windows не запускалась на отдельном Windows-устройстве. `npm test` повторяет полный набор. Приёмка 4.2 владельцем открыта.

## Структура

- `migrations/001_catalog.sql` — схема и синтетический неизменяемый тариф demo-1.
- `migrations/002_orders.sql` — тестовые точки, заказы, позиции и события, ограничения снимков и переходов.
- `src/db.js` — запуск SQLite in-memory либо выделенной тестовой БД, миграции, чтение каталога.
- `src/orders.js` — домен синтетических заказов, идемпотентность, чтение и допустимые переходы.
- `src/quote.js` — строгая валидация и расчёт в integer копейках.
- `src/server.js` — HTTP API, ограничение JSON, ошибки.
- `src/main.js` — запуск loopback-сервера.
- `test/` — независимые проверки расчётов, валидации и HTTP.
- [Полное ТЗ](../docs/MVP_SPECIFICATION.md), [план](../docs/MVP_PLAN.md).

После приёмки 4.2 перейти к 4.3: подписки, графики, операторская панель и авторизация. Платёжный и notification adapters позже. Настоящая обработка данных, оплата и размещение backend требуют отдельного согласования.
