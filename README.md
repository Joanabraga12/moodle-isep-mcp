# moodle-isep-mcp

[![CI](https://github.com/Joanabraga12/moodle-isep-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Joanabraga12/moodle-isep-mcp/actions/workflows/ci.yml)

A local, **read-only** [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude answer "what do I have to hand in this week?" and keep a local copy of course materials, using the official Moodle Web Services API of ISEP (Instituto Superior de Engenharia do Porto).

> **The problem:** with 15+ courses, deadlines and slides are scattered across dozens of Moodle pages, and finding out what changed means opening each course by hand.

![Claude answering "o que tenho para entregar esta semana?" (what do I have to hand in this week?) using the prazos tool](docs/demo.gif)

## What it does

| Tool                    | What you can ask                                   | Moodle functions                                                            |
| ----------------------- | -------------------------------------------------- | --------------------------------------------------------------------------- |
| `listar_cadeiras`       | "Which courses am I enrolled in?"                  | `core_webservice_get_site_info`, `core_enrol_get_users_courses`             |
| `prazos`                | "What do I have to hand in this week?"             | `mod_assign_get_assignments`, `core_calendar_get_action_events_by_timesort` |
| `listar_materiais`      | "What slides are there in ARQCP?"                  | `core_course_get_contents`                                                  |
| `ficheiros_recentes`    | "Were new materials published in the last 7 days?" | `core_course_get_contents` (all courses, cached)                            |
| `sincronizar_ficheiros` | "Download the new ARQCP materials."                | `core_course_get_contents` + file downloads                                 |
| `listar_foruns`         | "Which forums does ESINF have?"                    | `mod_forum_get_forums_by_courses`                                           |
| `discussoes_recentes`   | "Did any teacher post an announcement this week?"  | `mod_forum_get_forum_discussions`                                           |
| `ler_discussao`         | "What was said in that thread?"                    | `mod_forum_get_discussion_posts`                                            |

Dates are shown in `Europe/Lisbon`, with plain-language countdowns ("amanhã às 23:59", "em 3 dias"). Every tool returns a short text answer plus the same data as `structuredContent`.

## Architecture

```mermaid
flowchart LR
    C["Claude Code / Claude Desktop"] -- "MCP over stdio" --> T

    subgraph S["moodle-isep-mcp (local process)"]
        T["Tools<br/>listar_cadeiras · prazos · listar_materiais<br/>ficheiros_recentes · sincronizar_ficheiros<br/>listar_foruns · discussoes_recentes · ler_discussao"]
        T --> SV["CourseService · MaterialsService · ForumService<br/>(TTL cache)"]
        T --> SY["Sync engine<br/>manifest · safe paths · atomic writes"]
        SV --> MC
        SY --> MC
        MC["MoodleClient<br/>function allowlist · token bucket<br/>retries · zod validation · redaction"]
    end

    MC -- "HTTPS POST /webservice/rest/server.php" --> M[("Moodle ISEP")]
    MC -- "HTTPS /webservice/pluginfile.php" --> M
    SY -- "writes only here" --> D[("~/MoodleISEP")]
```

Tools never talk to Moodle directly. Every request — API calls and file downloads — goes through a single `MoodleClient`, so the allowlist, rate limit and token redaction apply everywhere.

```text
src/
├── index.ts            # stdio entry point (loads .env, starts the server)
├── server.ts           # builds the tool context and registers tools
├── config.ts           # env validation with zod
├── tools/              # one MCP tool per file
├── moodle/             # client, schemas, errors, rate limiter, cache, services
├── sync/               # path sanitisation, manifest, downloader, sync engine
└── util/               # redaction, stderr logger, Lisbon dates, atomic writes
scripts/get-token.ts    # interactive token helper
test/                   # unit + MCP integration tests (fictional fixtures only)
```

## Installation

Requirements: Node.js ≥ 20.12 and an ISEP Moodle account.

```bash
git clone https://github.com/Joanabraga12/moodle-isep-mcp.git
cd moodle-isep-mcp
npm ci
cp .env.example .env
npm run get-token   # asks for your student number and password; stores only the token
npm run build
npm run test:live   # optional: checks the token against the real Moodle (read-only)
```

`npm run get-token` uses the **student number** as username (the institutional email returns `invalidlogin`). The password is read without echo, sent once to `/login/token.php` and never stored. Only `token` is written to `.env` (mode `600`); `privatetoken` is discarded.

### Configuration

| Variable                | Required | Default        | Description                           |
| ----------------------- | -------- | -------------- | ------------------------------------- |
| `MOODLE_URL`            | yes      | —              | `https://moodle.isep.ipp.pt`          |
| `MOODLE_TOKEN`          | yes      | —              | `moodle_mobile_app` service token     |
| `MOODLE_DOWNLOAD_DIR`   | no       | `~/MoodleISEP` | Sync destination                      |
| `MOODLE_RATE_LIMIT_RPS` | no       | `2`            | Max requests per second (API + files) |
| `MOODLE_CACHE_TTL_S`    | no       | `300`          | In-memory cache lifetime              |
| `MOODLE_TIMEOUT_MS`     | no       | `15000`        | Per-request timeout                   |
| `MOODLE_MAX_FILE_MB`    | no       | `200`          | Larger files are skipped and reported |

The server reads `.env` from the project folder, whatever directory the client starts it in.

### Connect to Claude Code

```bash
claude mcp add -s user moodle-isep -- node /absolute/path/to/moodle-isep-mcp/dist/index.js
```

Start a new session and ask: _"o que tenho para entregar esta semana?"_

### Connect to Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows), then restart the app:

```json
{
  "mcpServers": {
    "moodle-isep": {
      "command": "node",
      "args": ["/absolute/path/to/moodle-isep-mcp/dist/index.js"]
    }
  }
}
```

## Design decisions & trade-offs

- **Official Web Services API, not scraping.** Stable, typed JSON and the same token the Moodle mobile app uses. The cost: only functions enabled for the `moodle_mobile_app` service are available.
- **stdio transport, local only.** No port is opened and nothing is exposed to the network; the server lives and dies with the Claude client. Remote/multi-user setups are out of scope.
- **One gatekeeper (`MoodleClient`).** Allowlist, rate limiting, retries, error mapping and redaction live in one place instead of being repeated in each tool.
- **Moodle errors arrive as HTTP 200.** Every response is checked for `{exception, errorcode, message}` and mapped to typed errors (`invalidtoken` → `TokenInvalidError`). Retries happen only on network errors and 5xx, never on Moodle errors.
- **zod at the boundaries.** Tool inputs and Moodle responses are validated; unknown fields are ignored, missing required fields fail loudly.
- **Token bucket shared by API calls and downloads** (2 req/s by default), plus a 5-minute cache for site info, course list and materials. The sync never uses the cache, so it always sees fresh data.
- **Incremental, manifest-driven sync.** Keyed by `courseid:contextid:filepath:filename` (never by URL). A file is downloaded only if it is new, its `timemodified` changed, or the local copy disappeared. Files removed on Moodle are marked, never deleted.
- **Atomic writes everywhere.** Downloads stream to a temp file in the same folder and are renamed into place; the manifest is written the same way after each course. An interrupted sync never leaves half-written files, and the next run resumes.
- **Stable local paths.** Name collisions (including case-only collisions on macOS/Windows) get a deterministic `(m<moduleId>)` suffix, and existing paths are reused from the manifest, so files do not move between runs.
- **Plain-language dates computed on the Lisbon calendar**, so "amanhã" is correct across the DST change.

## Security

The server acts with the student's identity, so security is a functional requirement.

- **Read-only, enforced in code.** `MoodleClient` accepts only eight read-only `wsfunction`s; anything else throws before a request is made, and a test fails if the list changes. `tool_mobile_get_autologin_key`, every forum write function and `mod_forum_view_*` (which would log views on the user's behalf) are deliberately excluded.
- **The token never leaks.** It travels in the POST body (not the URL), is only appended to `pluginfile.php` URLs on the configured host, and `redact()` masks it — and any `token=`/`wstoken=`/`privatetoken=` parameter — in every log line, error and tool output.
- **stdout is sacred.** With stdio, stdout is the MCP channel; all logging goes to stderr, and ESLint forbids `console.log`.
- **Untrusted names.** Course, section and file names are sanitised (`..`, separators, control characters, characters invalid on macOS/Windows, reserved Windows names, length limits) and every final path is checked to stay inside `MOODLE_DOWNLOAD_DIR`.
- **Moodle content is data, not instructions.** Tool descriptions tell the model that titles and forum posts come from third parties (teachers and other students). Forum HTML is converted to plain text (no scripts, links or images survive) and long posts are truncated; download and attachment URLs are never returned to the model.
- **Repository hygiene.** `.env`, the sync folder and the manifest are git-ignored; CI runs [gitleaks](https://github.com/gitleaks/gitleaks) over the full history. Test fixtures are entirely fictional.

## Testing

```bash
npm test               # unit + MCP integration tests, no network
npm run test:coverage  # enforces ≥ 80% on src/moodle and src/sync
npm run test:live      # optional, uses your .env; never downloads, never runs in CI
```

Integration tests start the real MCP server and talk to it through an in-memory MCP client, against a fake Moodle (`test/helpers/fakeMoodle.ts`). CI runs lint, format check, typecheck, tests with coverage and build on Node 20, 22 and 24, plus gitleaks.

## Known limitations

- `prazos` cannot tell whether an assignment was already submitted (`mod_assign_get_submission_status` is not on the allowlist yet).
- Calendar data comes from _action events_ (things you must do: submit, attempt a quiz). Plain course events with no action, such as an exam date typed into the calendar, are not listed.
- Forum attachments are listed by name but not downloaded. The unread count is only meaningful if forum read-tracking is enabled in the user's Moodle preferences.
- Only `resource` and `folder` modules are downloaded; `url` modules are listed but not fetched; pages, labels, quizzes and other module types are ignored.
- The first full sync of every course can take several minutes (rate-limited to protect the ISEP server); progress notifications are sent when the client supports them.
- Local deletions are never propagated, and files removed on Moodle are kept locally (by design).
- Token lifetime is controlled by the Moodle site; when it expires, tools tell you to run `npm run get-token` again.
- No scheduled sync, no grades and no writing to Moodle (including forums).

## Roadmap

- Semantic search (RAG) over the synced folder: _"where do the slides explain the RISC-V stack?"_
- Submission status in `prazos`, once `mod_assign_get_submission_status` is confirmed available and added to the allowlist.
- Scheduled sync (e.g. hourly) with a notification for new files.

## How this was built

<!-- TODO (author): write this section yourself. -->

_To be written by the author._

## Licence

Private project, all rights reserved.
