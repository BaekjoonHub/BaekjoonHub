'use strict';

// SWEA README 는 makeData 하나가 만든다. 제출 시각을 모르는 전체 업로드에는 제출 일자 절이 없고, 성능 요약 줄에 언어가 있다.
// 제출 일자는 화면의 'YYYY-MM-DD HH:MM' 을 다른 플랫폼과 같은 형식으로 바꿔 쓴다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, directoryStubs } = require('./helpers/source.js');

const context = vm.createContext({ ...directoryStubs });
for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', 'scripts/swexpertacademy/parsing.js']) {
  vm.runInContext(source(file), context, { filename: file });
}

const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤에 오는 공백 (FOUR-PER-EM SPACE)
const origin = { link: 'https://swexpertacademy.com/p', problemId: '1959', level: 'D2', title: '숫자열', extension: 'py', code: 'print(1)', runtime: '1,000 ms', memory: '62,720 KB', length: '300', language: 'Python' };

test('SWEA README 의 성능 요약 줄에 언어가 있다', async () => {
  const { readme } = await context.makeData(origin);
  assert.ok(readme.includes('메모리: 62,720 KB, 시간: 1,000 ms, 언어: Python, 코드길이: 300 Bytes'), readme);
});

test('제출 시각이 있으면 제출 일자 절을 쓰고, 모르는 전체 업로드에는 쓰지 않는다', async () => {
  const single = await context.makeData({ ...origin, submissionTime: '2026년 11월 26일 22:50:00' });
  const bulk = await context.makeData(origin);
  assert.ok(single.readme.includes('### 제출 일자\n\n2026년 11월 26일 22:50:00\n\n'));
  assert.ok(!bulk.readme.includes('제출 일자'));
});

// #422: 백준·프로그래머스·정올·DOJ 는 getDateString 의 'YYYY년 MM월 DD일 HH:MM:SS' 를 쓴다
test('화면의 제출 일시를 다른 플랫폼과 같은 형식으로 읽는다: 초가 없으면 00, 날짜가 없으면 빈 문자열', () => {
  const root = (text) => ({ querySelector: (selector) => (selector === '.smt_txt > dd' ? { textContent: text } : null) });
  assert.equal(context.parseSubmissionTime(root('제출일시 2026-11-20 21:38')), '2026년 11월 20일 21:38:00');
  assert.equal(context.parseSubmissionTime(root('2026-11-20 21:38:05')), '2026년 11월 20일 21:38:05');
  assert.equal(context.parseSubmissionTime(root('날짜 없음')), '');
});

test('업로드 데이터를 통째로 비교한다: 성능 요약 절은 항상 있고, 출처 줄 앞에는 빈 줄이 하나 더 있다', async () => {
  const HEAD = '# [D2] 숫자열 - 1959 \n\n[문제 링크](https://swexpertacademy.com/p) \n\n### 성능 요약\n\n메모리: 62,720 KB, 시간: 1,000 ms, 언어: Python, 코드길이: 300 Bytes\n\n';
  const TAIL = '\n\n> 출처: SW Expert Academy, https://swexpertacademy.com/main/code/problem/problemList.do';
  const single = await context.makeData({ ...origin, submissionTime: '2026년 11월 26일 22:50:00' });
  assert.deepEqual({ ...single }, {
    problemId: '1959',
    directory: `SWEA/D2/1959.${U}숫자열`,
    message: '[D2] Title: 숫자열, Time: 1,000 ms, Memory: 62,720 KB -BaekjoonHub',
    fileName: '숫자열.py',
    readme: `${HEAD}### 제출 일자\n\n2026년 11월 26일 22:50:00\n\n${TAIL}`,
    code: 'print(1)',
  });
  const bulk = await context.makeData(origin);
  assert.equal(bulk.readme, `${HEAD}${TAIL}`);
  assert.equal(bulk.message, single.message);
});
