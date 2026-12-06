# oMLX context sync

[English](#english) · [Русский](#русская-версия)

**English:** [Purpose](#purpose) · [Behavior](#behavior) · [Configuration](#configuration) · [Install](#install) · [Limitations](#limitations)

**Русский:** [Цель](#цель) · [Поведение](#поведение) · [Настройка](#настройка) · [Установка](#установка) · [Ограничения](#ограничения)

---

## English

Keeps the `contextWindow` of the models configured for the oMLX provider in
line with what the local oMLX server actually serves.

### Purpose

oMLX reports each model's capacity as `max_model_len` in `GET /v1/models`.
DSH does not read that field: a configured model without an explicit
`contextWindow` falls back to the default 1,000,000 tokens, which can be far
larger than the real window (for example 300,000). This plugin checks the
listing right before each request and rewrites the provider config whenever
the values diverge, so compaction and overflow detection use the real window.

### Behavior

- **Request-time trigger, no polling daemon.** Two waterfall hooks fire for
  requests routed to the configured provider:
  - `agent/pre-step` runs before a step's call is prepared, so the very
    request that follows an oMLX change already resolves the corrected
    window — no one-request lag.
  - `llm/stream` is the catch-all for oMLX calls outside agent steps (e.g.
    compaction).
  Both triggers share one in-flight check (concurrent callers wait for it) and
  skip when a check completed within the last 2 seconds (5 after an error).
  Non-matching providers pass through untouched.
- The check fetches `GET {provider baseURL}/models`, compares the listing with
  the on-disk profile patch config (read through the config editor's
  `configuration()` view, so manual file edits are noticed even when the
  loader's in-memory state is stale), and rewrites divergent `contextWindow`
  values through `configEditor.edit` — validated, file-locked, atomic.
- A check adds roughly one localhost listing fetch plus one profile-directory
  read to the start of each matching request (single-digit milliseconds
  normally); the edit path runs only when values actually diverge.
- Updates only models already listed in the provider config and present in the
  oMLX listing with a positive-integer `max_model_len`. Never adds models,
  never touches models missing from the listing, never edits any other field.
- If the edit's internal reconcile replaced the entry (a concurrent file
  edit), the row is re-fetched and the write retried once.
- If oMLX is unreachable or the config shape is unexpected, the check logs a
  warning and the request proceeds with the current value.
- While no request is sent, nothing syncs: a changed oMLX limit becomes
  visible in DSH with the next request.
- Debug build: each check writes diagnostics to
  `/tmp/omlx-context-sync-debug.json` (stage, trigger, disk values, listings,
  changes, errors). Remove the `writeDebug` calls for a quiet build.

### Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `entryId` | `llm-pi-ai` | Profile patch row that holds the provider config |
| `providerId` | `omlx` | Provider key inside that row; also the request route filter |
| `requestTimeoutMs` | `2000` | Listing request timeout |

### Install

Requires a DSH profile whose pi-ai provider row (`llm-pi-ai`) configures the
oMLX provider (key `omlx`). Install the bundle from this repository:

- GUI: **Settings → Plugins** → install from spec:
  `github:nuoiosa/dsh-omlx-context-sync`
- Agent: `plugin_manager install_bundle target="github:nuoiosa/dsh-omlx-context-sync"`

The bundle patch inserts the plugin row with default settings
(`providerId: omlx`, `entryId: llm-pi-ai`). To use different provider or row
keys, override the row's config in your profile patch layer. Code and bundle
config changes to this plugin require an app restart to take effect.

### Limitations

- oMLX is the source of truth: a manually chosen `contextWindow` that
  differs from the server's `max_model_len` is overwritten on the next
  matching request.
- The plugin declares no Config schema, so its fields are applied
  defensively in code rather than validated at activation.
- Only the pi-ai provider plugin row is supported (the row that materializes
  `providers` entries).
- oMLX reloads the model when `max_model_len` changes; requests during the
  reload are answered with HTTP 409 by the server (not a plugin failure).

Maintainer docs: [DEVELOPMENT.md](DEVELOPMENT.md).

---

## Русская версия

Держит `contextWindow` настроенных для провайдера oMLX моделей в точности
таким, каким его отдаёт локальный сервер oMLX.

### Цель

oMLX сообщает о ёмкости каждой модели как `max_model_len` в ответе
`GET /v1/models`. DSH это поле не читает: у настроенной модели без явного
`contextWindow` по умолчанию берётся 1 000 000 токенов, что может быть
намного больше реального окна (например, 300 000). Этот плагин проверяет
список моделей прямо перед каждым запросом и переписывает конфиг провайдера,
когда значения расходятся, — так компактизация и детекция переполнения
используют реальное окно.

### Поведение

- **Триггер по запросу, без фонового демона.** Два waterfall-хука срабатывают
  для запросов, маршрутизируемых в настроенного провайдера:
  - `agent/pre-step` выполняется до подготовки вызова шага, поэтому запрос,
    который следует сразу после изменения oMLX, уже разрешает исправленное
    окно — без задержки в один запрос.
  - `llm/stream` — страховка для вызовов oMLX вне агентских шагов (например,
    компактизация).
  Оба триггера используют одну общую проверку (параллельные вызовы ждут её) и
  пропускаются, если проверка завершилась менее 2 секунд назад (менее 5 —
  после ошибки). Несовпадающие провайдеры проходят без изменений.
- Проверка запрашивает `GET {provider baseURL}/models`, сравнивает список с
  конфигом патча профиля **на диске** (через `configuration()` вида
  конфиг-редактора — ручные правки файла замечаются, даже когда состояние
  загрузчика в памяти устарело) и переписывает расходящиеся значения
  `contextWindow` через `configEditor.edit` — с валидацией, файловой
  блокировкой и атомарной записью.
- Проверка добавляет к старту каждого подходящего запроса примерно один
  localhost-запрос к списку моделей и одно чтение каталога профиля (обычно
  единицы миллисекунд); путь записи срабатывает только при реальном
  расхождении значений.
- Обновляет `contextWindow` только для моделей, уже присутствующих в конфиге
  провайдера и имеющих в списке oMLX целочисленный положительный
  `max_model_len`. Никогда не добавляет модели, не трогает модели, отсутствующие
  в списке, и не редактирует другие поля.
- Если внутренняя реконсиляция `edit()` заменила строку (одновременная правка
  файла), строка перечитывается и запись повторяется один раз.
- Если oMLX недоступен или форма конфига неожиданна — проверка логирует
  предупреждение, и запрос выполняется с текущим значением.
- Пока запросы не отправляются, синхронизации нет: изменившийся лимит oMLX
  станет видимым в DSH со следующим запросом.
- Отладочная сборка: каждая проверка пишет диагностику в
  `/tmp/omlx-context-sync-debug.json` (этап, триггер, значения с диска,
  списки, изменения, ошибки). Для «тихой» сборки уберите вызовы `writeDebug`.

### Настройка

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `entryId` | `llm-pi-ai` | Строка патча профиля, в которой лежит конфиг провайдера |
| `providerId` | `omlx` | Ключ провайдера внутри этой строки; он же фильтр маршрута запросов |
| `requestTimeoutMs` | `2000` | Таймаут запроса списка моделей |

### Установка

Нужен профиль DSH, где в строке провайдера pi-ai (`llm-pi-ai`) настроен oMLX
(ключ `omlx`). Установите бандл из этого репозитория:

- GUI: **Настройки → Плагины** → установка из спека:
  `github:nuoiosa/dsh-omlx-context-sync`
- Агент: `plugin_manager install_bundle target="github:nuoiosa/dsh-omlx-context-sync"`

Патч бандла вставляет строку плагина с настройками по умолчанию
(`providerId: omlx`, `entryId: llm-pi-ai`). Чтобы использовать другие ключи
провайдера или строки, переопределите конфиг строки в слое пользовательского
патча профиля. Изменения кода и конфига бандла вступают в силу только после
перезапуска приложения.

### Ограничения

- oMLX — источник истины: вручную выбранный `contextWindow`, отличный от
  серверного `max_model_len`, будет перезаписан на следующем подходящем
  запросе.
- Плагин не объявляет Config-схему, поэтому его поля применяются в коде
  защитно, а не валидируются при активации.
- Поддерживается только строка плагина pi-ai (строка, материализующая записи
  `providers`).
- oMLX перезагружает модель при смене `max_model_len`; запросы во время
  перезагрузки получают от сервера HTTP 409 (это не сбой плагина).

Документация для сопровождающих: [DEVELOPMENT.md](DEVELOPMENT.md).