'use strict';

// LeetCode 제출 감지(scripts/leetcode/leetcode.js)를 vm 에 로드하고, 제출 상세 받기(fetch)와 업로드를 가짜로 바꿔 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, directoryStubs } = require('./helpers/source.js');
const { uploadStubs } = require('./helpers/uploadStubs.js');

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

/**
 * details: 제출 상세를 받을 때마다 차례로 돌려줄 submissionDetails 목록
 * upload: 업로드의 결과 (helpers/uploadStubs.js)
 */
function loadLeetcode(details, { hook = 'owner/repo', upload } = {}) {
  const fetched = [];
  const errors = [];
  const { uploaded, toasts, stubs } = uploadStubs(upload);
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
    getObjectFromLocalStorage: async () => true, // 팝업의 스위치가 켜져 있다 (enable.js)
    getToken: async () => 'token',
    getHook: async () => hook,
    ...directoryStubs,
  });
  for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', 'scripts/enable.js', 'scripts/upload.js', 'scripts/leetcode/variables.js', 'scripts/leetcode/parsing.js', 'scripts/leetcode/leetcode.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  Object.assign(context, stubs); // upload.js 가 선언한 뒤에 바꾼다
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

test('올린 결과를 토스트로 알린다: 새로 커밋했을 때만 성공 토스트, 실패하면 이유를 담은 토스트와 콘솔 기록', async () => {
  const committed = loadLeetcode([ACCEPTED]);
  await committed.navigate('/problems/two-sum/submissions/130/');
  assert.deepEqual(committed.toasts, [['LeetCode 1번 풀이를 GitHub 에 올렸습니다.', 'Succes', 5000]]);
  assert.deepEqual(committed.errors, []);

  const same = loadLeetcode([ACCEPTED], { upload: 'same' });
  await same.navigate('/problems/two-sum/submissions/131/');
  assert.equal(same.uploaded.length, 1);
  assert.deepEqual(same.toasts, []);

  // 토큰 만료는 오류의 글자가 아니라 고치는 방법으로 알린다 (uploadFailureReason)
  const expired = Object.assign(new Error('Bad credentials'), { name: 'TokenExpiredError' });
  const failed = loadLeetcode([ACCEPTED], { upload: expired });
  await failed.navigate('/problems/two-sum/submissions/132/');
  assert.deepEqual(failed.toasts, ['LeetCode 풀이를 GitHub 에 올리지 못했습니다: GitHub 토큰이 만료되었습니다. BaekjoonHub 설정에서 다시 로그인해 주세요.']);
  assert.deepEqual(failed.errors, [['[BaekjoonHub] LeetCode 업로드 중 오류가 발생했습니다.', expired]]);
});
