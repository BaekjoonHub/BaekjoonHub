'use strict';

// SWEA README 는 makeData 하나가 만든다. 제출 시각을 모르는 전체 업로드에는 제출 일자 절이 없고, 성능 요약 줄에 언어가 있다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const context = vm.createContext({ buildDirectory: async (platform, variables) => variables._defaultDir });
for (const file of ['scripts/util.js', 'scripts/swexpertacademy/parsing.js']) {
  vm.runInContext(source(file), context, { filename: file });
}

const origin = { link: 'https://swexpertacademy.com/p', problemId: '1959', level: 'D2', title: '숫자열', extension: 'py', code: 'print(1)', runtime: '1,000 ms', memory: '62,720 KB', length: '300', language: 'Python' };

test('SWEA README 의 성능 요약 줄에 언어가 있다', async () => {
  const { readme } = await context.makeData(origin);
  assert.ok(readme.includes('메모리: 62,720 KB, 시간: 1,000 ms, 언어: Python, 코드길이: 300 Bytes'), readme);
});

test('제출 시각이 있으면 제출 일자 절을 쓰고, 모르는 전체 업로드에는 쓰지 않는다', async () => {
  const single = await context.makeData({ ...origin, submissionTime: '2026-11-26 22:50' });
  const bulk = await context.makeData(origin);
  assert.ok(single.readme.includes('### 제출 일자\n\n2026-11-26 22:50\n\n'));
  assert.ok(!bulk.readme.includes('제출 일자'));
});
