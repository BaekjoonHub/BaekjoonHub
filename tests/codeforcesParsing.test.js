'use strict';

// Codeforces 풀이의 채점 결과와 문제 정보는 공개 API(user.status)에서 읽는다.
// 실제 parsing.js 를 vm 에 로드해, 올릴 제출을 고르는 기준과 업로드 데이터(README·경로·커밋 메시지), 언어 표기를 읽는 것을 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const context = vm.createContext({ console: { warn() {} }, buildDirectory: async (platform, variables) => variables._defaultDir });
for (const file of ['scripts/util.js', 'scripts/utils/pathTemplate.js', 'scripts/codeforces/variables.js', 'scripts/codeforces/parsing.js']) {
  vm.runInContext(source(file), context, { filename: file });
}
context.getDateString = (date) => `DATE ${date.getTime()}`; // util.js 가 선언한 뒤에 바꾼다

/** vm 안에서 만든 값을 이 영역의 값으로 바꾼다 (deepEqual 은 프로토타입도 비교한다) */
const plain = (value) => JSON.parse(JSON.stringify(value));

const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤에 오는 공백 (FOUR-PER-EM SPACE)
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const SUBMITTED = NOW / 1000 - 60; // 1분 전에 낸 제출
/* 항목의 모양은 2026-12-01 에 받은 user.status 응답과 같다 */
const SUBMISSION = {
  id: 400000001,
  contestId: 4,
  creationTimeSeconds: SUBMITTED,
  relativeTimeSeconds: 2147483647,
  problem: { contestId: 4, index: 'A', name: 'Watermelon', type: 'PROGRAMMING', rating: 800, tags: ['brute force', 'math'] },
  author: { contestId: 4, members: [{ handle: 'me' }], participantType: 'PRACTICE', ghost: false },
  programmingLanguage: 'C++20 (GCC 13-64)',
  verdict: 'OK',
  testset: 'TESTS',
  passedTestCount: 20,
  timeConsumedMillis: 62,
  memoryConsumedBytes: 102400,
};
const ids = (submissions) => plain(context.pickUploads(submissions, NOW)).map((submission) => submission.id);

test('올릴 제출: 대회가 끝난 뒤에 낸(연습·가상 참가) 최근의 정답만 고른다', () => {
  assert.deepEqual(ids([SUBMISSION]), [SUBMISSION.id]);
  assert.deepEqual(ids([{ ...SUBMISSION, author: { ...SUBMISSION.author, participantType: 'VIRTUAL' } }]), [SUBMISSION.id]);
  for (const skipped of [
    { ...SUBMISSION, verdict: 'WRONG_ANSWER' },
    { ...SUBMISSION, verdict: 'TESTING' },
    { ...SUBMISSION, verdict: undefined }, // 채점 대기
    { ...SUBMISSION, author: { ...SUBMISSION.author, participantType: 'CONTESTANT' } }, // 대회 중
    { ...SUBMISSION, author: { ...SUBMISSION.author, participantType: 'OUT_OF_COMPETITION' } },
    { ...SUBMISSION, problem: { ...SUBMISSION.problem, contestId: 100001 } }, // Gym
    { ...SUBMISSION, problem: { ...SUBMISSION.problem, contestId: undefined } }, // 대회 번호가 없는 문제
    { ...SUBMISSION, creationTimeSeconds: NOW / 1000 - 61 * 60 }, // 한 시간보다 전
  ]) {
    assert.deepEqual(ids([skipped]), [], JSON.stringify(skipped));
  }
});

test('같은 문제의 정답이 여럿이면 가장 최근 것만, 다른 문제는 따로 고른다', () => {
  const older = { ...SUBMISSION, id: 1, creationTimeSeconds: SUBMITTED - 600 };
  const other = { ...SUBMISSION, id: 3, problem: { ...SUBMISSION.problem, index: 'B', name: 'Before an Exam' } };
  assert.deepEqual(ids([older, SUBMISSION, other]), [SUBMISSION.id, 3]);
  assert.deepEqual(ids([SUBMISSION, older]), [SUBMISSION.id]);
});

test('같은 문제라도 언어가 다르면(다른 파일이 된다) 따로 고르고, 같은 언어의 다른 컴파일러는 최근 것만 고른다', () => {
  const python = { ...SUBMISSION, id: 4, creationTimeSeconds: SUBMITTED - 300, programmingLanguage: 'PyPy 3-64' };
  const olderCpp = { ...SUBMISSION, id: 5, creationTimeSeconds: SUBMITTED - 600, programmingLanguage: 'GNU G++17 7.3.0' };
  assert.deepEqual(ids([python, olderCpp, SUBMISSION]), [4, SUBMISSION.id]);
  // 표에 없는 언어는 모두 .txt 라 같은 파일이 되므로 최근 것만 고른다
  const perl = { ...SUBMISSION, id: 6, programmingLanguage: 'Perl 5.20' };
  const olderD = { ...SUBMISSION, id: 7, creationTimeSeconds: SUBMITTED - 600, programmingLanguage: 'D (DMD 2)' };
  assert.deepEqual(ids([olderD, perl]), [6]);
});

test('채점 중인 제출은 verdict 가 없거나 TESTING 이다', () => {
  assert.equal(context.isJudging({ ...SUBMISSION, verdict: undefined }), true);
  assert.equal(context.isJudging({ ...SUBMISSION, verdict: 'TESTING' }), true);
  assert.equal(context.isJudging(SUBMISSION), false);
  assert.equal(context.isJudging({ ...SUBMISSION, verdict: 'WRONG_ANSWER' }), false);
});

test('업로드 데이터: 난이도 폴더 아래 문제 번호와 제목, README 에는 문제 본문 없이 링크·성능·분류·제출 일자만 싣는다', async () => {
  const code = '#include <bits/stdc++.h>\nint main() {}\n';
  assert.deepEqual(plain(await context.makeData(SUBMISSION, code)), {
    problemId: '4A',
    directory: `Codeforces/800/4A.${U}Watermelon`,
    message: '[800] Title: Watermelon, Time: 62 ms, Memory: 100 KB -BaekjoonHub',
    fileName: 'Watermelon.cpp',
    readme:
      '# [800] Watermelon - 4A \n\n' +
      '[문제 링크](https://codeforces.com/contest/4/problem/A) \n\n' +
      '### 성능 요약\n\n메모리: 100 KB, 시간: 62 ms, 언어: C++\n\n' +
      '### 분류\n\nbrute force, math\n\n' +
      `### 제출 일자\n\nDATE ${SUBMITTED * 1000}\n\n` +
      '> 출처: Codeforces, https://codeforces.com/',
    code,
  });
});

test('난이도가 아직 없는 문제는 Unrated 폴더에 올리고, 분류가 없으면 그 절을 뺀다', async () => {
  const data = await context.makeData({ ...SUBMISSION, problem: { contestId: 2279, index: 'E', name: 'Save Me!', type: 'PROGRAMMING', points: 2250, tags: [] } }, 'x');
  assert.equal(data.directory, `Codeforces/Unrated/2279E.${U}Save${U}Me！`);
  assert.match(data.readme, /^# \[Unrated\] Save Me! - 2279E /);
  assert.doesNotMatch(data.readme, /분류/);
});

test('언어 표기에서 언어와 확장자를 찾는다: 2026-12-01 의 제출 현황에 있던 표기와, 비슷한 이름의 다른 언어', () => {
  for (const [name, expected] of [
    ['C++23 (GCC 14-64, msys2)', ['C++', 'cpp']],
    ['C++17 (GCC 7-32)', ['C++', 'cpp']],
    ['C++20 (GCC 13-64)', ['C++', 'cpp']],
    ['PyPy 3-64', ['Python', 'py']],
    ['Python 3', ['Python', 'py']],
    ['Java 21', ['Java', 'java']],
    ['GNU C11', ['C', 'c']],
    ['JavaScript', ['JavaScript', 'js']], // Java 가 아니다
    ['C# 13', ['C#', 'cs']], // C 가 아니다
    ['Kotlin 1.9', ['Kotlin', 'kt']],
    ['Go', ['Go', 'go']],
    ['Cobol', ['Cobol', 'txt']], // 표에 없는 언어
  ]) {
    assert.deepEqual(plain(context.codeforcesLanguage(name)), expected, name);
  }
});
