+# Q&A — relay deep-dive journal

> Накопичений Q&A по фазах `ROADMAP.md`. Питання — від Claude (mentor), мої
> відповіді — як я пройшов, синтез — те, що залишилось у голові ПІСЛЯ
> challenge'у. Не «копія підручника», а маршрут моїх власних помилок і фіксів.
>
> Як користуватись: перед інтервʼю / новою фазою — пройти «Перевір себе»
> в кінці кожного Q. Якщо галочка не ставиться своїми словами — повертатись
> до синтезу.

## Зміст
- [Фаза 0 — Каркас + ментальна модель Node](#фаза-0--каркас--ментальна-модель-node)
  - [Q1: Анатомія Node.js — шари, кордони, маршрут `fs.readFile`](#q1-анатомія-nodejs--шари-кордони-маршрут-fsreadfile)
  - [Q2: `fs.readFile` vs `net.createServer` — який механізм libuv?](#q2-fsreadfile-vs-netcreateserver--який-механізм-libuv)

---

## Фаза 0 — Каркас + ментальна модель Node

### Q1: Анатомія Node.js — шари, кордони, маршрут `fs.readFile`

**Питання:** Намалюй анатомію Node на памʼять. Які компоненти всередині, де
кордони, і що технічно відбувається при `fs.readFile('a.txt', cb)`?

**Моя відповідь (фінал):**
- Шари: V8, C++ core, libuv.
- `require` — JS-функція, яку Node інʼєктить у кожен модуль.
- `fs` — гібрид JS + native: JS-обгортка валідує аргументи й кличе нативний binding.
- Дві межі: JS↔native (через binding); native↔OS (через syscall).

**Чого я не побачив одразу (пастки):**

1. **Я сказав «3 шари» — забув про JS-частину Node core.** У репо Node є
   директорія `lib/`, де `fs.js`, `net.js`, `stream.js` тощо. Це **чистий
   JavaScript**, написаний командою Node. Він живе **між** моїм кодом і C++
   bindings: валідує аргументи, нормалізує path/options, і тільки потім кличе
   binding. Шарів — **4**, не 3.
2. **Я сказав «логічна межа JS↔C++» — без конкретики.** Ця межа має конкретну
   реалізацію — **bindings**: C++ функції в `src/*.cc` (`node_file.cc`,
   `tcp_wrap.cc` тощо), які V8 експонує в JS через `process.binding()` /
   `internalBinding()` (внутрішні) або **N-API** (для зовнішніх native-модулів).
   Без bindings V8 нічого не знає про файли чи сокети — V8 знає тільки JS.
3. **Я не пройшов шлях `fs.readFile` від виклику до callback'у** — а саме він
   робить картинку живою. Окремо нижче.

**Синтез: 4 шари Node**

```
┌─────────────────────────────────────────┐
│ Твій JS-код                             │  ← fs.readFile('a.txt', cb)
├─────────────────────────────────────────┤
│ Node JS lib (lib/*.js)                  │  ← валідація, нормалізація args
│   lib/fs.js, lib/net.js, lib/stream.js  │
├─────────────────────────────────────────┤
│ C++ bindings (src/*.cc)                 │  ← міст JS ↔ native
│   node_file.cc, tcp_wrap.cc, ...        │     (process.binding / N-API)
├─────────────────────────────────────────┤
│  V8        │  libuv     │  інші libs    │  ← двигуни
│ (JS run)   │ (loop+IO)  │ OpenSSL, zlib,│
│            │            │ c-ares, llhttp│
├─────────────────────────────────────────┤
│ OS: syscalls, epoll/kqueue, threads     │  ← ядро
└─────────────────────────────────────────┘
```

**Маршрут виклику `fs.readFile('a.txt', cb)`** (туди):

1. JS-код кличе `fs.readFile(...)`.
2. **lib/fs.js** валідує аргументи (path, options, callback), нормалізує.
3. Кличе binding: `binding('fs').read(...)` / `FSReqCallback`.
4. **C++ binding** (`src/node_file.cc`) пакує request у `uv_fs_t` структуру.
5. Викликає `uv_fs_read(...)` — libuv кладе job у **thread pool**
   (4 потоки за замовчуванням, env `UV_THREADPOOL_SIZE`).
6. Один з воркер-потоків викликає **блокуючий** `pread()` syscall.
   Ядро ОС читає байти з диска. Потік на цей час спить у syscall —
   але це **не** головний потік event loop, тому твій JS живе далі.

**Маршрут callback'у назад** (те, що я пропустив):

7. Syscall повертається у воркер-потік. Потік кладе результат у
   **completion queue** event loop.
8. Головний потік event loop, у фазі **`poll`** наступної ітерації, бачить
   готову задачу й бере її з черги.
9. libuv кличе C++ callback (той, що binding виставив на цей request).
10. C++ callback заходить у V8 через `MakeCallback()` і запускає **твій JS
    `cb(err, data)`** у JS-runtime.

**Хто саме читає байти:** ядро ОС, через `pread` syscall, який ініціював
воркер-потік libuv. V8 у читанні не бере участі — він тільки запустив
ланцюг і виконає callback наприкінці.

**Перевір себе (Q1):**
- [ ] Можу намалювати 4 шари Node без підказки.
- [ ] Знаю, що bindings — це конкретний C++ код у `src/*.cc`,
      а не «абстрактна межа».
- [ ] Можу пройти маршрут `fs.readFile` туди (1–6) і назад (7–10) усно.
- [ ] Розумію, що JS-частина Node core (`lib/*.js`) існує і чому вона потрібна
      (валідація + Node API над низькорівневим binding).

---

### Q2: `fs.readFile` vs `net.createServer` — той самий механізм libuv чи різні?

**Питання (пастка):** Обидва — async, обидва через libuv. Це **той самий**
механізм чи **різні**? Якщо різні — який саме для кожного, і **чому**?

**Моя відповідь:**
> «Припускаю — різні. Думаю, async досягається через окремі потоки,
> а не через неблокуючі операції.»

**Що було не так:** «різні» — правильно. Узагальнення «async = окремі потоки»
— **неправильно для `net`**. Для сокетів усе навпаки: жодних потоків на
зʼєднання, async тримається на **non-blocking syscalls + kernel notification**.

**Правильна картинка:**

```
                ОДИН ПОТІК EVENT LOOP
                        │
        ┌───────────────┴────────────────┐
        │                                │
   fs / dns.lookup /                net (TCP/UDP) /
   crypto.pbkdf2 / zlib             pipes / timers / signals
        │                                │
   THREAD POOL libuv                EVENT LOOP poll-фаза
   (4 потоки default)               epoll_wait / kevent / IOCP
        │                                │
   блокуючий syscall                ядро сигналить
   у воркер-потоці                  «fd готовий»
        │                                │
        └──────► completion queue ◄──────┘
                        │
                  JS callback у V8
```

**Таблиця — що куди йде:**

| Операція                     | Механізм libuv               | Що під капотом OS              |
|------------------------------|------------------------------|---------------------------------|
| `fs.*`                       | **Thread pool**              | Блокуючий `pread`/`pwrite`      |
| `net` (TCP/UDP)              | **Event loop + kernel**      | `epoll`/`kqueue`/IOCP           |
| `dns.lookup`                 | **Thread pool**              | Блокуючий `getaddrinfo`         |
| `dns.resolve4` / `resolve*`  | **Event loop** (c-ares)      | Non-blocking UDP/TCP DNS        |
| `crypto.pbkdf2` / `scrypt`   | **Thread pool**              | CPU-bound                       |
| `zlib`                       | **Thread pool**              | CPU-bound                       |
| Timers, signals, pipes       | **Event loop**               | `timerfd` / `signalfd` / pipes  |
| HTTP-клієнт (через DNS)      | **Pool через `dns.lookup`** + event loop | Спершу пул для DNS, потім epoll |

**Чому така асиметрія (це і є відповідь на «чому Node добрий на I/O»):**

- **Файли через пул, бо немає портативного async API.** Linux `aio_*` обмежений
  (працює тільки на O_DIRECT, не всі ФС, баги). `io_uring` зʼявився відносно
  недавно і ще не є default. Тому libuv **імітує** async — кладе блокуючий
  syscall у потік, потоки треба, бо `pread` блокує той потік, що його кличе.
- **Сокети без пулу, бо ОС дають справжній async.** Ставиш fd у non-blocking
  (`O_NONBLOCK`), реєструєш у `epoll`/`kqueue`, один потік (event loop) одним
  системним викликом `epoll_wait()` опитує **тисячі fd**. Ядро повертає
  список тих, що готові — ти їх обслуговуєш по черзі. Жодних потоків
  на зʼєднання.

**Чому це КЛЮЧОВО для проекту relay (Phase 1+):**

- Один процес Node тримає **тисячі WebSocket-зʼєднань**, бо вони — це fd у
  `epoll`, не потоки. «Node scales for I/O» = саме це.
- 100 паралельних `fs.readFile` → 4 виконуються, **96 чекають у черзі**
  пулу. Не «Node повільний», а «пул вузький». Підняти: `UV_THREADPOOL_SIZE=128`.
- `crypto.pbkdf2(cb)` блокує **той самий пул**, що `fs`. Багато bcrypt-ів
  паралельно → твої upload'и стоять у черзі. Для CPU-важких — окремий процес
  або `worker_threads`, не лиш callback.
- **Пастка інтервʼю:** `http.get(url)` під капотом кличе `dns.lookup`, який
  іде в **thread pool**. Якщо твій HTTP-клієнт раптом тормозить — підозра
  не на мережу, а на вичерпаний пул через DNS. Лікується `dns.resolve4` або
  `lookup`-кешем.

**Перевір себе (Q2):**
- [ ] Можу пояснити, чому `fs` через потоки, а `net` без потоків — **двома
      причинами на рівні ОС**, не «бо так зробили».
- [ ] Знаю default `UV_THREADPOOL_SIZE = 4` і як його змінити.
- [ ] Можу назвати 4 операції в пул і 4 в event loop — на памʼять.
- [ ] Розумію `dns.lookup` ≠ `dns.resolve*` і чому це інтервʼю-trap.
- [ ] Можу повʼязати це з relay: чому один процес тримає тисячі WS, а 100
      паралельних `fs` стоять у черзі.

**Що відкрите → Q3:** закрите нижче.

---

### Q3: CJS vs ESM — фундаментальні відмінності

**Питання:** Назви **чотири** відмінності на рівні семантики runtime
(не «синтаксис різний»).

**Моя відповідь:** дав 3 з 4 (sync/async, static/dynamic, фази ініціалізації).
Не назвав найфундаментальнішу — **live bindings**.

#### 1. Завантаження: sync vs async

- **CJS:** `require()` — синхронна функція. Читає файл, парсить, виконує —
  все в одному виклику, блокуючи.
- **ESM:** loader асинхронний (resolve → fetch → parse → instantiate → evaluate).
- **Наслідок:** ESM дозволяє **top-level await** (`const x = await fetch(...)`
  прямо на верхньому рівні). У CJS неможливо — `require` не вміє чекати.

#### 2. Статичність vs динамічність

- **CJS:** `require` — звичайна функція. Можна умовно, з обчислюваним шляхом:
  ```js
  if (devMode) require('./debug');
  const t = require(`./locales/${lang}`);
  ```
- **ESM:** `import` — декларація. Парситься статично, ДО виконання коду:
  ```js
  if (devMode) import './debug';        // SyntaxError — only at top level
  if (devMode) await import('./debug.js'); // динамічно — окремий синтаксис, Promise
  ```
- **Наслідок:** парсер ESM знає **весь граф залежностей до виконання** →
  можливий **tree-shaking** (бандлер бачить, що не використовується, викидає).
  У CJS неможливий у принципі — `require` динамічний.

#### 3. Фази ініціалізації

- **CJS:** одна фаза — `require()` синхронно читає й одразу виконує.
- **ESM:** три фази:
  1. **Parse** — синтаксис, побудова Module Record.
  2. **Instantiate / Link** — обхід графа, **резервація bindings** (комірки
     для імен), сполучення `import`↔`export`. Жодного коду ще не виконано.
  3. **Evaluate** — виконання тіл у топологічному порядку.
- **Наслідок:** ESM граціозно обробляє **циклічні залежності** — bindings
  уже існують у фазі 2, навіть якщо значень ще нема; цикл виконується,
  bindings заповнюються по ходу.

#### 4. Live bindings vs value copies — НАЙВАЖЛИВІШЕ

- **CJS:** експорти — **снапшоти значень**. `module.exports = { x }` копіює
  значення `x` у момент присвоєння. Зміна локального `x` у модулі НЕ
  доходить до споживача.
- **ESM:** експорти — **живі прив'язки (references)**. Імпорт завжди читає
  поточне значення експортованого binding'а.

**Тест-кейс:**

`counter.mjs`:
```js
export let count = 0;
export function inc() { count++; }
```

`app.mjs`:
```js
import { count, inc } from './counter.mjs';
console.log(count);  // 0
inc();
console.log(count);  // 1   ← LIVE binding
```

CJS-варіант (навіть **без** деструктуризації):
```js
const m = require('./counter.cjs');
console.log(m.count);  // 0
m.inc();
console.log(m.count);  // 0   ← snapshot
```

Чому: `module.exports = { count, inc }` — звичайний обʼєктний літерал,
зберігає **значення** `count` у момент присвоєння. Щоб симулювати в CJS —
треба getter руками:
```js
module.exports = {
  get count() { return count; },  // тепер кожне читання — свіже
  inc,
};
```
ESM робить такий getter автоматично — компілятор перетворює `export let`
на еквівалент.

**Перевір себе (Q3):**
- [ ] Можу назвати 4 відмінності без плутанини з «синтаксис».
- [ ] Можу пояснити, чому tree-shaking працює тільки в ESM.
- [ ] Можу передбачити вивід `count` в обох варіантах і пояснити **чому**.
- [ ] Розумію, чому ESM = 3 фази, CJS = 1.

---

### Q3a: Що означає `"module": "NodeNext"` у tsconfig?

**Питання:** Що TS компілятор робить інакше з NodeNext проти `CommonJS` /
`ESNext` / `ES2022`?

**Моя відповідь:** TS поводиться як Node 18+: дивиться на `package.json`
`"type"`, на `.mts`/`.cts` розширення, вимагає явні `.js` у імпортах,
зберігає ESM-синтаксис там, де модуль є ESM, генерує `require` для CJS.

**Уточнення:**

NodeNext — це **вибір моделі резолва** (виходи буквально працюють у Node),
а не стилістичний прапор.

| Опція         | Що робить                                                                |
|---------------|--------------------------------------------------------------------------|
| `"CommonJS"`  | Все в CJS `require`/`module.exports`, незалежно від `.ts`/`.mts`.        |
| `"ESNext"`    | Залишає `import/export` як є. Резолвом займається **бандлер**. Для Node прямо НЕ підходить (Node вимагає `.js` у шляхах). |
| `"NodeNext"`  | **Node ESM-резолв:** дивиться `"type"` у `package.json`, поважає `"exports"` map з умовами `"import"`/`"require"`, вимагає `.js`, підтримує `.mts`/`.cts`. |
| `"Node16"`    | Те саме, що NodeNext, тільки зафіксоване під Node 16. У нас Node 22 — беремо NodeNext. |

**Що це дає у relay:**
1. `import { Foo } from './foo.js'` — обовʼязково з `.js` навіть у `.ts`-файлі
   (бо компілюється в `.js`, Node бачить саме `.js`).
2. Якщо пакет має `"exports": { ".": { "import": "...", "require": "..." } }`,
   TS зрозуміє обидва варіанти й вибере правильний.
3. Можна свідомо змішувати `.mts` (ESM) + `.cts` (CJS) в одному пакеті
   (напр. скрипт-міграцію залишити CJS).

**Чого НЕ робить:** не бандлить, не tree-shake'ає сам — це справа бандлера/Node.
TS лише вибирає модель резолва.

**Перевір себе (Q3a):**
- [ ] Знаю, чим NodeNext відрізняється від ESNext.
- [ ] Памʼятаю: у NodeNext `import` потребує `.js`-розширення.
- [ ] Розумію, чому `ESNext` — це для бандлерів, а не для Node напряму.

---

### Q3b: `__dirname` / `__filename` у ESM — як отримати?

**Питання:** У ESM немає `__dirname`/`__filename`. Як отримати їх у нашому
коді (напр. віддати статику з `./public`)?

**Моя відповідь:** «не знаю».

**Пояснення:**

У CJS `__dirname` і `__filename` — **модульні змінні**, які Node інʼєктить
у CJS-обгортку: `(function (exports, require, module, __filename, __dirname) { ... })`.
У ESM такої обгортки немає — натомість є стандартний обʼєкт **`import.meta`**.

**Класичний спосіб (працює скрізь, Node 12+):**
```js
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
```
`import.meta.url` — стандартизований ESM API, повертає URL модуля
(`file:///Users/.../foo.js`). `fileURLToPath` конвертує в OS-шлях.

**Сучасний спосіб (Node 20.11+ / 21.2+; у нас Node 22):**
```js
const __filename = import.meta.filename;
const __dirname  = import.meta.dirname;
```
В relay використовуємо саме цей — без `node:url`/`node:path`.

**Чому так у стандарті:** `import.meta.url` портативний між runtime'ами
(Node, Deno, Bun, браузер). `__dirname` — Node-only legacy.

**Перевір себе (Q3b):**
- [ ] Знаю, що `import.meta.url` — стандартне ESM-API.
- [ ] Памʼятаю `import.meta.dirname` як коротку форму в Node 22.

---

### Q3c: Cross-import CJS ↔ ESM

**Питання:** Чи можна `require()` ESM-пакет з CJS? Імпортувати CJS-пакет з ESM?

**Моя відповідь:** «треба пояснити».

#### A. `require('esm-only-pkg')` з CJS — історично **НІ**

```js
// app.cjs
const lodash = require('lodash-es');  // ERR_REQUIRE_ESM
```

Чому: ESM завантажується **асинхронно** (parse → instantiate → evaluate),
а `require()` — **синхронна** функція. Не можна повернути результат, що
ще не готовий.

**Workaround — динамічний `import()` (повертає Promise):**
```js
// app.cjs
(async () => {
  const { default: _ } = await import('lodash-es');
  console.log(_.sum([1, 2, 3]));
})();
```

**Сучасний стан (Node 22):** є експериментальний `--experimental-require-module`,
а з **Node 22.12+ він enabled by default** для ESM-модулів **без**
top-level await. Тобто `require('esm-pkg')` тепер у багатьох випадках працює
прямо. Покладатись у продакшні поки ризиковано — частина екосистеми ще
думає, що опція off.

#### B. `import x from 'cjs-pkg'` з ESM — **ТАК**

```js
// app.mjs
import express from 'express';            // express — CJS, працює
import { Router } from 'express';         // часто теж — див. нижче
```

Як це працює — interop layer Node:
1. Завантажує CJS-модуль синхронно (OK з боку ESM, бо ESM-фази async).
2. `module.exports` стає **default-експортом** ESM.
3. Для **named imports** Node парсить CJS через **`cjs-module-lexer`**
   (статичний аналізатор), знаходить патерни типу
   `module.exports = { a, b, c }` або `exports.a = ...; exports.b = ...`
   і виставляє їх як named.

**Пастка:** якщо CJS робить динамічно (`module.exports[key] = ...` у циклі),
lexer не побачить — named imports не спрацюють. Тоді:
```js
import expressPkg from 'express';
const { Router } = expressPkg;            // деструктуризація з default
```

#### Підсумок асиметрії

```
   ESM ──> CJS   :  ✅ через default + lexer для named
   CJS ──> ESM   :  ⚠️  тільки через await import()  (або новий require(esm))
```

Чому асиметрія: ESM-loader async за дизайном і може дочекатись CJS (CJS sync).
CJS-loader sync і не може дочекатись ESM (ESM async). Технічна неможливість,
не примха.

**Перевір себе (Q3c):**
- [ ] Знаю, чому не можна напряму `require()` ESM (sync vs async).
- [ ] Знаю workaround — `await import()` у CJS.
- [ ] Знаю, що ESM → CJS працює через interop + `cjs-module-lexer` для named.

---

**Що відкрите → Phase 0 scaffold:** monorepo (npm workspaces), tsconfig
NodeNext, ESLint flat, tsx, `measure()` хелпер на `process.hrtime.bigint()`,
структура `packages/server`, `packages/client`, `packages/shared`. Це
«інструментальна» частина — Claude пише, я ревʼюю PR-style.

---
