# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-11-17

Read-only access to course forums.

### Added

- `listar_foruns`: forums of each course (announcements and general), with type and number of discussions.
- `discussoes_recentes`: discussions with activity in the last N days, newest first, with author, reply count and a plain-text excerpt. Without a course it scans only announcement forums (faster); with a course it scans all its forums.
- `ler_discussao`: the posts of a discussion as plain text, oldest first, with attachment names (never URLs).
- HTML-to-text conversion for forum content (scripts, styles, links and images removed; entities decoded).
- `mod_forum_get_forums_by_courses`, `mod_forum_get_forum_discussions` and `mod_forum_get_discussion_posts` added to the allowlist after confirming them in `core_webservice_get_site_info`. Forum write functions and `mod_forum_view_*` remain blocked.

## [0.1.0] - 2026-11-17

First version: a local, read-only MCP server for ISEP's Moodle.

### Added

- `listar_cadeiras`: lists the visible courses the user is enrolled in.
- `prazos`: upcoming assignment due dates, cut-off dates and calendar action events, deduplicated, sorted and shown in `Europe/Lisbon` with a plain-language countdown.
- `listar_materiais`: a course's sections, modules and files (name, size, date); external links are listed.
- `ficheiros_recentes`: files added or changed in the last N days across all courses, grouped by course, reusing the materials cache.
- `sincronizar_ficheiros`: incremental, manifest-driven download of `resource` and `folder` files to a local folder, with `dry_run`, atomic writes, size limit, removed-file marking and progress notifications.
- Course matching by id, short name (with or without the code) or part of the name, ignoring case and accents; ambiguous and unknown names list candidates.
- `MoodleClient` with a five-function allowlist, token in the POST body, typed errors for Moodle's HTTP 200 error payloads, retries with exponential backoff on network errors and 5xx only, zod response validation, a shared token-bucket rate limiter and a TTL cache.
- Token redaction applied to logs, errors and tool output; logging to stderr only.
- Path sanitisation for untrusted course, section and file names, with containment checks.
- `npm run get-token`: interactive token helper that stores only the token.
- Unit and MCP integration tests with fictional fixtures, an optional live smoke test, and CI (lint, format, typecheck, coverage ≥ 80% on `src/moodle` and `src/sync`, build on Node 20/22/24, gitleaks over the full history).

### Fixed

- `.json` course materials were rejected as Moodle errors because they are served with `content-type: application/json`; only bodies that are real Moodle error payloads are now treated as errors.

[0.2.0]: https://github.com/Joanabraga12/moodle-isep-mcp/releases/tag/v0.2.0
[0.1.0]: https://github.com/Joanabraga12/moodle-isep-mcp/releases/tag/v0.1.0
