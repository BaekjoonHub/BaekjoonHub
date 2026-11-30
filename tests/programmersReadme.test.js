'use strict';

// 프로그래머스 README 는 makeData 하나가 만든다. 채점 직후 업로드에는 성능 요약·채점결과 절이 있고,
// 전체 업로드(채점 결과와 제출 시각을 볼 수 없다)에는 그 두 절과 제출 일자 절이 없다. 실제 parsing.js 를 vm 에 로드해 README 를 통째로 비교한다.
// 구분과 제목은 단건·전체 업로드 모두 문제 페이지에서 읽는다(가짜 DOM 으로 parseData·fetchProblemCodeAndData 를 돌린다).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const context = vm.createContext({ buildDirectory: async (platform, variables) => variables._defaultDir });
for (const file of ['scripts/util.js', 'scripts/utils/languageExtension.js', 'scripts/programmers/parsing.js']) {
  vm.runInContext(source(file), context, { filename: file });
}
context.getDateString = () => 'DATE'; // util.js 가 선언한 뒤에 바꾼다

const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤에 오는 공백 (FOUR-PER-EM SPACE)
const LINK = 'https://school.programmers.co.kr/learn/courses/30/lessons/43165';
const origin = { link: LINK, problemId: '43165', level: '2', title: '타겟넘버', problem_description: '<p>설명</p>', division: '코딩테스트 연습 > 깊이/너비 우선 탐색(DFS/BFS)', language_extension: 'py', code: 'print(1)', language: 'Python3' };
const HEAD = `# [level 2] 타겟넘버 - 43165 \n\n[문제 링크](${LINK}) \n\n`;
const DIVISION = '### 구분\n\n코딩테스트 연습 > 깊이/너비 우선 탐색(DFS/BFS)\n\n';
const DATE = '### 제출 일자\n\nDATE\n\n';
const TAIL = '### 문제 설명\n\n<p>설명</p>\n\n> 출처: 프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges';

test('채점 직후 업로드의 README 에는 성능 요약·채점결과·제출 일자가 있고, 전체 업로드의 README 에는 그 세 절이 없다', async () => {
  const single = await context.makeData({ ...origin, runtime: '0.01 ms', memory: '10.2 MB', result_message: '정확성: 100.0', submissionTime: 'DATE' });
  const bulk = await context.makeData(origin);
  assert.equal(single.readme, `${HEAD}### 성능 요약\n\n메모리: 10.2 MB, 시간: 0.01 ms, 언어: Python3\n\n${DIVISION}### 채점결과\n\n정확성: 100.0\n\n${DATE}${TAIL}`);
  assert.equal(bulk.readme, `${HEAD}${DIVISION}${TAIL}`);
  assert.equal(single.message, '[level 2] Title: 타겟넘버, Time: 0.01 ms, Memory: 10.2 MB -BaekjoonHub');
  for (const data of [single, bulk]) {
    assert.deepEqual([data.problemId, data.directory, data.fileName, data.code], ['43165', `프로그래머스/2/43165.${U}타겟넘버`, '타겟넘버.py', 'print(1)']);
  }
});

test('통과 칸에서 가장 느린 칸의 시간·메모리를 고르고, 측정값이 없으면 undefined 다', () => {
  const parse = (texts) => JSON.parse(JSON.stringify(context.parsePassedPerformance(texts) ?? null));
  assert.equal(parse([]), null);
  assert.equal(parse(['통과']), null);
  assert.deepEqual(parse(['통과 (0.01ms, 10.2MB)', '통과 (0.03ms, 9.1MB)']), { runtime: '0.03 ms', memory: '9.1 MB' });
});

test('측정값이 없으면 README 에 성능 요약이 없고 커밋 메시지에 Time 이 없다', async () => {
  const sql = await context.makeData({ ...origin, runtime: undefined, memory: undefined, result_message: '', submissionTime: 'DATE' });
  assert.equal(sql.readme, `${HEAD}${DIVISION}${DATE}${TAIL}`);
  assert.equal(sql.message, '[level 2] Title: 타겟넘버 -BaekjoonHub');
});

/** 문제 페이지의 가짜 DOM. breadcrumb 의 마지막 항목(active)은 문제 제목이다 */
function lessonPage({ title = '모음 사전', crumbs = ['코딩테스트 연습', '스택/큐', '모음 사전'] } = {}) {
  const el = (text, extra = {}) => ({ textContent: text, innerText: text, ...extra });
  const items = crumbs.map((text, i) => {
    const active = i === crumbs.length - 1;
    return el(`\n  ${text}\n`, { className: active ? 'active' : '', classList: { contains: (name) => active && name === 'active' } });
  });
  const fields = {
    '.lesson-content': { getAttribute: (name) => ({ 'data-lesson-id': '84512', 'data-challenge-level': '2' })[name] },
    'ol.breadcrumb': { childNodes: items, querySelectorAll: () => items },
    '.algorithm-title .challenge-title': title === null ? null : el(`\n  ${title}\n`),
    'div.guide-section-description > div.markdown': { innerHTML: '<p>설명</p>' },
    'div.editor > ul > li.nav-item > a': el('solution.java'),
    'div.editor ul li.nav-item a, .editor .nav-item a': el('solution.java'),
    'textarea#code': { value: 'class Solution {}' },
    'div#tour7 > button': el(' Java '),
    'div#tour7 > button, .language-select button': el(' Java '),
  };
  return { querySelector: (selector) => fields[selector] ?? null, querySelectorAll: () => [] };
}

// #421: 폴더 이름용 변환(convertSingleCharToDoubleChar)이 README 의 구분에 적용되어 '스택／큐' 와 U+2005 가 올라갔다
test('README 의 구분은 breadcrumb 의 글자 그대로 " > " 로 잇는다: 전각 문자와 U+2005 가 없다 (단건·전체 업로드)', async () => {
  context.document = lessonPage();
  context.fetch = async () => ({ ok: true, text: async () => '' });
  context.DOMParser = class { parseFromString() { return lessonPage(); } };
  const single = await context.parseData();
  const bulk = await context.fetchProblemCodeAndData({ problemId: '84512', title: '모음 사전', level: '2' });
  for (const [label, data] of [['단건', single], ['전체', bulk]]) {
    assert.ok(data.readme.includes('### 구분\n\n코딩테스트 연습 > 스택/큐\n\n'), `${label}: ${data.readme}`);
  }
  // 항목이 셋이어도 구분자가 모두 ' > ' 다 (예전에는 첫 '/' 하나만 바꿨다)
  context.DOMParser = class { parseFromString() { return lessonPage({ crumbs: ['코딩테스트 연습', '2024 KAKAO', '스택/큐', '모음 사전'] }); } };
  const three = await context.fetchProblemCodeAndData({ problemId: '84512', title: '모음 사전', level: '2' });
  assert.ok(three.readme.includes('### 구분\n\n코딩테스트 연습 > 2024 KAKAO > 스택/큐\n\n'), three.readme);
});

// #425: 풀이 목록 API 의 제목('모음사전')과 문제 페이지의 제목('모음 사전')이 다른 문제가 있다 (84512, 2026-11-30 확인)
test('전체 업로드는 제목을 문제 페이지에서 읽어 단건 업로드와 폴더·파일 이름이 같고, 페이지에 제목이 없으면 목록의 제목을 쓴다', async () => {
  context.document = lessonPage();
  context.fetch = async () => ({ ok: true, text: async () => '' });
  context.DOMParser = class { parseFromString() { return lessonPage(); } };
  const single = await context.parseData();
  const bulk = await context.fetchProblemCodeAndData({ problemId: '84512', title: '모음사전', level: '2' });
  assert.deepEqual([bulk.directory, bulk.fileName], [`프로그래머스/2/84512.${U}모음${U}사전`, `모음${U}사전.java`]);
  assert.deepEqual([bulk.directory, bulk.fileName], [single.directory, single.fileName]);
  assert.ok(bulk.readme.startsWith('# [level 2] 모음 사전 - 84512 '), bulk.readme);

  context.DOMParser = class { parseFromString() { return lessonPage({ title: null }); } };
  const fallback = await context.fetchProblemCodeAndData({ problemId: '84512', title: '모음사전', level: '2' });
  assert.equal(fallback.fileName, '모음사전.java');
});
