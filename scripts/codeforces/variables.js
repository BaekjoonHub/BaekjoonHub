/* Codeforces 번들이 함께 쓰는 상수입니다. */

/* 이 시간 안에 낸 제출만 올린다(ms). 채점이 밀려도 놓치지 않을 만큼 길게, 내 제출 목록을 열 때마다 예전 풀이까지 올리지 않을 만큼 짧게 둔다. */
export const CODEFORCES_FRESH_MS = 60 * 60 * 1000;

/* Codeforces 의 언어 표기(user.status 의 programmingLanguage) → [언어 폴더 이름, 확장자].
   표기에 컴파일러와 버전이 붙어('C++23 (GCC 14-64, msys2)', 'PyPy 3-64', 'GNU C11') 정규식으로 찾고, 위에서부터 먼저 맞는 줄을 쓴다.
   shortcut: 자주 쓰는 언어만 있다. 없는 언어는 표기 그대로를 이름으로 하고 .txt 로 올린다. 그런 풀이가 보이면 줄을 더한다. */
const codeforcesLanguages = [
  [/[cg]\+\+/i, 'C++', 'cpp'], // 'C++20 (GCC 13-64)', 'GNU G++17 7.3.0', 'Clang++20 Diagnostics'
  [/c#/i, 'C#', 'cs'],
  [/^(gnu )?(gcc )?c\d/i, 'C', 'c'], // 'GNU C11', 'GNU GCC C11 5.1.0'
  [/^(python|pypy) /i, 'Python', 'py'], // 'Python 3', 'PyPy 3-64'
  [/^java \d/i, 'Java', 'java'], // 'Java 21' ('JavaScript' 는 아니다)
  [/^kotlin /i, 'Kotlin', 'kt'],
  [/^rust /i, 'Rust', 'rs'],
  [/^go( |$)/i, 'Go', 'go'],
  [/^(node\.js|javascript)/i, 'JavaScript', 'js'],
  [/^ruby /i, 'Ruby', 'rb'],
  [/^php /i, 'PHP', 'php'],
  [/^haskell /i, 'Haskell', 'hs'],
  [/^scala( |$)/i, 'Scala', 'scala'],
];

/**
 * @param {string} name - Codeforces 의 언어 표기 (예: 'C++20 (GCC 13-64)')
 * @returns {[string, string]} [언어 폴더 이름, 확장자]
 */
export function codeforcesLanguage(name) {
  const found = codeforcesLanguages.find(([pattern]) => pattern.test(`${name}`));
  return found ? [found[1], found[2]] : [`${name}`, 'txt'];
}
