# oMLX context sync

[![Awesome DSH Plugin](https://beancookie.github.io/awesome-dsh-plugin/badge.svg)](https://beancookie.github.io/awesome-dsh-plugin)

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
larger than the real window (for example 300,000). This plugin keeps the
profile's `contextWindow` matching the server's `max_model_len`, so compaction
and overflow detection use the real window.

### Behavior

- The check runs right before each request routed to the oMLX provider;
  nothing happens in the background. A changed oMLX limit takes effect from
  the next request.
- Only the `contextWindow` of models already listed in the provider config is
  updated. Models are never added, and no other config fields are touched.
- If oMLX is unreachable, the request proceeds with the current value.
- Reported `max_model_len` values outside the sanity range
  (default 1,024–8,000,000) are ignored — the model keeps its current window.

### Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `entryId` | `llm-pi-ai` | Profile patch row that holds the provider config |
| `providerId` | `omlx` | Provider key inside that row; also the request route filter |
| `requestTimeoutMs` | `2000` | Listing request timeout |
| `minContextWindow` | `1024` | Reported `max_model_len` below this is ignored |
| `maxContextWindow` | `8000000` | Reported `max_model_len` above this is ignored |
| `skipWindowMs` | `2000` | Skip a re-check within this many ms after a successful check |
| `errorBackoffMs` | `5000` | Longer backoff window after a failed check |
| `debug` | `false` | Write per-check diagnostics to `/tmp/omlx-context-sync-debug.json` |

### Install

Requires a DSH profile whose pi-ai provider row (`llm-pi-ai`) configures the
oMLX provider (key `omlx`). Install the bundle from this repository:

- GUI: **Settings → Plugins** → install from spec:
  `github:nuoiosa/dsh-omlx-context-sync`
- Agent: `plugin_manager install_bundle target="github:nuoiosa/dsh-omlx-context-sync"`
- npm: `plugin_manager install_bundle target="@nuoiosa/dsh-omlx-context-sync"`

Installs with default settings (`providerId: omlx`, `entryId: llm-pi-ai`); to
use different keys, override the row's config in your profile patch. Config
and code changes to this plugin take effect after an app restart.

### Limitations

- oMLX is the source of truth: a manually chosen `contextWindow` that
  differs from the server's `max_model_len` is overwritten on the next
  matching request.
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
намного больше реального окна (например, 300 000). Плагин держит
`contextWindow` в профиле в соответствии с серверным `max_model_len`, — так
компактизация и детекция переполнения используют реальное окно.

### Поведение

- Проверка выполняется прямо перед каждым запросом, уходящим к провайдеру
  oMLX; в фоне ничего не происходит. Изменившийся лимит oMLX начинает
  действовать со следующего запроса.
- Обновляется только `contextWindow` моделей, уже присутствующих в конфиге
  провайдера. Модели никогда не добавляются, другие поля конфига не
  затрагиваются.
- Если oMLX недоступен, запрос выполняется с текущим значением.
- Сообщённые значения `max_model_len` вне разумного диапазона (по умолчанию
  1 024–8 000 000) игнорируются — модель сохраняет текущее окно.

### Настройка

| Поле | По умолчанию | Значение |
| --- | --- | --- |
| `entryId` | `llm-pi-ai` | Строка патча профиля, в которой лежит конфиг провайдера |
| `providerId` | `omlx` | Ключ провайдера внутри этой строки; он же фильтр маршрута запросов |
| `requestTimeoutMs` | `2000` | Таймаут запроса списка моделей |
| `minContextWindow` | `1024` | Сообщённый `max_model_len` меньше этого — игнорируется |
| `maxContextWindow` | `8000000` | Сообщённый `max_model_len` больше этого — игнорируется |
| `skipWindowMs` | `2000` | Пропускать повторную проверку в течение этого числа мс после успешной |
| `errorBackoffMs` | `5000` | Удлинённое окно отката после неудачной проверки |
| `debug` | `false` | Писать диагностику каждой проверки в `/tmp/omlx-context-sync-debug.json` |

### Установка

Нужен профиль DSH, где в строке провайдера pi-ai (`llm-pi-ai`) настроен oMLX
(ключ `omlx`). Установите бандл из этого репозитория:

- GUI: **Настройки → Плагины** → установка из спека:
  `github:nuoiosa/dsh-omlx-context-sync`
- Агент: `plugin_manager install_bundle target="github:nuoiosa/dsh-omlx-context-sync"`
- npm: `plugin_manager install_bundle target="@nuoiosa/dsh-omlx-context-sync"`

Устанавливается с настройками по умолчанию (`providerId: omlx`, `entryId:
llm-pi-ai`); чтобы использовать другие ключи, переопределите конфиг строки в
слое пользовательского патча профиля. Изменения конфига и кода плагина
вступают в силу после перезапуска приложения.

### Ограничения

- oMLX — источник истины: вручную выбранный `contextWindow`, отличный от
  серверного `max_model_len`, будет перезаписан на следующем подходящем
  запросе.
- Поддерживается только строка плагина pi-ai (строка, материализующая записи
  `providers`).
- oMLX перезагружает модель при смене `max_model_len`; запросы во время
  перезагрузки получают от сервера HTTP 409 (это не сбой плагина).

Документация для сопровождающих: [DEVELOPMENT.md](DEVELOPMENT.md).
