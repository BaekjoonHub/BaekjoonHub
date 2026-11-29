# BaekjoonHub — 에이전트용 지도

알고리즘 사이트에서 맞은 풀이를 GitHub 저장소에 자동으로 올리는 Chrome 확장(Manifest V3)이다.
번들러도 모듈도 없다. 모든 스크립트는 전역 스코프에서 돌고, `manifest.json` 이 싣는 순서가 곧 의존 순서다.

## 어디에 무엇이 있나

| 위치 | 역할 |
| --- | --- |
| `manifest.json` | 번들(사이트별 `content_scripts`)과 그 순서. **파일 목록의 기준은 이 파일이다** |
| `scripts/background.js` | 서비스 워커: solved.ac 조회, 인증 뒤 welcome 페이지 열기 |
| `scripts/util.js`, `Github.js`, `storage.js`, `upload.js`, `toast.js`, `enable.js`, `authorize.js`, `scripts/utils/*` | 모든 플랫폼 번들이 함께 싣는 공용 코드 |
| `scripts/<플랫폼>/` | 백준(`baekjoon`), 프로그래머스(`programmers`), SWEA(`swexpertacademy`), 정올(`jungol`), DOJ(`doj`) |
| `popup.html`·`popup.js`, `welcome.html`·`welcome.js` | 확장 페이지. `scripts/i18n.js`, `scripts/oauth2.js`, `scripts/utils/repoInput.js` 는 여기서만 싣는다 |
| `scripts/baekjoon/statusrefresh.js`, `submitfilter.js` | 백준 페이지의 JS 세계에 `<script>` 로 넣는 파일(`injectPageScript`). 콘텐츠 스크립트가 아니며 `web_accessible_resources` 에 있어야 한다 |
| `rules.json` | 백준이 보내는 XHR 의 `sec-fetch-*` 헤더를 바꾸는 declarativeNetRequest 규칙 |
| `library/` | 외부 라이브러리(sha1, jszip, FileSaver). 고치지 않는다 |
| `tests/` | `node --test`. 릴리스 zip 에는 들어가지 않는다(`.ignore_release`) |

## 플랫폼 폴더의 파일

- `variables.js`: 전역 상수·상태. `parsing.js`: 페이지나 API 응답을 업로드 데이터(`{ code, readme, directory, fileName, message }`)로 만든다(`makeData`).
- `util.js`: 사이트 DOM 에 아이콘·버튼을 넣는 코드(백준·프로그래머스·SWEA). `storage.js`: 플랫폼 전용 캐시(백준·SWEA).
- `uploadfunctions.js`: 공용 흐름을 부르는 얇은 어댑터. `<플랫폼>.js`: 진입점. 정답을 감지해 업로드를 시작한다.
- 공용 업로드 흐름은 `scripts/upload.js` 에 있다: `uploadUnlessSame`(같은 코드면 건너뜀) → 플랫폼의 `uploadOneSolveProblemOnGit` → `upload`(커밋, 캐시 기록). 전체 업로드는 `uploadAllSolved`.
- SWEA 만 `upload` 대신 자체 `uploadSWEA` 로 커밋한다(결과창이 닫히기 전에 끝내려고 API 호출을 줄였다).

## 지켜야 하는 것

- **같은 이름, 다른 구현**: `uploadOneSolveProblemOnGit`, `uploadAllSolvedProblem`, `beginUpload`, `startUpload`, `markUploadedCSS`, `markUploadFailedCSS`, `startLoader`, `makeData` 는 번들마다 하나씩 따로 정의한다. 한 번들에는 한 플랫폼만 실리므로 충돌하지 않는다. 이름으로 검색하면 여러 개가 나오니 폴더를 확인한다.
- 플랫폼별 아이콘 코드는 일부러 합치지 않았다. 프로그래머스는 시도(attempt) 단위, 백준·SWEA 는 전역 `uploadState` 로 상태를 두고, 실패로 보는 시간도 다르다.
- 한 번들 안에서 최상위 `const`·`let`·`class` 이름이 겹치면 뒤 파일이 통째로 실행되지 않는다. `tests/bundleGuards.test.js` 가 번들마다 검사한다.
- 파일을 옮기거나 이름을 바꾸면 `manifest.json`, `tests/bundleGuards.test.js`, `tests/helpers/versionHarness.js`, 그리고 그 파일을 경로로 읽는 테스트를 함께 고친다. 테스트는 `vm` 으로 파일을 경로째 읽고 전역 이름으로 함수를 부른다.
- 커밋은 `GitHub.commitTreeItems` 로만 만든다. stats 는 저장 직전에 다시 읽는다. 둘 다 `bundleGuards` 의 소스 가드가 본다.
- 줄바꿈은 CRLF 다(`core.autocrlf=true`). 고친 뒤 `git ls-files --eol <파일>` 이 `w/crlf` 인지 확인한다.
- 폴더 이름 템플릿(`scripts/*/parsing.js` 의 `_defaultDir`, `scripts/util.js`)에서 `${problemId}.` 뒤의 빈칸은 ASCII 공백이 아니라 U+2005 다. 문자열로 찾을 때 파일에서 복사한다.

## 확인 방법

- `npm test` (의존성 설치 없음). PR 마다 CI(`.github/workflows/test.yml`)가 같은 명령을 돌린다.
- SWEA 브라우저 회귀: `tests/browser/README.md`.
- 릴리스: `v*` 태그를 올리면 `.github/workflows/release.yml` 이 `.gitignore` 와 `.ignore_release` 에 적힌 경로를 뺀 나머지를 zip 으로 묶어 올린다.
