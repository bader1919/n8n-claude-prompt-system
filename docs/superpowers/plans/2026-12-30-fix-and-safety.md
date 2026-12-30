# Fix + Safety Implementation Plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** `/api/generate` works on a fresh install, safe by default, proven by real tests.
**Tech Stack:** Node, Express, Jest, Supertest, axios.
**Spec:** docs/superpowers/specs/2026-12-30-fix-and-safety-design.md

## Global Constraints
- Default model `claude-haiku-5-5`; never send `temperature` (that model rejects non-default values)
- No new dependencies; no restructuring

## Review Focus
- Variable value containing `$&` or `{{other}}` stays literal
- Prompt containing HTML or `setTimeout(` reaches Claude unchanged
- Response with thinking blocks, or a refusal
- Missing or unknown template variables
- Empty or blank `API_KEYS`

---

### Task 1: Templates load (`core/template_manager.js`, `__tests__/template_manager.test.js`)
Produces: `templateManager.ready: Promise<void>`
- [ ] Test: fresh config dir with registry hash already matching → `getTemplate(key).content` is a string; ghost registry entry is pruned
- [ ] Fix, run tests, commit

### Task 2: Server + provider (`api_server.js`, `providers/claude_provider.js`, `core/error_handler.js`, `__tests__/api_server.test.js`)
Consumes: `ready`
- [ ] Tests on real `ApiServer`, axios stubbed: generate 200; `$&`, HTML and `setTimeout(` unchanged; missing variable → 400 with `details`; no `API_KEYS` → constructor throws; no `temperature`; refusal → error; health makes no Claude call
- [ ] Fix, run tests, commit

### Task 3: Config, scripts, workflows, docs
- [ ] `package.json` main/start/dev → `api_server.js`; `PORT`/`HOST` override; model list; prune registry; `.env.example`
- [ ] Workflows call the API server; parse check; commit

### Task 4: Verify, push, PR
- [ ] `npm test && npm run lint`; live start smoke test; push; PR
