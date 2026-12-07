# Cyber Souls (2D)

Мини-браузерная 2D souls-like игра в киберпанк-сеттинге.

## Возможности
- Топ-даун 2D мир в неоновом киберпанк-стиле
- Бои в духе souls-like: HP, энергия (stamina), уклонение, окна атаки
- Инвентарь и экипировка оружия
- Разное оружие (урон/скорость/дальность/расход энергии), лут с врагов и боссов
- Терминалы (аналог костров): отдых/сохранение точки возрождения/респавн врагов
- Несколько зон и 2 босса

## Управление
- `WASD` / стрелки — движение
- `ЛКМ` или `J` — атака
- `Shift` / `K` — рывок (уклонение)
- `E` — взаимодействие (поднять предмет / активировать терминал)
- `I` — инвентарь
- `1-5` — быстро экипировать оружие из инвентаря
- `H` — использовать стимпак

## Локальный запуск
```bash
cd public
python3 -m http.server 8080
# открыть http://localhost:8080
```

## Docker
```bash
docker build -t cyber-souls:latest .
docker run --rm -p 8080:80 cyber-souls:latest
```

## Деплой в Kubernetes (k3s + Istio)
Манифесты лежат в `k8s/`.

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/deployment.yaml
kubectl apply -f k8s/service.yaml
kubectl apply -f k8s/gateway.yaml
```

По умолчанию `VirtualService` настроен на хост:
`cyber-souls.95.165.105.224.nip.io`

После деплоя игра будет доступна по:
`http://cyber-souls.95.165.105.224.nip.io/`

> Если у вас другой IP/домен, поменяйте host в `k8s/gateway.yaml`.
