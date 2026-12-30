# Design: Fix + safety

## Context
`POST /api/generate` cannot work on a fresh install, and there are security and cost holes.
Goal: generation works end to end, safe by default, proven by real tests.

```mermaid
flowchart LR
  W[n8n workflows] -->|x-api-key| A[API server] --> T[templates in memory] --> C[Claude current model]
```

## Approaches
| Option | Trade-off | Pick |
|---|---|---|
| 🚑 Unbreak only | ✅ tiny ❌ holes stay | |
| 🎯 Fix + safety | ✅ working + safe ✅ reviewable | **chosen by you** |
| 🏗️ Overhaul | ✅ most robust ❌ big diff | |

## Scope
| In ✅ | Out ❌ |
|---|---|
| bugs below, tests, docs that they touch | restructuring, CI, retries/fallback |
| | wiring OpenAI/local providers, new templates, UI |

## Changes (test first for each)
| # | Problem | Fix | File |
|---|---|---|---|
| 1 | Registry hash matches → cache never filled → every template "not found" | Always load content into memory on scan; await `ready` before serving | `core/template_manager.js`, `api_server.js` |
| 2 | Registry lists templates with no file | Prune on scan | `core/template_manager.js`, `config/template-registry.json` |
| 3 | Retired Claude models and prices | Default `claude-haiku-5-5`; update model list/prices; send `temperature` only if requested (check claude-api reference first) | `providers/claude_provider.js`, `config/llm-providers.json` |
| 4 | Health check makes a paid call every 30 s | Check configuration only; live call stays on `POST /api/providers/:provider/test` | `api_server.js` |
| 5 | `test-api-key` fallback | No `API_KEYS` → refuse to start | `api_server.js`, `.env.example` |
| 6 | Sanitizer rewrites prompt text | Stop mutating; keep type, name and length validation | `core/error_handler.js`, `providers/claude_provider.js` |
| 7 | Unescaped regex, `$` corruption, missing variables pass through | Single-pass replace with function; missing → 400 naming them | `api_server.js` (reuse `extractVariables`) |
| 8 | `npm start` / `dev` / `main` run the wrong file; `PORT`/`HOST` ignored | Point to `api_server.js`; env overrides config | `package.json`, `api_server.js` |
| 9 | Tests exercise a mock app | Supertest against real `ApiServer`, Claude call stubbed | `__tests__/api_server.test.js` |
| 10 | Workflows call Claude directly: retired model, broken JSON | Call the API server with an n8n header credential | `n8n-workflows/*.json`, `n8n-workflows/README.md` |

## n8n behaviour (my call)
| Workflow | New flow |
|---|---|
| master | Manual → `POST /api/generate` → format |
| part1 | Manual → `GET /api/templates/:category/:name` |
| part2 | Webhook (header auth) → `POST /api/generate` → format |

⚠️ part2 input changes: `{processedPrompt}` → `{template, variables}`

## Delivery
1. Save this design to `docs/superpowers/specs/2026-12-30-fix-and-safety-design.md`
2. Invoke `superpowers:writing-plans`
3. Implement on `claude/adoring-cerf-ztrzuj` → commit → push → PR

## Verification
| Check | How |
|---|---|
| Tests + lint | `npm ci && npm test && npm run lint` |
| Fresh install | start server, list templates, generate with stubbed Claude |
| Fail closed | start without `API_KEYS` → exits |
| Workflows | parse JSON; validate with n8n validator where possible (no live import) |
| Real Claude call | only if an API key is available, otherwise reported as not tested |
