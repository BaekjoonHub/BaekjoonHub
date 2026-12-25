'use strict';

// LeetCode 풀이는 제출 상세(GraphQL submissionDetails)의 응답 하나에서 읽는다.
// 실제 parsing.js 를 vm 에 로드해, 올릴 제출을 고르는 기준과 업로드 데이터(README·경로·커밋 메시지)를 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const context = vm.createContext({ console: { warn() {} }, buildDirectory: async (platform, variables) => variables._defaultDir });
for (const file of ['scripts/util.js', 'scripts/utils/pathTemplate.js', 'scripts/leetcode/variables.js', 'scripts/leetcode/parsing.js']) {
  vm.runInContext(source(file), context, { filename: file });
}
context.getDateString = (date) => `DATE ${date.getTime()}`; // util.js 가 선언한 뒤에 바꾼다

/** vm 안에서 만든 값을 이 영역의 값으로 바꾼다 (deepEqual 은 프로토타입도 비교한다) */
const plain = (value) => JSON.parse(JSON.stringify(value));

const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤와 제목의 단어 사이에 오는 공백 (FOUR-PER-EM SPACE)
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const SUBMITTED = NOW / 1000 - 30; // 30초 전에 낸 제출
/* question 은 2026-12-01 에 LeetCode 에서 받은 two-sum 의 값이다 */
const DETAILS = {
  runtimeDisplay: '3 ms',
  runtimePercentile: 87.1234,
  memoryDisplay: '18.1 MB',
  memoryPercentile: 45.5,
  code: 'class Solution:\n    def twoSum(self, nums, target):\n        return []\n',
  timestamp: SUBMITTED,
  statusCode: 10,
  lang: { name: 'python3', verboseName: 'Python3' },
  question: { questionFrontendId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', topicTags: [{ name: 'Array' }, { name: 'Hash Table' }] },
};

test('채점이 끝났는지는 statusCode 로, 올릴 제출인지는 정답 여부와 제출 시각으로 정한다', () => {
  assert.equal(context.isJudged(DETAILS), true);
  assert.equal(context.isUploadable(DETAILS, NOW), true);
  // 오답(11): 채점은 끝났지만 올리지 않는다
  assert.equal(context.isJudged({ ...DETAILS, statusCode: 11 }), true);
  assert.equal(context.isUploadable({ ...DETAILS, statusCode: 11 }, NOW), false);
  // 채점 중이거나(다시 본다) 볼 수 없는(null, 다시 보지 않는다) 제출은 채점이 끝난 것으로 보지 않는다
  // 제출 직후 LeetCode 는 몇 초 동안 16 을 준다
  for (const pending of [null, undefined, { ...DETAILS, statusCode: null }, { ...DETAILS, statusCode: undefined }, { ...DETAILS, statusCode: 16 }]) {
    assert.equal(context.isJudged(pending), false);
    assert.equal(context.isUploadable(pending, NOW), false);
  }
  // 예전 제출의 상세 화면을 연 것은 올리지 않는다
  assert.equal(context.isUploadable({ ...DETAILS, timestamp: NOW / 1000 - 11 * 60 }, NOW), false);
  // 코드나 문제 정보가 없는 응답
  assert.equal(context.isUploadable({ ...DETAILS, code: null }, NOW), false);
  assert.equal(context.isUploadable({ ...DETAILS, question: null }, NOW), false);
});

test('업로드 데이터: 난이도 폴더 아래 문제 번호와 제목, README 에는 문제 본문 없이 링크·성능·분류·제출 일자만 싣는다', async () => {
  assert.deepEqual(plain(await context.makeData(DETAILS)), {
    problemId: '1',
    directory: `LeetCode/Easy/1.${U}Two${U}Sum`,
    message: '[Easy] Title: Two Sum, Time: 3 ms, Memory: 18.1 MB -BaekjoonHub',
    fileName: `Two${U}Sum.py`,
    readme:
      '# [Easy] Two Sum - 1 \n\n' +
      '[문제 링크](https://leetcode.com/problems/two-sum/) \n\n' +
      '### 성능 요약\n\n메모리: 18.1 MB (Beats 45.50%), 시간: 3 ms (Beats 87.12%), 언어: Python\n\n' +
      '### 분류\n\nArray, Hash Table\n\n' +
      `### 제출 일자\n\nDATE ${SUBMITTED * 1000}\n\n` +
      '> 출처: LeetCode, https://leetcode.com/',
    code: DETAILS.code,
  });
});

test('백분위나 분류가 없는 제출은 그 부분을 빼고 만든다', async () => {
  const { readme } = await context.makeData({ ...DETAILS, runtimePercentile: null, memoryPercentile: null, question: { ...DETAILS.question, topicTags: [] } });
  assert.match(readme, /메모리: 18\.1 MB, 시간: 3 ms, 언어: Python\n/);
  assert.doesNotMatch(readme, /Beats|분류/);
});

test('언어는 코드(lang.name)로 찾고, 표에 없으면 화면 표기와 .txt 다', () => {
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'cpp', verboseName: 'C++' })), ['C++', 'cpp']);
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'golang', verboseName: 'Go' })), ['Go', 'go']);
  // SQL 방언은 확장자 앞에 방언을 넣어, 같은 문제를 다른 방언으로 풀어도 앞의 파일을 덮지 않는다
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'mysql', verboseName: 'MySQL' })), ['MySQL', 'mysql.sql']);
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'postgresql', verboseName: 'PostgreSQL' })), ['PostgreSQL', 'postgresql.sql']);
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'cangjie', verboseName: 'Cangjie' })), ['Cangjie', 'txt']);
  assert.deepEqual(plain(context.leetcodeLanguage({ name: 'constructor', verboseName: 'X' })), ['X', 'txt']);
});
