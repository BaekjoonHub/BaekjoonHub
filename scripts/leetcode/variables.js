/* LeetCode 번들이 함께 쓰는 상수입니다. */

/* 제출 상세의 statusCode: 10 = Accepted, 11 이상 = 그 밖의 채점 결과(오답·시간 초과·컴파일 오류 등) */
export const LEETCODE_ACCEPTED = 10;

/* 채점 중인 제출의 statusCode. 제출 직후 몇 초 동안 16(시간·메모리 'N/A')을 주다가 결과로 바뀐다 (2026-12-01 실제 제출로 확인).
   16 은 Internal Error 이기도 해서, 끝내 16 이면 다시 보기를 다 쓰고 올리지 않는다. */
export const LEETCODE_JUDGING = 16;

/* 이 시간 안에 낸 제출만 올린다(ms). 예전 제출의 상세 화면을 열어도 같은 주소가 되므로, 그 코드를 올리지 않으려는 것이다.
   LeetCode 서버와 이 PC 의 시계가 몇 분 어긋나도 방금 낸 제출을 놓치지 않을 만큼 둔다. */
export const LEETCODE_FRESH_MS = 10 * 60 * 1000;

/* LeetCode 언어 코드(제출 상세의 lang.name) → [언어 폴더 이름, 확장자]. 코드는 GraphQL 의 submittableLanguageList 에 있다 (2026-12-01).
   shortcut: 확장자가 분명한 언어만 있다(cangjie, react, vanillajs 는 없다). 없는 언어는 화면 표기를 이름으로 하고 .txt 로 올린다. 그런 풀이가 보이면 줄을 더한다. */
const leetcodeLanguages = {
  cpp: ['C++', 'cpp'],
  java: ['Java', 'java'],
  python3: ['Python', 'py'],
  python: ['Python', 'py'],
  javascript: ['JavaScript', 'js'],
  typescript: ['TypeScript', 'ts'],
  csharp: ['C#', 'cs'],
  c: ['C', 'c'],
  golang: ['Go', 'go'],
  kotlin: ['Kotlin', 'kt'],
  swift: ['Swift', 'swift'],
  rust: ['Rust', 'rs'],
  ruby: ['Ruby', 'rb'],
  php: ['PHP', 'php'],
  dart: ['Dart', 'dart'],
  scala: ['Scala', 'scala'],
  elixir: ['Elixir', 'ex'],
  erlang: ['Erlang', 'erl'],
  racket: ['Racket', 'rkt'],
  bash: ['Bash', 'sh'],
  /* SQL 방언은 확장자 앞에 방언을 넣는다. 같은 문제를 다른 방언으로 풀어도 앞의 파일을 덮지 않게 */
  mysql: ['MySQL', 'mysql.sql'],
  mssql: ['MS SQL Server', 'mssql.sql'],
  postgresql: ['PostgreSQL', 'postgresql.sql'],
  oraclesql: ['Oracle', 'oracle.sql'],
  pythondata: ['Pandas', 'py'],
};

/**
 * @param {{name: string, verboseName: string}} lang - 제출 상세의 lang (예: { name: 'cpp', verboseName: 'C++' })
 * @returns {[string, string]} [언어 폴더 이름, 확장자]
 */
export function leetcodeLanguage(lang) {
  return Object.prototype.hasOwnProperty.call(leetcodeLanguages, lang?.name) ? leetcodeLanguages[lang.name] : [`${lang?.verboseName ?? lang?.name}`, 'txt'];
}
