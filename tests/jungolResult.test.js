'use strict';

// 정올 채점 결과창 처리(scripts/jungol/jungol.js)를 vm 에 로드하고, 정올 페이지 받기와 업로드를 가짜로 바꿔 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, directoryStubs } = require('./helpers/source.js');
const { uploadStubs } = require('./helpers/uploadStubs.js');

const ME = { id: 7, handle: 'me' };
const DETAIL = {
  m_reason: 'AC',
  m_time: 3,
  m_memory: 0,
  language: 'CPP',
  source: [{ source: 'int main(){}\n' }],
  problemId: 1001,
  additional: { time: 1, contestId: null },
  problemInfo: { title: '강아지와 병아리', tier: { tier: 3 }, fTier: null },
};

/** 정올 페이지에 실린 데이터와 같은 모양: [{ type: 'data', data: { 이름: { data } } }] */
const nodes = (loaded) => [{ type: 'data', data: Object.fromEntries(Object.entries(loaded).map(([key, data]) => [key, { data }])) }];

/**
 * pages: 주소 → 받을 때마다 차례로 돌려줄 데이터 목록
 * upload: 업로드의 결과 (helpers/uploadStubs.js)
 */
function loadJungol(pages, upload) {
  const fetched = [];
  const errors = [];
  const events = []; // 결과창에 적은 줄과 토스트를 일어난 차례로
  const { uploaded, stubs } = uploadStubs(upload, events);
  /* 결과창: 상태 줄에 적는 글자와 붙이는 링크를 events 에 남긴다 */
  const status = {
    dataset: {},
    set textContent(text) {
      events.push(['status', this.dataset.state, text]);
    },
    append: (space, link) => events.push(['link', link.href]),
  };
  const dialog = { querySelector: (selector) => (selector === '.BaekjoonHub_status' ? status : null) };
  const context = vm.createContext({
    console: { log() {}, warn() {}, error: (...args) => errors.push(args) },
    document: { body: {}, querySelector: () => null, createElement: () => ({ dataset: {}, append() {} }) },
    location: { pathname: '/problem/1001' },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: (fn) => fn(), // 다시 보기 전의 기다림을 건너뛴다
    chrome: { runtime: { id: 'test' } },
  });
  for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', 'scripts/upload.js', 'scripts/jungol/variables.js', 'scripts/jungol/parsing.js', 'scripts/jungol/jungol.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  Object.assign(context, {
    checkEnable: async () => true,
    getHook: async () => 'owner/repo',
    ...directoryStubs,
    fetchLoaded: async (url) => {
      fetched.push(url);
      return nodes(pages[url].shift());
    },
    ...stubs,
  });
  return { context, fetched, uploaded, errors, events, dialog };
}

test('채점 중이던 제출을 다시 볼 때 그사이 낸 다음 제출이 아니라 같은 제출을 번호로 찾아 올린다', async () => {
  const { context, fetched, uploaded, errors } = loadJungol({
    '/submission?problem=1001': [{ '$/account/my': ME, '$/submission?problem=1001': { list: [{ id: 11, r: 'PD', accountInfo: { id: 7 } }] } }],
    // 다시 볼 때는 11번이 정답이 되었고, 그 위에 같은 문제의 오답 12번이 새로 있다
    '/submission?problem=1001&account=me': [
      { '$/account/my': ME, '$/submission?problem=1001&account=me': { list: [{ id: 12, r: 'WA', accountInfo: { id: 7 } }, { id: 11, r: 'AC', accountInfo: { id: 7 } }] } },
    ],
    '/problem/1001/submission?sid=11': [{ '$/account/my': ME, '$/submission/11': DETAIL }],
  });

  await context.handleResult({ querySelector: () => null }, '1001');

  assert.deepEqual(errors, []);
  assert.deepEqual(fetched, ['/submission?problem=1001', '/submission?problem=1001&account=me', '/problem/1001/submission?sid=11']);
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].code, 'int main(){}\n');
  assert.equal(uploaded[0].problemId, '1001');
});

test('정올 제출자 u handle로 내 제출을 찾아 올린다', async () => {
  const { context, uploaded, errors } = loadJungol({
    '/submission?problem=1001': [{ '$/account/my': ME, '$/submission?problem=1001': { list: [{ id: 11, u: 'me', r: 'AC' }] } }],
    '/problem/1001/submission?sid=11': [{ '$/submission/11': DETAIL }],
  });
  await context.handleResult({ querySelector: () => null }, '1001');
  assert.deepEqual(errors, []);
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].problemId, '1001');
});

const ACCEPTED_PAGES = () => ({
  '/submission?problem=1001': [{ '$/account/my': ME, '$/submission?problem=1001': { list: [{ id: 11, r: 'AC', accountInfo: { id: 7 } }] } }],
  '/problem/1001/submission?sid=11': [{ '$/submission/11': DETAIL }],
});
const LOADING = ['status', 'loading', 'BaekjoonHub: GitHub 에 올리는 중…'];
const LINK = ['link', `https://github.com/owner/repo/tree/main/${encodeURIComponent('정올')}/Bronze/1001.%E2%80%85${encodeURIComponent('강아지와')}%E2%80%85${encodeURIComponent('병아리')}`];

test('올린 결과를 결과창에 적고 나서 토스트로 알린다: 새로 커밋했을 때만 성공 토스트, 같은 코드면 결과창에만 적는다', async () => {
  const committed = loadJungol(ACCEPTED_PAGES());
  await committed.context.handleResult(committed.dialog, '1001');
  assert.deepEqual(committed.events, [LOADING, ['status', 'done', 'BaekjoonHub: GitHub 에 올렸습니다.'], LINK, ['정올 1001번 풀이를 GitHub 에 올렸습니다.', 'Succes', 5000]]);
  assert.deepEqual(committed.errors, []);

  const same = loadJungol(ACCEPTED_PAGES(), 'same');
  await same.context.handleResult(same.dialog, '1001');
  assert.deepEqual(same.events, [LOADING, ['status', 'done', 'BaekjoonHub: 같은 코드가 이미 GitHub 에 올라가 있습니다.'], LINK]);
});

test('올리지 못하면 이유를 결과창과 토스트에 적고 콘솔에 남긴다', async () => {
  const error = new Error('Not Found');
  const { context, dialog, events, errors } = loadJungol(ACCEPTED_PAGES(), error);
  await context.handleResult(dialog, '1001');
  // 결과창의 줄과 토스트는 같은 틱에 나온다. 둘의 차례는 보지 않는다
  assert.deepEqual(events.filter((event) => Array.isArray(event)), [LOADING, ['status', 'failed', 'BaekjoonHub: GitHub 에 올리지 못했습니다. (Not Found)']]);
  assert.deepEqual(events.filter((event) => typeof event === 'string'), ['정올 풀이를 GitHub 에 올리지 못했습니다: Not Found']);
  assert.deepEqual(errors, [['[BaekjoonHub] 정올 업로드 중 오류가 발생했습니다.', error]]);
});
