'use strict';

// DOJ 제출 감지(scripts/doj/doj.js)를 vm 에 로드하고, 내 제출 목록·문제 정보·제출 상세 받기(fetch)와 업로드를 가짜로 바꿔 확인한다.
// 올릴 제출을 고르는 기준과 제출 상세 페이지에서 코드를 읽는 것은 dojParsing.test.js 가 본다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, directoryStubs } = require('./helpers/source.js');
const { uploadStubs } = require('./helpers/uploadStubs.js');

const SUBMISSION = {
  id: 'cmsubmission0000000000001',
  verdict: 'ACCEPTED',
  createdAt: new Date(Date.now() - 60 * 1000).toISOString(), // 1분 전에 낸 제출
  problemDisplayId: 1,
  problemTitle: 'Lemon Game',
  maxExecutionTimeMs: 4,
  maxMemoryBytes: 4448256,
  language: 'cpp17',
};
const PROBLEM = { displayId: 1, titles: { ko: '레몬 게임 (Easy)' }, difficulty: 6 };

/** 예약된 작업(프로미스 체인)이 끝날 때까지 기다린다 */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** 내 제출 목록(/ko/submissions)을 연 것처럼 한다. upload 는 업로드의 결과 (helpers/uploadStubs.js) */
async function loadDoj({ hook = 'owner/repo', upload } = {}) {
  const fetched = [];
  const errors = [];
  const { uploaded, toasts, stubs } = uploadStubs(upload);
  const context = vm.createContext({
    console: { log() {}, warn() {}, error: (...args) => errors.push(args) },
    window: { addEventListener() {}, removeEventListener() {} },
    document: { body: {} },
    location: { pathname: '/ko/submissions' },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout: () => 0,
    clearTimeout() {},
    TextEncoder,
    chrome: { runtime: { id: 'test' } },
    fetch: async (url) => {
      fetched.push(url);
      if (url.startsWith('/api/my-submissions')) return { ok: true, status: 200, json: async () => ({ submissions: [SUBMISSION] }) };
      if (url.startsWith('/api/v1/problems/')) return { ok: true, status: 200, json: async () => ({ problem: PROBLEM }) };
      return { ok: true, status: 200, text: async () => '' };
    },
    getObjectFromLocalStorage: async () => true, // 팝업의 스위치가 켜져 있다 (enable.js)
    getToken: async () => 'token',
    getHook: async () => hook,
    ...directoryStubs,
  });
  for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', 'scripts/enable.js', 'scripts/upload.js', 'scripts/doj/variables.js', 'scripts/doj/parsing.js', 'scripts/doj/doj.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  // upload.js · parsing.js 가 선언한 뒤에 바꾼다 (진입점은 첫 await 에서 멈춰 있다)
  Object.assign(context, stubs, { findDojCode: () => 'int main() {}\n' });
  await settle();
  return { fetched, uploaded, errors, toasts };
}

test('내 제출 목록을 열면 방금 맞은 제출의 문제 정보와 제출 상세를 한 번씩 받아 올리고, 새로 커밋했을 때만 성공 토스트를 띄운다', async () => {
  const committed = await loadDoj();
  assert.deepEqual(committed.fetched, ['/api/my-submissions?locale=ko&limit=8', '/api/v1/problems/1', `/ko/submissions/${SUBMISSION.id}`]);
  assert.deepEqual([committed.uploaded.length, committed.uploaded[0].problemId, committed.uploaded[0].code], [1, '1', 'int main() {}\n']);
  assert.deepEqual(committed.toasts, [['DOJ 1번 풀이를 GitHub 에 올렸습니다.', 'Succes', 5000]]);
  assert.deepEqual(committed.errors, []);

  const same = await loadDoj({ upload: 'same' });
  assert.equal(same.uploaded.length, 1);
  assert.deepEqual(same.toasts, []);
});

test('올리지 못하면 이유를 담은 토스트를 띄우고 콘솔에 남긴다', async () => {
  const error = new Error('Not Found');
  const { toasts, errors } = await loadDoj({ upload: error });
  assert.deepEqual(toasts, ['DOJ 풀이를 GitHub 에 올리지 못했습니다: Not Found']);
  assert.deepEqual(errors, [['[BaekjoonHub] DOJ 업로드 중 오류가 발생했습니다.', error]]);
});

test('저장소가 연결되어 있지 않으면 받지도 않는다', async () => {
  const { fetched, toasts } = await loadDoj({ hook: null });
  assert.deepEqual(fetched, []);
  assert.deepEqual(toasts, []);
});
