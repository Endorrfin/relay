# relay

Real-time messaging service як **полігон для глибокого розуміння Node.js**.
Не продукт. Кожна фаза — модуль deep-dive curriculum, кожне рішення (raw `net`,
Redis/Rabbit, без ORM) — свідоме, з причиною.

- **Карта фаз:** [`ROADMAP.md`](./ROADMAP.md)
- **Журнал Q&A:** [`Q&A.md`](./Q&A.md)
- **Як з цим репо працювати mentor-моду:** [`CLAUDE.md`](./CLAUDE.md)

## Stack

- Node 22 (`.nvmrc`), TypeScript, ESM (`"type":"module"`)
- TS config: `module: NodeNext`, `moduleResolution: NodeNext`, strict
- Runner: `tsx` (без окремого build-кроку до фази 7)
- Lint: ESLint 9 flat config + `@typescript-eslint`
- Monorepo: npm workspaces, скоуп `@relay/*`

## Layout

```
packages/
  server/     — Node-сторона. Phase 1+ — `net.Server` руками
  client/     — статичний HTML/CSS/JS. Browser-native ESM, без бандлера
  shared/     — типи і утиліти (measure(), message types)
```

## Quick start

```bash
nvm use                 # Node 22.17.0
npm install
npm run check:runtime   # друкує process.versions (V8 + libuv + ...)
npm run dev:server      # tsx watch
npm run typecheck       # tsc -b (project references)
npm run lint
```

## Why this stack

| Рішення | Причина |
|---------|---------|
| npm workspaces (не pnpm) | vanilla flat `node_modules` — частина того, що вивчаємо (M6 resolve) |
| tsx, без build до phase 7 | мінімум магії між кодом і Node; build-step буде, коли стане потрібен |
| `verbatimModuleSyntax: true` | TS не «допомагає» з імпортами — те, що пишеш, те Node бачить |
| Client без бандлера | Phase 1 — віддача статики з `net` руками; бандлер ховає саме це |
| Без ORM | сирий SQL через `node-postgres` — щоб бачити параметризацію й N+1 |
