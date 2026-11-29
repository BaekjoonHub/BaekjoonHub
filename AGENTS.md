# BaekjoonHub: map for agents

A Chrome extension (Manifest V3) that uploads accepted solutions from algorithm judge sites to a GitHub repository.
The sources (`scripts/`, `popup.js`, `welcome.js`) are ES modules. esbuild bundles each entry point into one IIFE file in `dist/` (`npm run build`), and `manifest.json`, `popup.html` and `welcome.html` load only those bundles and `library/`. `dist/` is not committed, so build before you load or reload the unpacked extension: without it the extension loads no script.

## Where things are

| Location | Role |
| --- | --- |
| `package.json` | The `build` script lists the nine entry points. **It is the source of truth for what gets bundled**; what a bundle contains follows from the entry's imports |
| `manifest.json` | Which bundle each site runs (one `content_scripts` entry per site) and which `library/` files load before it |
| `dist/` | Build output, one file per entry point, named after the entry (`dist/baekjoon.js`, `dist/background.js`, `dist/popup.js`, ...). Ignored by git |
| `scripts/background.js` | Service worker: solved.ac lookups, opening the welcome page after sign-in |
| `scripts/authorize.js` | The only script on github.com: finishes the OAuth callback. It imports nothing |
| `scripts/util.js`, `Github.js`, `storage.js`, `stats.js`, `upload.js`, `uploadAll.js`, `toast.js`, `enable.js`, and in `scripts/utils/`: `pathNormalize.js`, `directory.js`, `languageMigration.js`, `languageExtension.js`, `solutionVersions.js` | Shared modules that the platform bundles import. `storage.js`: chrome.storage reads and writes (token, repository, options, the `stats` object and its one-time setup). `stats.js`: the upload record cache in `stats.submission`, and in `stats.folders` the real folder of each normalized problem folder, which lets a re-upload move a problem whose level folder changed (`recordUploadInStats`, `getStatsSHAfromPath`, `getMovedFromFolder`, `updateLocalStorageStats`). `utils/directory.js`: the folder path of a solution (`buildDirectory`) and where `${language}` sits in a path template (`isLanguageInPath`, `languageSegmentIndex`). `upload.js`: uploading one solution. `uploadAll.js`: the bulk upload, its button and its progress modal |
| `scripts/<platform>/` | BOJ (`baekjoon`), Programmers (`programmers`), SWEA (`swexpertacademy`), JUNGOL (`jungol`), DOJ (`doj`) |
| `popup.html` + `popup.js`, `welcome.html` + `welcome.js` | Extension pages. Only these import `scripts/i18n.js`, `scripts/oauth2.js` and `scripts/utils/repoInput.js` |
| `scripts/baekjoon/statusrefresh.js`, `submitfilter.js` | Injected into the BOJ page's own JS world as `<script>` elements (`injectPageScript`). They are not modules and are not bundled: they ship as they are and must be listed in `web_accessible_resources` |
| `rules.json` | declarativeNetRequest rule that rewrites the `sec-fetch-*` headers of XHRs sent from BOJ pages |
| `library/` | Third-party libraries (sha1, jszip, FileSaver), loaded as classic scripts before the bundle. The modules read `sha1`, `JSZip` and `saveAs` as globals (`JSZip` and `saveAs` only in `scripts/uploadAll.js`). Do not edit |
| `tests/` | `node --test`. Not included in the release zip |

## Files in a platform folder

- `variables.js`: constants and state shared by the platform's modules. `parsing.js`: turns the page or an API response into upload data (`{ code, readme, directory, fileName, message }`) through `makeData`.
- `util.js`: code that adds icons and buttons to the site's DOM (BOJ, Programmers, SWEA). `storage.js`: platform-specific cache (BOJ, SWEA). `fetch.js` (BOJ only): `fetchBoj`, which every request to BOJ goes through; it spaces the requests and waits when BOJ blocks them.
- `uploadfunctions.js`: a thin adapter that calls the shared flow. `<platform>.js`: the entry point of the bundle. It detects an accepted submission and starts the upload.
- The shared upload flow is in `scripts/upload.js`: `uploadUnlessSame` (skips identical code), then the platform's `uploadOneSolveProblemOnGit` (the entry point passes it as the third argument), then `upload` (commit and cache record). Bulk upload is `uploadAllSolved` in `scripts/uploadAll.js`, which imports `upload.js` and is not imported by it; JUNGOL and DOJ have no bulk upload and do not import it.
- The BOJ, Programmers and SWEA copies of `uploadOneSolveProblemOnGit` share the token and repository check and the `TokenExpiredError` handling through `uploadWithSavedAuth` (`scripts/upload.js`). What a platform does on a failure (toast, console only, failure icon) stays in its own copy. JUNGOL and DOJ throw instead and do not use it.
- The upload-all button takes its icon and its confirm question from `uploadAllIcon` and `confirmUploadAll` (`scripts/uploadAll.js`). Where the button goes and how it looks stay in each platform's `insertUploadAllButton(uploadAll)`; the entry point passes its `uploadAllSolvedProblem` as `uploadAll`.
- Only SWEA commits through its own `uploadSWEA` instead of `upload` (it makes fewer API calls so that it finishes before the result dialog closes).

## Rules to keep

- **Platform to shared, never the reverse**: a shared module does not import a platform module. The platform passes what the shared flow calls: its upload function to `uploadUnlessSame`, the settings object to `uploadAllSolved`, the commit function and the token-expired handler to `uploadWithSavedAuth`. The `debug` flag that `log` reads is in `scripts/util.js`.
- **Import direction inside a platform**: entry point, then `uploadfunctions.js`, then `parsing.js`, then `util.js`, `storage.js` and `variables.js` (and BOJ's `fetch.js`). `util.js` does not import `uploadfunctions.js` (the entry point passes the function instead), which keeps the platform folders free of import cycles. The shared code has no import cycle either: `scripts/storage.js` imports only `util.js`, `utils/languageMigration.js` and `utils/directory.js` import `storage.js`, `utils/languageMigration.js` also imports `utils/directory.js`, `scripts/stats.js` imports `storage.js` and `utils/languageMigration.js`, and `utils/solutionVersions.js` imports `stats.js`.
- **Import and export form**: write each import on one line at the top of the file, with braces and a relative path that ends in `.js` (`import { a, b } from '../util.js';`, or `import './statusicons.js';` for a module that only has side effects). Write `export` only in front of a top-level `function`, `const`, `let` or `class`, one name per statement. No default export, export list, re-export or dynamic import. The tests strip exactly these forms (see below), and `tests/bundleGuards.test.js` fails on any other.
- **Import every name you use**: a name used without an import is a `ReferenceError` in the bundle only when that line runs, and the tests do not see it. `bundleGuards` checks that no module uses a top-level name of another module without importing it. Importing a name that does not exist fails the build.
- **Code that runs at import**: `scripts/storage.js` (one-time storage setup), `scripts/baekjoon/statusicons.js` and `scripts/swexpertacademy/storage.js` act when they are imported, and each entry point's top-level code starts its watcher. A bundle holds only the modules that its entry point reaches through imports, so a module that only has side effects is imported by path (`import './statusicons.js';` in `baekjoon.js`). esbuild also drops functions that a bundle never calls.
- **Same name, different implementation**: these names belong to the platform folders, and each platform that needs one defines its own copy. `uploadOneSolveProblemOnGit` and `startLoader` exist in all five. `uploadAllSolvedProblem`, `beginUpload`, `startUpload`, `markUploadedCSS` and `markUploadFailedCSS` exist in BOJ, Programmers and SWEA only. `makeData` exists in every platform except BOJ. A search by name returns several definitions, so check the folder.
- `checkEnable` (`scripts/enable.js`) also returns false once the extension context is invalidated (`chrome.runtime?.id` is empty), so a polling loader that stops on a false result needs no guard of its own. Code that touches the page or queues work before it calls `checkEnable` (JUNGOL `check`, DOJ `schedule`, SWEA `handleSolvedResult`, the re-arm timers) keeps its own guard.
- The per-platform icon code is kept separate on purpose. Programmers tracks state per attempt, BOJ and SWEA use the platform's `uploadState`, and the timeouts that count as a failure differ.
- **How the tests load the sources**: a test names the files it wants, `tests/helpers/source.js` strips the imports and the `export` keywords, and the test runs the files as scripts in one `vm` global, where it also puts stubs for everything it did not load. The tests call functions by their global names. So an imported name is looked up in that global (which is how a stub replaces it), and two files that a test loads together must not declare the same top-level `const`, `let` or `class` name: the test stops with a `SyntaxError`. The bundles do not have this limit.
- When you move or rename a file, also update the imports that name it, the `build` script in `package.json` if it is an entry point, `tests/helpers/versionHarness.js`, every test that reads that file by path, and `tests/browser/sweaReview.html`. When `manifest.json` or an extension page starts to load a new path, add it to the `zip -r` line in `.github/workflows/release.yml`.
- Make commits only through `GitHub.commitTreeItems`. Read stats again right before saving them. The source guards in `bundleGuards` check both.
- Line endings are CRLF (`core.autocrlf=true`). After an edit, confirm that `git ls-files --eol <file>` shows `w/crlf`.
- In the folder-name templates (`_defaultDir` in `scripts/*/parsing.js`, and `scripts/util.js`), the blank after `${problemId}.` is U+2005, not an ASCII space. Copy it from the file when you match the string.

## How to build and check

- `npm ci` once. The only dependency is esbuild, pinned to an exact version in `package.json` and `package-lock.json`.
- `npm run build` writes `dist/`. Run it after every source change (`npm run build -- --watch` rebuilds on each change), then load or reload the repository root as an unpacked extension (`chrome://extensions`, developer mode).
- `npm test` builds first (`pretest`) and then runs `node --test`. CI (`.github/workflows/test.yml`) runs `npm ci` and `npm test` on every pull request. `bundleGuards` reads the built `dist/`, so `node --test` on its own needs a build.
- SWEA browser regressions: `tests/browser/README.md`.
- Release: pushing a `v*` tag makes `.github/workflows/release.yml` run `npm ci` and `npm run build`, then zip only the paths named on its `zip -r` line (the manifest, the pages, `assets`, `css`, `library`, `dist` and the two page scripts) and upload the zip. `bundleGuards` reads that line and fails when a file that the manifest or a page refers to is missing from it, or when a bundled source is on it.
