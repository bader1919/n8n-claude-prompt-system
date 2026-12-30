# n8n Workflow Files

| File | Flow |
|---|---|
| `master-template-processor.json` | Manual → `POST /api/generate` → format |
| `part1-template-fetcher.json` | Manual → `GET /api/templates/:category/:name` |
| `part2-claude-processor.json` | Webhook → `POST /api/generate` → format |

## Setup

| Step | Action |
|---|---|
| 1 | Start the API server with `ANTHROPIC_API_KEY` and `API_KEYS` set |
| 2 | Import the JSON |
| 3 | Header Auth credential **Prompt System API Key**: name `x-api-key`, value = one of `API_KEYS` |
| 4 | part2 only: Header Auth credential **Webhook Secret** (your own header + secret) |
| 5 | Change `http://n8n-claude-prompt-system:3000` if the server runs elsewhere |

## Input

```json
{
  "template_category": "business_operations",
  "template_name": "customer_support_template",
  "variables": { "company_name": "Your Company" }
}
```

Every variable in the template is required; a `400` response lists the missing ones.
