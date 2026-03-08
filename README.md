# HAR Capture Tool

Capture, analyze, and replay HTTP API traffic using Playwright and Chrome cookies.

Record HAR files from any URL, automatically extract JSON API endpoints, normalize URL patterns, sample response schemas, and replay captured API calls — all from the command line.

## Features

- **HAR Recording** — Navigate to any URL with Playwright and capture all network traffic
- **JSON API Extraction** — Automatically filter for JSON API endpoints, excluding static assets, tracking, and CDN URLs
- **URL Pattern Normalization** — Collapse dynamic path segments (UUIDs, numeric IDs, hex hashes) into named patterns
- **Schema Sampling** — Generate JSON schema descriptions from response bodies without storing actual data
- **Endpoint Registry** — File-based per-domain storage of discovered API endpoints with merge support
- **Chrome Cookie Reader** — Read cookies from Chrome's SQLite database for authenticated replay
- **HTTP Replay** — Replay captured API calls with stored headers, cookies, and timing measurement
- **CLI Interface** — Simple commands: `capture`, `replay`, `list`

## Installation

```bash
# Clone and install
git clone <repo-url>
cd har-capture-tool
npm install

# Install Playwright browsers (required for HAR recording)
npx playwright install chromium
```

## Quick Start

```bash
# Capture traffic from a website
node src/cli.mjs capture https://jsonplaceholder.typicode.com

# List discovered endpoints
node src/cli.mjs list

# List endpoints for a specific domain
node src/cli.mjs list jsonplaceholder.typicode.com

# Replay captured API calls
node src/cli.mjs replay jsonplaceholder.typicode.com

# Replay with response body output
node src/cli.mjs replay jsonplaceholder.typicode.com --show-body
```

## CLI Reference

### `capture <url>`

Navigate to a URL, record HAR traffic, extract JSON API endpoints, and store them in the registry.

```bash
node src/cli.mjs capture <url> [options]
```

| Option | Description | Default |
|--------|-------------|---------|
| `--output, -o <dir>` | Registry output directory | `./registry` |
| `--timeout, -t <ms>` | Navigation timeout in ms | `10000` |
| `--keep-har` | Keep the HAR file after processing | `false` |

**What happens during capture:**
1. Launches a headless Chromium browser via Playwright
2. Navigates to the URL and waits for network idle
3. Saves all network traffic as a HAR file
4. Parses the HAR to extract JSON API endpoints
5. Filters out static assets, tracking URLs, and CDN requests
6. Normalizes URLs into patterns (e.g., `/users/123` → `/users/:id`)
7. Samples response schemas
8. Stores everything in the registry

### `replay <domain> [filter]`

Replay stored API calls for a domain, optionally filtering by endpoint pattern.

```bash
node src/cli.mjs replay <domain> [filter] [options]
```

| Option | Description | Default |
|--------|-------------|---------|
| `--output, -o <dir>` | Registry directory | `./registry` |
| `--cookies` | Include Chrome cookies in requests | `false` |
| `--profile <name>` | Chrome profile for cookies | `Default` |
| `--show-body` | Print response body | `false` |
| `--show-headers` | Print response headers | `false` |

**Examples:**
```bash
# Replay all endpoints for a domain
node src/cli.mjs replay api.example.com

# Replay only user-related endpoints
node src/cli.mjs replay api.example.com users

# Replay with Chrome cookies for authentication
node src/cli.mjs replay api.example.com --cookies

# Replay with full output
node src/cli.mjs replay api.example.com --show-body --show-headers
```

### `list [domain]`

List registered domains and their endpoints.

```bash
node src/cli.mjs list [domain] [options]
```

| Option | Description | Default |
|--------|-------------|---------|
| `--output, -o <dir>` | Registry directory | `./registry` |
| `--verbose, -v` | Show detailed endpoint info | `false` |

**Examples:**
```bash
# List all registered domains
node src/cli.mjs list

# Show endpoints for a specific domain
node src/cli.mjs list api.example.com

# Show detailed schema information
node src/cli.mjs list api.example.com -v
```

## Architecture

```
har-capture-tool/
├── src/
│   ├── cli.mjs                  # CLI entry point
│   ├── index.mjs                # Library entry point
│   ├── commands/
│   │   ├── capture.mjs          # capture command
│   │   ├── replay.mjs           # replay command
│   │   └── list.mjs             # list command
│   └── lib/
│       ├── har-recorder.mjs     # Playwright HAR recording
│       ├── har-parser.mjs       # HAR file parsing & filtering
│       ├── url-patterns.mjs     # URL normalization (:id, :uuid, :hash)
│       ├── schema-sampler.mjs   # JSON response schema sampling
│       ├── registry.mjs         # File-based endpoint registry
│       ├── cookie-reader.mjs    # Chrome SQLite cookie reader
│       └── http-caller.mjs      # HTTP replay with fetch()
├── test/
│   ├── capture.test.mjs
│   ├── cookie-reader.test.mjs
│   ├── har-parser.test.mjs
│   ├── har-recorder.test.mjs
│   ├── http-caller.test.mjs
│   ├── integration.test.mjs
│   ├── list.test.mjs
│   ├── registry.test.mjs
│   ├── replay.test.mjs
│   ├── schema-sampler.test.mjs
│   ├── smoke.test.mjs
│   └── url-patterns.test.mjs
│   └── fixtures/
│       └── sample.har
├── registry/                    # Generated endpoint registry (per-domain JSON)
├── package.json
└── vitest.config.mjs
```

### Data Flow

```
URL → [har-recorder] → HAR file → [har-parser] → JSON endpoints
  → [url-patterns] → normalized patterns → [schema-sampler] → schemas
  → [registry] → stored endpoint configs
  → [http-caller + cookie-reader] → replayed HTTP calls
```

### Module Descriptions

| Module | Purpose |
|--------|---------|
| `har-recorder` | Uses Playwright to navigate to a URL and record all network traffic as a HAR file |
| `har-parser` | Parses HAR files, filters for JSON API endpoints, extracts headers and query params |
| `url-patterns` | Normalizes URLs by replacing dynamic segments (IDs, UUIDs, hashes) with placeholders |
| `schema-sampler` | Generates JSON schemas from response bodies; merges schemas across multiple responses |
| `registry` | File-based storage: one JSON file per domain with endpoint patterns, headers, schemas |
| `cookie-reader` | Reads Chrome's SQLite cookie database for a domain (macOS and Linux) |
| `http-caller` | Replays API calls using fetch() with stored headers and optional cookies |

### Registry Format

Each domain gets a JSON file in the registry directory:

```json
{
  "domain": "api.example.com",
  "lastUpdated": "2026-01-01T00:00:00.000Z",
  "endpoints": [
    {
      "pattern": "https://api.example.com/users/:id",
      "method": "GET",
      "exampleUrls": ["https://api.example.com/users/1"],
      "requiredHeaders": { "accept": "application/json" },
      "queryParams": ["page", "limit"],
      "responseSchema": {
        "type": "object",
        "properties": {
          "id": { "type": "number" },
          "name": { "type": "string" }
        }
      },
      "lastSeen": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

## Programmatic Usage

All modules can be imported directly:

```javascript
import { recordHar } from './src/lib/har-recorder.mjs';
import { parseHar } from './src/lib/har-parser.mjs';
import { urlToPattern, groupByPattern } from './src/lib/url-patterns.mjs';
import { sampleSchema, mergeSchemas } from './src/lib/schema-sampler.mjs';
import { loadRegistry, updateRegistry } from './src/lib/registry.mjs';
import { readCookies, getCookieHeader } from './src/lib/cookie-reader.mjs';
import { replayAll, replayEndpoint } from './src/lib/http-caller.mjs';
```

## Development

```bash
# Run all tests
npm test

# Run a specific test file
npx vitest run test/registry.test.mjs

# Run tests in watch mode
npx vitest
```

## Requirements

- Node.js >= 20.0.0
- Playwright (for HAR recording)
- better-sqlite3 (for Chrome cookie reading)

## Notes

- **Cookie encryption**: Chrome encrypts cookie values on macOS (Keychain) and Linux (GNOME keyring). The cookie reader returns the plain `value` field, which may be empty for encrypted cookies. For full authenticated replay, consider using Playwright's browser context with existing Chrome profiles.
- **URL patterns**: Dynamic segments are detected by format — numeric IDs (`/users/123` → `/users/:id`), UUIDs, and hex hashes. Static path segments are preserved as-is.
- **Registry merging**: Running capture multiple times for the same domain merges results — example URLs are deduped (capped at 3), query params are unioned, schemas are merged.

## License

MIT
