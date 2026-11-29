# BaekjoonHub: map for agents

A Chrome extension (Manifest V3) that uploads accepted solutions from algorithm judge sites to a GitHub repository.
There is no bundler and there are no modules. Every script runs in the global scope, and the order in which `manifest.json` loads the files is the dependency order.

## Where things are

| Location | Role |
| --- | --- |
| `manifest.json` | The bundles (one `content_scripts` entry per site) and their order. **This file is the source of truth for the file lists** |
| `scripts/background.js` | Service worker: solved.ac lookups, opening the welcome page after sign-in |
| `scripts/util.js`, `Github.js`, `storage.js`, `upload.js`, `toast.js`, `enable.js`, `authorize.js`, `scripts/utils/*` | Shared code that every platform bundle loads |
| `scripts/<platform>/` | BOJ (`baekjoon`), Programmers (`programmers`), SWEA (`swexpertacademy`), JUNGOL (`jungol`), DOJ (`doj`) |
| `popup.html` + `popup.js`, `welcome.html` + `welcome.js` | Extension pages. Only these load `scripts/i18n.js`, `scripts/oauth2.js` and `scripts/utils/repoInput.js` |
| `scripts/baekjoon/statusrefresh.js`, `submitfilter.js` | Injected into the BOJ page's own JS world as `<script>` elements (`injectPageScript`). They are not content scripts and must be listed in `web_accessible_resources` |
| `rules.json` | declarativeNetRequest rule that rewrites the `sec-fetch-*` headers of XHRs sent from BOJ pages |
| `library/` | Third-party libraries (sha1, jszip, FileSaver). Do not edit |
| `tests/` | `node --test`. Not included in the release zip (`.ignore_release`) |

## Files in a platform folder

- `variables.js`: global constants and state. `parsing.js`: turns the page or an API response into upload data (`{ code, readme, directory, fileName, message }`) through `makeData`.
- `util.js`: code that adds icons and buttons to the site's DOM (BOJ, Programmers, SWEA). `storage.js`: platform-specific cache (BOJ, SWEA).
- `uploadfunctions.js`: a thin adapter that calls the shared flow. `<platform>.js`: the entry point. It detects an accepted submission and starts the upload.
- The shared upload flow is in `scripts/upload.js`: `uploadUnlessSame` (skips identical code), then the platform's `uploadOneSolveProblemOnGit`, then `upload` (commit and cache record). Bulk upload is `uploadAllSolved`.
- Only SWEA commits through its own `uploadSWEA` instead of `upload` (it makes fewer API calls so that it finishes before the result dialog closes).

## Rules to keep

- **Same name, different implementation**: `uploadOneSolveProblemOnGit`, `uploadAllSolvedProblem`, `beginUpload`, `startUpload`, `markUploadedCSS`, `markUploadFailedCSS`, `startLoader` and `makeData` are defined once per bundle. A bundle loads one platform only, so they never collide. A search by name returns several definitions, so check the folder.
- The per-platform icon code is kept separate on purpose. Programmers tracks state per attempt, BOJ and SWEA use the global `uploadState`, and the timeouts that count as a failure differ.
- If two files in one bundle declare the same top-level `const`, `let` or `class` name, the later file does not run at all. `tests/bundleGuards.test.js` checks this for every bundle.
- When you move or rename a file, also update `manifest.json`, `tests/bundleGuards.test.js`, `tests/helpers/versionHarness.js` and every test that reads that file by path. The tests load files by path with `vm` and call functions by their global names.
- Make commits only through `GitHub.commitTreeItems`. Read stats again right before saving them. The source guards in `bundleGuards` check both.
- Line endings are CRLF (`core.autocrlf=true`). After an edit, confirm that `git ls-files --eol <file>` shows `w/crlf`.
- In the folder-name templates (`_defaultDir` in `scripts/*/parsing.js`, and `scripts/util.js`), the blank after `${problemId}.` is U+2005, not an ASCII space. Copy it from the file when you match the string.

## How to check

- `npm test` (no dependencies to install). CI (`.github/workflows/test.yml`) runs the same command on every pull request.
- SWEA browser regressions: `tests/browser/README.md`.
- Release: pushing a `v*` tag makes `.github/workflows/release.yml` zip everything except the paths listed in `.gitignore` and `.ignore_release`, and upload it.
