'use strict';

// LeetCode 제출 감지(scripts/leetcode/leetcode.js)를 vm 에 로드하고, 제출 상세 받기(fetch)와 업로드를 가짜로 바꿔 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const ACCEPTED = {
  runtimeDisplay: '3 ms',
  runtimePercentile: 87.1234,
  memoryDisplay: '18.1 MB',
  memoryPercentile: 45.5,
  code: 'class Solution: pass\n',
  timestamp: Math.floor(Date.now() / 1000) - 5,
  statusCode: 10,
  lang: { name: 'python3', verboseName: 'Python3' },
  question: { questionFrontendId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', topicTags: [{ name: 'Array' }] },
};

/** 이 자리의 응답은 HTTP 429 로 실패한다 */
const RATE_LIMITED = Symbol('429');

/** 예약된 작업(프로미스 체인)이 끝날 때까지 기다린다 */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** details: 제출 상세를 받을 때마다 차례로 돌려줄 submissionDetails 목록 */
function loadLeetcode(details, { hook = 'owner/repo' } = {}) {
  const fetched = [];
  const uploaded = [];
  const errors = [];
  const toasts = [];
  let onMutation;
  const context = vm.createContext({
    console: { log() {}, warn() {}, error: (...args) => errors.push(args) },
    document: { body: {}, cookie: 'a=1; csrftoken=TOKEN; b=2' },
    location: { pathname: '/problems/two-sum/' },
    MutationObserver: class {
      constructor(callback) {
        onMutation = callback;
      }
      observe() {}
      disconnect() {}
    },
    setTimeout: (fn) => fn(), // 다시 보기 전의 기다림을 건너뛴다
    chrome: { runtime: { id: 'test' } },
    fetch: async (url, init) => {
      fetched.push({ url, init });
      const next = details.shift();
      if (next === RATE_LIMITED) return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ data: { submissionDetails: next } }) };
    },
    checkEnable: async () => true,
    getToken: async () => 'token',
    getHook: async () => hook,
    buildDirectory: async (platform, variables) => variables._defaultDir,
    uploadUnlessSame: async (bojData) => uploaded.push(bojData),
    uploadOrThrow: async () => {},
    Toast: class {
      static raiseToast(message) {
        toasts.push(message);
      }
    },
    ToastType: {},
  });
  for (const file of ['scripts/util.js', 'scripts/utils/pathTemplate.js', 'scripts/leetcode/variables.js', 'scripts/leetcode/parsing.js', 'scripts/leetcode/leetcode.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  /** 사이트가 새로 고침 없이 주소를 바꾼 것처럼 한다 */
  const navigate = async (pathname) => {
    context.location.pathname = pathname;
    onMutation();
    await settle();
  };
  return { navigate, fetched, uploaded, errors, toasts };
}

test('제출 상세 화면으로 옮겨 가면 채점이 끝날 때까지 다시 받아, 정답을 한 번만 올린다', async () => {
  // 제출 직후 실제로 받은 순서: 채점 중(16, 시간·메모리 'N/A') 몇 번 뒤에 정답(10)
  const judging = { ...ACCEPTED, statusCode: 16, runtimeDisplay: 'N/A', memoryDisplay: 'N/A' };
  const { navigate, fetched, uploaded, errors } = loadLeetcode([judging, judging, ACCEPTED]);
  await navigate('/problems/two-sum/submissions/123/');

  assert.deepEqual(errors, []);
  assert.equal(fetched.length, 3);
  assert.equal(fetched[0].url, '/graphql/');
  assert.equal(fetched[0].init.headers['x-csrftoken'], 'TOKEN');
  assert.deepEqual(JSON.parse(fetched[0].init.body).variables, { submissionId: 123 });
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].code, ACCEPTED.code);
  assert.equal(uploaded[0].problemId, '1');

  // 다른 화면에 갔다가 같은 제출로 돌아와도 다시 받지 않는다
  await navigate('/problems/two-sum/description/');
  await navigate('/problems/two-sum/submissions/123');
  assert.equal(fetched.length, 3);
});

test('문제 화면·제출 목록·대회 화면에서는 아무것도 받지 않는다', async () => {
  const { navigate, fetched } = loadLeetcode([ACCEPTED]);
  for (const pathname of ['/problems/two-sum/description/', '/problems/two-sum/submissions/', '/contest/weekly-contest-1/problems/two-sum/submissions/123/', '/submissions/detail/123/']) {
    await navigate(pathname);
  }
  assert.deepEqual(fetched, []);
});

test('오답이면 한 번만 받고 올리지 않는다', async () => {
  const { navigate, fetched, uploaded, errors } = loadLeetcode([{ ...ACCEPTED, statusCode: 11 }]);
  await navigate('/problems/two-sum/submissions/124/');
  assert.deepEqual(errors, []);
  assert.equal(fetched.length, 1);
  assert.deepEqual(uploaded, []);
});

test('볼 수 없는 제출(로그인하지 않았거나 남의 제출)은 다시 받지 않는다', async () => {
  const { navigate, fetched, uploaded, errors } = loadLeetcode([null, ACCEPTED]);
  await navigate('/problems/two-sum/submissions/126/');
  assert.deepEqual(errors, []);
  assert.equal(fetched.length, 1);
  assert.deepEqual(uploaded, []);
});

test('제출 상세 받기가 실패하면 다시 받고, 끝내 실패하면 콘솔에만 남기고 토스트는 띄우지 않는다 (올릴 제출인지 모르므로)', async () => {
  const recovered = loadLeetcode([RATE_LIMITED, ACCEPTED]);
  await recovered.navigate('/problems/two-sum/submissions/127/');
  assert.deepEqual(recovered.errors, []);
  assert.equal(recovered.fetched.length, 2);
  assert.equal(recovered.uploaded.length, 1);

  const failed = loadLeetcode(Array(7).fill(RATE_LIMITED));
  await failed.navigate('/problems/two-sum/submissions/128/');
  assert.equal(failed.fetched.length, 7);
  assert.deepEqual(failed.uploaded, []);
  assert.deepEqual(failed.toasts, []);
  assert.equal(failed.errors.length, 1);
  assert.match(String(failed.errors[0][1]), /429/);
});

test('예전 제출의 상세 화면을 열면 올리지 않고, 저장소가 연결되어 있지 않으면 받지도 않는다', async () => {
  const old = loadLeetcode([{ ...ACCEPTED, timestamp: ACCEPTED.timestamp - 3600 }]);
  await old.navigate('/problems/two-sum/submissions/100/');
  assert.equal(old.fetched.length, 1);
  assert.deepEqual(old.uploaded, []);

  const unlinked = loadLeetcode([ACCEPTED], { hook: null });
  await unlinked.navigate('/problems/two-sum/submissions/125/');
  assert.deepEqual(unlinked.fetched, []);
});
