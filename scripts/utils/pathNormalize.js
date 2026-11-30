/**
 * 경로 정규화 유틸리티 (path normalization).
 *
 * 업로드 경로 → stats 캐시 키(SHA dedup) 변환에 쓰이는 정식 유틸입니다.
 * {@link updateObjectDatafromPath}(쓰기) / {@link getObjectDatafromPath}(조회) 양쪽에서
 * 반드시 동일하게 적용되어야 하며(어긋나면 동일 문제가 중복 업로드됨),
 * baekjoon / programmers / swexpertacademy 경로에 공통으로 적용됩니다.
 * 언어 폴더명 표준화({@link normalizeLanguageName}, #346·#423)도 이 파일이 담당하며,
 * 업로드 폴더명 생성({@link buildDirectory})과 캐시 키({@link unifyLanguageFolder}) 양쪽에서 쓰입니다.
 */

/**
 * 백준 티어 폴더(Gold/Silver/...)를 경로에서 제거합니다.
 * 세부 티어 접미사(로마숫자 I~V, 예: "Silver V")도 함께 제거하여,
 * `${levelFull}` 템플릿 사용자의 난이도/세부등급이 바뀌어도 동일 경로로 매칭되어 중복 업로드를 방지합니다.
 * 구분자는 일반 공백(U+0020)과 제목 단어 구분자 U+2005를 모두 허용합니다.
 * ex) _owner/_repo/백준/Gold/1000.테스트/테스트.cpp    -> _owner/_repo/백준/1000.테스트/테스트.cpp
 * ex) _owner/_repo/백준/Silver V/1000.테스트/테스트.cpp -> _owner/_repo/백준/1000.테스트/테스트.cpp
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 티어(및 세부 티어) 폴더를 제거한 문자열
 */
function removeBaekjoonRank(path) {
  return path.replace(/\/(Unrated|Silver|Bronze|Gold|Platinum|Diamond|Ruby|Master)([ \u2005](I{1,3}|IV|V))?\//g, '/');
}

/**
 * 프로그래머스 레벨 폴더(0~9, lv0~lv9, Lv.0~Lv.9, unrated)를 경로에서 제거합니다.
 * `Lv.N` 표기(대문자 L·점)도 제거하여 레벨 표기가 바뀌어도 동일 경로로 매칭됩니다.
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 레벨 폴더를 제거한 문자열
 */
function removeProgrammersRank(path) {
  return path.replace(/\/([Ll]v\.[0-9]|(?:lv)?[0-9]|unrated)\//g, '/');
}

/**
 * 경로에 존재하는 공백 및 공백류 문자를 제거합니다.
 * 기존에 업로드한 문제들이 공백 차이로 이중 업로드되는 것을 방지합니다.
 * U+2005(FOUR-PER-EM SPACE)는 제목 단어 구분자로 실제 경로의 대다수를 차지하므로
 * 보이지 않는 원문 바이트 유실을 막기 위해 이스케이프로 명시합니다.
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 공백류 문자를 제거한 문자열
 */
function removeSpaces(path) {
  return path.replace(/( |\u2005|&nbsp|&#160|&#8197|%E2%80%85|%20)/g, '');
}

/**
 * SWEA 난이도 폴더(D1~D8)를 경로에서 제거합니다.
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 난이도 폴더를 제거한 문자열
 */
function removeSwexpertacademyRank(path) {
  return path.replace(/\/D([0-8]+)\//g, '/');
}

/**
 * Codeforces 난이도 폴더(800 ~ 3500)를 경로에서 제거합니다.
 * 대회 직후의 문제는 난이도가 없다가('Unrated', removeBaekjoonRank 가 지운다) 며칠 뒤에 붙으므로, 그 전후의 폴더가 같은 키가 되어야 한다.
 * 다른 플랫폼의 숫자 폴더는 건드리지 않도록 플랫폼 폴더 바로 아래와 바로 위(`${level}/${platform}/…` 템플릿)의 것만 지운다.
 * shortcut: 난이도와 플랫폼 폴더 사이에 다른 폴더를 둔 템플릿(`${level}/${language}/${platform}/…`)은 접지 못한다. 그런 템플릿이 보이면 템플릿에서 난이도 위치를 읽는다.
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 난이도 폴더를 제거한 문자열
 */
function removeCodeforcesRank(path) {
  return path.replace(/\/Codeforces\/[0-9]{3,4}\//g, '/Codeforces/').replace(/\/[0-9]{3,4}\/Codeforces\//g, '/Codeforces/');
}

/**
 * LeetCode 난이도 폴더(Easy, Medium, Hard)를 경로에서 제거합니다.
 * LeetCode 가 문제의 난이도를 바꾸기도 하므로, 그 전후의 폴더가 같은 키가 되어야 한다.
 * 다른 플랫폼에는 이 이름의 폴더가 없어, 경로 템플릿에서 `${level}` 이 어디에 있든 지운다.
 * @param {string} path - 파일의 경로 문자열
 * @returns {string} 난이도 폴더를 제거한 문자열
 */
function removeLeetcodeRank(path) {
  return path.replace(/\/(Easy|Medium|Hard)\//g, '/');
}

/**
 * 표준 언어 폴더 이름과, 그 이름으로 모을 플랫폼별 표기입니다 (#346 파이썬, #423 나머지).
 * 백준이 같은 언어를 표준 버전·컴파일러별로 나눠 적는 표기를 모은다 (https://help.acmicpc.net/language/info/all, 2026-11-30).
 * 다른 플랫폼은 'C', 'C++', 'Java', 'Kotlin', 'Go', 'JavaScript' 로 적는다.
 * 캐시 키에도 쓰므로(removeSpaces 뒤라 공백이 없다) 공백이 없는 표기도 받는다.
 * 표를 넓히면 languageMigration.js 의 LANG_MIGRATION_VERSION 도 올린다. 올리지 않으면 이미 마이그레이션한 저장소의 옛 폴더가 남는다.
 */
const LANGUAGE_FOLDER_ALIASES = [
  ['Python', /^(python|pypy)[ \u2005]?[0-9.]*$/i], // 프로그래머스 'Python3', 백준 'Python 3'·'PyPy3', SWEA 'PYTHON'
  ['C', /^c[0-9][0-9a-z]*([ \u2005]?\(clang\))?$/i], // 'C99', 'C11', 'C2x', 'C99 (Clang)'
  ['C++', /^c\+\+[0-9][0-9a-z]*([ \u2005]?\(clang\))?$/i], // 'C++17', 'C++17 (Clang)'
  ['Java', /^java[ \u2005]?[0-9]+[ \u2005]?\(openjdk\)$/i], // 'Java 8 (OpenJDK)' ('Java 11' 은 백준 파서가 버전을 뗀다)
  ['Kotlin', /^kotlin[ \u2005]?\((jvm|native)\)$/i], // 'Kotlin (JVM)', 'Kotlin (Native)'
  ['Go', /^go[ \u2005]?\(gccgo\)$/i], // 'Go (gccgo)'
  ['JavaScript', /^node\.js$/i], // 'node.js'
];

/**
 * 플랫폼마다 다른 언어 표기를 표준 폴더 이름으로 바꿉니다 (#346, #423).
 * 플랫폼별 원시 표기(프로그래머스 'Python3', 백준 'Python 3'/'PyPy3'/'C++17'/'Kotlin (JVM)'/'node.js' 등)가
 * 그대로 폴더명이 되면 언어별 정리(Organize by Language) 모드에서 같은 언어의 최상위 폴더가
 * Python/Python3, C++/C++17 로 파편화되므로, 업로드 폴더명 생성 시점({@link buildDirectory})에 적용합니다.
 * PyPy 계열, C·C++ 표준 버전(C99, C++17 …)과 컴파일러 표기(Clang, gccgo, OpenJDK, JVM·Native)도 폴더 분류 관점에서는 같은 언어로 봅니다.
 * 표({@link LANGUAGE_FOLDER_ALIASES})에 있는 표기만 수렴하며 그 외 언어명은 원본 표기를 유지합니다.
 * ex) 'Python3'      -> 'Python'
 * ex) 'PyPy3'        -> 'Python'
 * ex) 'C++17'        -> 'C++'
 * ex) 'Kotlin (JVM)' -> 'Kotlin'
 * ex) 'node.js'      -> 'JavaScript'
 * ex) 'Java'         -> 'Java' (무변경)
 * @param {string} language - 플랫폼에서 파싱된 언어 표기
 * @returns {string} 표준화된 언어 폴더명
 */
export function normalizeLanguageName(language) {
  if (typeof language !== 'string') return language;
  const name = language.trim();
  return LANGUAGE_FOLDER_ALIASES.find(([, pattern]) => pattern.test(name))?.[0] ?? language;
}

/**
 * 경로(캐시 키) 안의 언어 폴더 세그먼트를 표준 이름으로 수렴시킵니다 (#346, #423).
 * {@link normalizeLanguageName} 이 표준화하기 전에 업로드된 구 폴더(Python3/, PyPy3/, C++17/ 등)와
 * 신 폴더(Python/, C++/)가 같은 dedup 키로 수렴해, 표준화 이후 동일 문제가 새 폴더로
 * 중복 업로드되는 것을 방지합니다.
 * 체인에서 removeSpaces 이후에 적용되므로 'Python 3'·'Kotlin (JVM)' 표기는 이미 'Python3'·'Kotlin(JVM)' 형태입니다.
 *
 * 오매칭 가드 3중:
 * - 캐시 키는 항상 `owner/repo/` (hook) 로 시작하므로 처음 두 세그먼트는 건드리지 않습니다.
 *   리포/계정명이 'python3' 류여도 키가 재작성되지 않으며, bare hook 조회(getStatsSHAfromPath(hook))나
 *   stats.submission[owner][repo] 직접 인덱싱과 어긋나지 않습니다.
 * - 세그먼트 전체가 표에 있는 언어 표기일 때만 치환합니다 — 제목 폴더('1000.Python3풀이')는 무변경.
 * - 맨 끝 세그먼트(파일명)는 무변경이고, 언어 표기 세그먼트가 연속되어도 전부 수렴합니다.
 *
 * 주의: 이 필터는 조회/기록 시점의 키만 수렴시키므로, 구버전 키로 영속된 로컬 stats 캐시는
 * 버전 범프가 트리거하는 updateLocalStorageStats 전체 재구축 시점에 새 키로 적재됩니다.
 * (따라서 이 변경은 manifest 버전 범프와 같은 릴리스로 배포되어야 합니다.)
 * ex) owner/repo/Python3/프로그래머스/... -> owner/repo/Python/프로그래머스/...
 * ex) owner/repo/PyPy3/백준/...          -> owner/repo/Python/백준/...
 * ex) owner/repo/C++17/백준/...          -> owner/repo/C++/백준/...
 * @param {string} path - 파일의 경로 문자열 (hook 접두 포함 캐시 키)
 * @returns {string} 언어 폴더 표기를 통일한 문자열
 */
function unifyLanguageFolder(path) {
  return path.replace(/^([^/]*\/[^/]*\/)([\s\S]*)$/, (all, hookPrefix, rest) =>
    hookPrefix + rest.split('/').map((segment, i, parts) => (i < parts.length - 1 ? normalizeLanguageName(segment) : segment)).join('/'));
}

/**
 * 7개 필터를 정해진 순서로 적용해 경로를 정규화합니다.
 * 순서: baekjoonRank -> programmersRank -> spaces -> swexpertacademyRank -> codeforcesRank -> leetcodeRank -> languageFolder
 * (기존 storage.js 의 호출 순서와 동일하며, 변경 시 캐시 키가 달라져 중복 업로드가 발생할 수 있습니다.
 *  languageFolder 는 #346 에서 추가 — 'Python 3' 표기까지 수렴하려면 spaces 이후에 와야 합니다.)
 * @param {string} path - 정규화할 경로 문자열
 * @returns {string} 정규화된 경로 문자열
 */
export function normalizePath(path) {
  return unifyLanguageFolder(removeLeetcodeRank(removeCodeforcesRank(removeSwexpertacademyRank(removeSpaces(removeProgrammersRank(removeBaekjoonRank(path)))))));
}
