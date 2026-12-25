'use strict';

// Codeforces 제출 감지(scripts/codeforces/codeforces.js)를 vm 에 로드하고, API·제출 페이지 받기(fetch)와 업로드를 가짜로 바꿔 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const CODE = '#include <bits/stdc++.h>\nint main() { return 1 < 2 && 3 > 2; }\n';
const SUBMISSION = {
  id: 400000001,
  contestId: 4,
  creationTimeSeconds: Math.floor(Date.now() / 1000) - 60,
  problem: { contestId: 4, index: 'A', name: 'Watermelon', type: 'PROGRAMMING', rating: 800, tags: ['brute force', 'math'] },
  author: { contestId: 4, members: [{ handle: 'me' }], participantType: 'PRACTICE', ghost: false },
  programmingLanguage: 'C++20 (GCC 13-64)',
  verdict: 'OK',
  timeConsumedMillis: 62,
  memoryConsumedBytes: 102400,
};
/** 제출 페이지는 코드를 HTML 로 이스케이프해 <pre id="program-source-text"> 에 싣는다 */
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SOURCE_PAGE = `<html><body><pre id="program-source-text" class="prettyprint lang-cpp linenums program-source">${escapeHtml(CODE)}</pre></body></html>`;
const ok = (result) => ({ status: 'OK', result });

/** 예약된 작업(프로미스 체인)이 끝날 때까지 기다린다 */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/**
 * @param {string} url - 열린 화면의 경로와 질의
 * @param {Array<object>} statuses - user.status 를 부를 때마다 차례로 돌려줄 응답
 */
async function loadCodeforces(url, statuses, { handle = 'me', page = SOURCE_PAGE, response = { ok: true, status: 200, headers: new Headers() } } = {}) {
  const [pathname, search = ''] = url.split('?');
  const fetched = [];
  const uploaded = [];
  const errors = [];
  const toasts = [];
  const context = vm.createContext({
    console: { log() {}, warn() {}, error: (...args) => errors.push(args) },
    document: { querySelector: (selector) => (selector === '.lang-chooser a[href^="/profile/"]' && handle ? { textContent: ` ${handle} ` } : null) },
    location: { pathname, search: search && `?${search}` },
    URLSearchParams,
    /* 실제 DOMParser 대신 pre 의 글만 읽는다 */
    DOMParser: class {
      parseFromString(html) {
        const found = /<pre id="program-source-text"[^>]*>([\s\S]*?)<\/pre>/.exec(html);
        return { querySelector: () => (found ? { textContent: found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') } : null) };
      }
    },
    setTimeout: (fn) => fn(), // 다시 보기 전의 기다림을 건너뛴다
    chrome: { runtime: { id: 'test' } },
    fetch: async (target) => {
      fetched.push(target);
      if (target.startsWith('/api/')) {
        const body = statuses.shift();
        return { ok: body.status === 'OK', status: body.status === 'OK' ? 200 : 400, json: async () => body };
      }
      return { ...response, text: async () => page };
    },
    checkEnable: async () => true,
    getToken: async () => 'token',
    getHook: async () => 'owner/repo',
    buildDirectory: async (platform, variables) => variables._defaultDir,
    uploadUnlessSame: async (bojData) => uploaded.push(bojData),
    uploadOrThrow: async () => {},
    Toast: class {
      static raiseToast(message, duration, link) {
        toasts.push({ message, link: link && { ...link } }); // vm 안에서 만든 객체는 프로토타입이 달라 deepEqual 이 실패한다
      }
    },
    ToastType: {},
  });
  for (const file of ['scripts/util.js', 'scripts/utils/pathTemplate.js', 'scripts/codeforces/variables.js', 'scripts/codeforces/parsing.js', 'scripts/codeforces/codeforces.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  await settle();
  return { fetched, uploaded, errors, toasts };
}

const STATUS_URL = '/api/user.status?handle=me&from=1&count=50';

test('내 제출 목록에서 채점 중이면 다시 보고, 정답이 되면 제출 페이지에서 코드를 읽어 한 번만 올린다', async () => {
  const { fetched, uploaded, errors } = await loadCodeforces('/contest/4/my', [ok([{ ...SUBMISSION, verdict: 'TESTING' }]), ok([SUBMISSION]), ok([SUBMISSION])]);
  assert.deepEqual(errors, []);
  assert.deepEqual(fetched, [STATUS_URL, STATUS_URL, '/contest/4/submission/400000001']);
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].code, CODE);
  assert.equal(uploaded[0].problemId, '4A');
});

test('문제집에서 낸 제출의 목록(/problemset/status?my=on)도 본다', async () => {
  const { fetched, uploaded } = await loadCodeforces('/problemset/status?my=on', [ok([SUBMISSION])]);
  assert.deepEqual(fetched, [STATUS_URL, '/contest/4/submission/400000001']);
  assert.equal(uploaded.length, 1);
});

test('내 제출 목록이 아니거나 로그인하지 않았으면 아무것도 받지 않는다', async () => {
  assert.deepEqual((await loadCodeforces('/contest/4/problem/A', [ok([SUBMISSION])])).fetched, []);
  assert.deepEqual((await loadCodeforces('/problemset/status', [ok([SUBMISSION])])).fetched, []);
  assert.deepEqual((await loadCodeforces('/contest/4/my', [ok([SUBMISSION])], { handle: null })).fetched, []);
});

test('대회 중에 낸 제출은 제출 페이지도 받지 않고, 채점 중이어도 API 를 다시 부르지 않는다', async () => {
  const contestant = { ...SUBMISSION, author: { ...SUBMISSION.author, participantType: 'CONTESTANT' } };
  const { fetched, uploaded } = await loadCodeforces('/contest/4/my', [ok([contestant])]);
  assert.deepEqual(fetched, [STATUS_URL]);
  assert.deepEqual(uploaded, []);

  const judging = await loadCodeforces('/contest/4/my', [ok([{ ...contestant, verdict: 'TESTING' }, { ...SUBMISSION, id: 400000002, problem: { ...SUBMISSION.problem, contestId: 100001 }, verdict: 'TESTING' }])]);
  assert.deepEqual(judging.errors, []);
  assert.deepEqual(judging.fetched, [STATUS_URL]);
});

test('API 가 실패를 돌려주면 조금 뒤에 다시 보고, 코드를 읽지 못하면 토스트로 알린다', async () => {
  // 다른 탭이 2초 안에 API 를 불렀을 때
  const limited = await loadCodeforces('/contest/4/my', [{ status: 'FAILED', comment: 'Call limit exceeded' }, ok([SUBMISSION])]);
  assert.equal(limited.errors.length, 1);
  assert.match(String(limited.errors[0][1]), /Call limit exceeded/);
  assert.deepEqual(limited.fetched, [STATUS_URL, STATUS_URL, '/contest/4/submission/400000001']);
  assert.equal(limited.uploaded.length, 1);

  const unreadable = await loadCodeforces('/contest/4/my', [ok([SUBMISSION])], { page: '<html><body>Just a moment...</body></html>' });
  assert.deepEqual(unreadable.uploaded, []);
  assert.equal(unreadable.toasts.length, 1);
  assert.deepEqual(unreadable.toasts, [{ message: 'Codeforces 4A 풀이를 GitHub 에 올리지 못했습니다: 제출한 코드를 읽지 못했습니다', link: undefined }]);
});

test('제출 페이지가 Cloudflare 보안 확인 응답이면, 어느 문제인지와 할 일을 제출 페이지 링크와 함께 토스트로 알린다', async () => {
  const challenge = { ok: false, status: 403, headers: new Headers({ 'Content-Type': 'text/html; charset=UTF-8', 'Cf-Mitigated': 'challenge' }) };
  const { uploaded, toasts } = await loadCodeforces('/contest/4/my', [ok([SUBMISSION])], { page: '<html><head><title>Just a moment...</title></head><body></body></html>', response: challenge });
  assert.deepEqual(uploaded, []);
  assert.deepEqual(toasts, [{
    message: 'Codeforces 4A 풀이를 GitHub 에 올리지 못했습니다: Cloudflare 보안 확인이 제출 페이지 요청을 막았습니다. 제출 페이지를 한 번 열어 확인을 마친 뒤 이 목록을 새로 고치면 다시 올립니다.',
    link: { href: '/contest/4/submission/400000001', text: '제출 페이지 열기' },
  }]);
});

test('보안 확인 헤더가 없는 실패는 상태 코드를 그대로 알리고 링크를 넣지 않는다', async () => {
  const forbidden = await loadCodeforces('/contest/4/my', [ok([SUBMISSION])], { response: { ok: false, status: 403, headers: new Headers() } });
  assert.deepEqual(forbidden.uploaded, []);
  assert.deepEqual(forbidden.toasts, [{ message: 'Codeforces 4A 풀이를 GitHub 에 올리지 못했습니다: 제출 페이지를 받지 못했습니다 (403)', link: undefined }]);
});

test('토스트는 링크를 글 뒤에 a 요소로 붙여 새 탭에서 열고, 링크가 없으면 글만 싣는다', () => {
  const made = [];
  const document = {
    body: { appendChild() {} },
    getElementsByClassName: () => [],
    createElement: (tag) => {
      const el = { tag, style: {}, children: [], append: (...nodes) => el.children.push(...nodes), appendChild: (node) => el.children.push(node), addEventListener() {} };
      made.push(el);
      return el;
    },
  };
  const context = vm.createContext({ document, setTimeout() {}, log() {} });
  vm.runInContext(source('scripts/toast.js'), context, { filename: 'scripts/toast.js' });
  const Toast = vm.runInContext('Toast', context);
  const messageOf = () => made.filter((el) => el.className === 'message-container').pop();

  Toast.raiseToast('올리지 못했습니다.', 15000, { href: '/contest/4/submission/400000001', text: '제출 페이지 열기' });
  const [space, anchor] = messageOf().children;
  assert.equal(messageOf().textContent, '올리지 못했습니다.');
  assert.equal(space, ' ');
  assert.deepEqual([anchor.tag, anchor.href, anchor.target, anchor.textContent], ['a', '/contest/4/submission/400000001', '_blank', '제출 페이지 열기']);

  Toast.raiseToast('올리지 못했습니다.');
  assert.deepEqual(messageOf().children, []);
});
