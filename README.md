# Cyber Souls (2D Co-op)

Браузерная 2D souls-like игра в киберпанк-сеттинге с коопом до 4 игроков.
Авторитетный Node.js-сервер считает бой, лут и позиции; браузер только рисует мир и отправляет ввод.

## Играть с друзьями

Канонический адрес (HTTPS, валидный Let's Encrypt-сертификат):

**https://cyber-souls.95.165.105.224.nip.io/**

Ссылка-приглашение в комнату:

**https://cyber-souls.95.165.105.224.nip.io/?room=abc123**

Как это работает:
1. Открой игру, введи ник и код комнаты (например `abc123`).
2. Нажми «Войти в район».
3. Скопируй ссылку из панели «Ко-оп» и отправь другу.
4. Друг открывает ссылку — код комнаты подставляется автоматически, остаётся ввести ник.
5. Все игроки в комнате видят друг друга, общих врагов, боссов, лут и чат.

> Если открыть игру по «голому» IP, HTTPS на этом кластере перехватывает другой
> wildcard VirtualService. Поэтому игра всегда выдаёт в приглашении канонический
> `*.nip.io`-адрес. HTTP-вариант `http://cyber-souls.95.165.105.224.nip.io/`
> тоже работает, но для приглашений используйте HTTPS.

## Что есть в игре

- **Souls-like бой**: HP, стамина, рывок/перекат с i-frames, блок (ПКМ/щит), стимпаки.
- **Кооп (WebSocket, до 4 игроков)**: общая комната, синхронизация игроков, врагов, снарядов, лута и чата.
- **Авторитетный сервер**: клиент отправляет только ввод/действия, сервер считает урон, HP, позиции и лут.
- **3 босса** с фазами и телеграфами атак (круги/линии/всплески).
- **4+ типа врагов**: уличные панки, дроны, кибер-громилы, снайперы.
- **Инвентарь/экипировка**: оружие (ближнее/дальнее), броня, импланты, расходники, иконки по типу предмета.
- **Улучшение оружия** за кредиты (серверная проверка стоимости и уровня).
- **Лут**: с врагов, из контейнеров, трофеи с боссов.
- **Терминалы (костры)**: лечат всю комнату и респавнят обычных врагов.
- **Смерть**: респавн у терминала, потеря части кредитов, «кровавое пятно» можно вернуть.
- **Прокачка**: кредиты → VIT/STR/DEX, улучшение оружия.
- **Redis-персистентность**: состояние комнат переживает рестарт пода.
- **Миникарта**, несколько зон, процедурная модель персонажа.

## Управление

- `WASD` / стрелки — движение
- `ЛКМ` / `J` — атака
- `ПКМ` — блок (щит, снижает урон и тратит стамину)
- `Shift` / `K` — рывок/перекат (i-frames)
- `E` — подобрать предмет / открыть контейнер / активировать терминал / забрать кредиты
- `I` — инвентарь и прокачка
- `1-6` — быстро экипировать предмет
- `H` — стимпак
- `R` — возродиться у терминала (после смерти)
- `Enter` — чат

## Локальный запуск

```bash
npm install
npm start
# открыть http://localhost:8080/?room=test
```

Redis для локального запуска не обязателен. Если он есть:

```bash
REDIS_URL=redis://localhost:6379 npm start
```

## Docker

```bash
docker build --network=host -t cyber-souls:v3 .
docker run --rm -p 8080:8080 cyber-souls:v3
```

## k3s + Istio: деплой

```bash
docker build --network=host -t cyber-souls:v3 .
docker save cyber-souls:v3 | sudo k3s ctr images import -

kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/redis.yaml
kubectl apply -f k8s/deployment.yaml
kubectl apply -f k8s/service.yaml
kubectl apply -f k8s/gateway.yaml

kubectl -n cyber-souls rollout status deployment/redis
kubectl -n cyber-souls rollout status deployment/cyber-souls
```

Проверка:

```bash
curl -s https://cyber-souls.95.165.105.224.nip.io/healthz
# {"ok":true,"rooms":0,"redis":true,...}
```

## Redis

В namespace `cyber-souls` развёрнуты `Deployment/redis`, `Service/redis` и PVC `redis-data`
(1 GiB, `local-path`). Приложение получает `REDIS_URL` из `k8s/deployment.yaml`.

Что сохраняется:
- `cs:rooms` — множество кодов комнат;
- `cs:room:<code>` — враги, лут, контейнеры, терминалы, призраки и последние сообщения чата.

Активные комнаты сохраняются каждые 5 секунд, а также при выходе последнего игрока.
При старте сервер восстанавливает комнаты из Redis. Пустые комнаты удаляются через 5 минут.

```bash
kubectl -n cyber-souls exec deploy/redis -- redis-cli keys 'cs:*'
kubectl -n cyber-souls exec deploy/redis -- redis-cli get cs:room:lobby
```

## TLS и маршрутизация

- Gateway `cyber-souls-gateway` слушает 80 и 443 для `cyber-souls.95.165.105.224.nip.io`.
- Сертификат Let's Encrypt выпущен через certbot (webroot: `public/`), продление — `certbot.timer`.
- Istio ищет `credentialName` в namespace ingress-гейтвея, поэтому TLS-секрет
  `cyber-souls-tls` должен лежать в `istio-system`:

```bash
kubectl -n istio-system create secret tls cyber-souls-tls \
  --cert=/etc/letsencrypt/live/cyber-souls.95.165.105.224.nip.io/fullchain.pem \
  --key=/etc/letsencrypt/live/cyber-souls.95.165.105.224.nip.io/privkey.pem \
  --dry-run=client -o yaml | kubectl apply -f -
```

- HTTP-01 challenge обслуживается приложением: каталог
  `/root/cyber-souls-game/public/.well-known` примонтирован в под через hostPath.
- Deploy-hook certbot обновляет секрет автоматически:
  `scripts/cert-renew-hook.sh` (установлен в
  `/etc/letsencrypt/renewal-hooks/deploy/cyber-souls-tls.sh`).
- Проверка продления без случайной задержки:
  `certbot renew --dry-run --no-random-sleep-on-renew`.

## Архитектура

- `server.js` — Express + `ws`, игровой тик 20 Гц, снапшоты 10 Гц, комнаты, бой, лут, чат.
- `redis-client.js` — минимальный RESP2-клиент без внешних зависимостей; при недоступности Redis игра работает in-memory.
- `public/` — статический клиент (HTML/CSS/Canvas JS).
- `k8s/` — namespace, Redis, deployment, service, Istio Gateway + VirtualService (WebSocket route).

## Примечания по мультиплееру

- Комнаты задаются query-параметром `room` (до 4 игроков).
- Сервер валидирует действия и рассчитывает состояние мира.
- При дисконнекте игрок удаляется из активных, в мире остаётся призрак (визуальный маркер).
- WebSocket: `/ws?room=<code>&name=<nick>`, проксируется Istio с таймаутом 3600 с.
