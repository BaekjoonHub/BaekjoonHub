// SWEA 결과창의 확인·닫기는 폼을 다시 제출해 페이지를 옮기므로, 자동 업로드가 끝날 때까지 그 클릭을 미룬다(swexpertacademy.js).
// 업로드 중 결과 버튼이 사라진 경우는 일부러 검증하지 않는다 (업로드 결과와 무관한 화면 동작).
// #431: 풀이 화면에는 아이콘을 넣을 결과 페이지 DOM 이 없어, 업로드 결과를 문제 번호가 든 토스트로 알린다(swexpertacademy/util.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

function setup({ realUpload = false } = {}) {
  let finishUpload;
  let failUpload;
  let calls = 0;
  const timers = new Map();
  const notices = [];
  let nextTimer = 0;
  const context = vm.createContext({
    window: { location: { href: 'https://swexpertacademy.com/', origin: 'https://swexpertacademy.com' } },
    document: { querySelector: () => ({ innerText: '축하합니다. Pass입니다.' }) },
    chrome: { runtime: { id: 'test-extension' } },
    console: { error() {} },
    Toast: { raiseToast: (message) => {
      const notice = { message, removed: false };
      notice.element = { remove: () => { notice.removed = true; } };
      notices.push(notice);
      return notice;
    } },
    setTimeout: (callback, delay) => { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => timers.delete(id),
    clearInterval() {}, log() {},
    checkEnable: async () => true,
    parseCode: async () => ({ contestProbId: 'abc' }),
    getNickname: () => 'my-user',
  });
  vm.runInContext(source('scripts/swexpertacademy/swexpertacademy.js'), context);
  const deferredUpload = () => {
    calls += 1;
    return new Promise((resolve, reject) => { finishUpload = resolve; failUpload = reject; });
  };
  if (realUpload) context.tryUploadInPlace = deferredUpload;
  else context.uploadSolvedResult = deferredUpload;
  let clicks = 0;
  const button = { isConnected: true, click: () => { clicks += 1; } };
  function clickEvent() {
    return {
      target: { closest: () => button },
      prevented: false,
      stopped: false,
      preventDefault() { this.prevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
    };
  }
  function elapseWaitLimit() {
    for (const [id, timer] of timers) {
      assert.equal(timer.delay, 10000);
      timers.delete(id);
      timer.callback();
    }
  }
  return { context, clickEvent, timers, notices, elapseWaitLimit, finish: (result) => finishUpload(result), fail: () => failUpload(new Error('upload failed')), calls: () => calls, clicks: () => clicks };
}

test('Pass 확인을 바로 눌러도 업로드 완료 후 한 번만 원래 클릭을 실행한다', async () => {
  const s = setup();
  const pending = s.context.handleSolvedResult();
  assert.equal(s.context.handleSolvedResult(), pending);
  assert.equal(s.calls(), 1);
  const first = s.clickEvent();
  const waiting = s.context.waitForSolvedUploadBeforeClose(first);
  const second = s.clickEvent();
  await s.context.waitForSolvedUploadBeforeClose(second);
  assert.equal(first.prevented && first.stopped, true);
  assert.equal(second.prevented && second.stopped, true);
  assert.equal(s.clicks(), 0);
  assert.equal(s.notices.length, 1);
  s.finish();
  await waiting;
  assert.equal(s.clicks(), 1);
  assert.equal(s.timers.size, 0);
  assert.equal(s.notices[0].removed, true);
  const after = s.clickEvent();
  await s.context.waitForSolvedUploadBeforeClose(after);
  assert.equal(after.prevented, false);
});

test('업로드가 실패해도 결과창을 닫을 수 있다', async () => {
  const s = setup();
  s.context.handleSolvedResult();
  const waiting = s.context.waitForSolvedUploadBeforeClose(s.clickEvent());
  s.fail();
  await waiting;
  assert.equal(s.clicks(), 1);
});

test('10초가 지나도 업로드를 끊는 강제 이동 없이 완료를 기다린다', async () => {
  const s = setup();
  s.context.handleSolvedResult();
  const waiting = s.context.waitForSolvedUploadBeforeClose(s.clickEvent());
  s.elapseWaitLimit();
  assert.equal(s.clicks(), 0);
  assert.equal(s.notices[0].removed, true);
  assert.equal(s.notices.length, 2);
  s.finish();
  await waiting;
  assert.equal(s.clicks(), 1);
  assert.equal(s.notices[1].removed, true);
});

test('10초 후 다시 누르면 이동을 허용하고 늦은 완료 때 클릭을 중복 실행하지 않는다', async () => {
  const s = setup();
  s.context.handleSolvedResult();
  const waiting = s.context.waitForSolvedUploadBeforeClose(s.clickEvent());
  s.elapseWaitLimit();
  const leave = s.clickEvent();
  await s.context.waitForSolvedUploadBeforeClose(leave);
  assert.equal(leave.prevented, false);
  assert.equal(leave.stopped, false);
  s.finish();
  await waiting;
  assert.equal(s.clicks(), 0);
});

test('제자리 업로드가 실패해 결과 페이지로 이동할 때 보류한 클릭이 이동을 덮어쓰지 않는다', async () => {
  const s = setup({ realUpload: true });
  const pending = s.context.handleSolvedResult();
  const waiting = s.context.waitForSolvedUploadBeforeClose(s.clickEvent());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(s.calls(), 1);
  s.finish(false);
  await pending;
  await waiting;
  assert.match(s.context.window.location.href, /problemSolver\.do\?contestProbId=abc&nickName=my-user&extension=BaekjoonHub/);
  assert.equal(s.clicks(), 0);
  assert.equal(s.timers.size, 0);
});

/** swexpertacademy/util.js 의 업로드 표시. resultPage 면 결과 페이지처럼 아이콘을 넣을 버튼이 있다. 토스트는 [문구, 종류] 로 모은다 */
function loadStatus({ resultPage }) {
  const toasts = [];
  const icon = { style: {}, addEventListener() {} }; // 결과 페이지에 넣은 #BaekjoonHub_progress_elem
  let inserted = null;
  const timers = new Map(); // 아직 지우지 않은 워치독
  let nextTimer = 0;
  const context = vm.createContext({
    document: {
      getElementById: (id) => (inserted && id === 'BaekjoonHub_progress_elem' ? icon : null),
      createElement: () => ({}),
      querySelector: () => (resultPage ? { prepend: (elem) => { inserted = elem; } } : null),
    },
    Toast: class { constructor(message) { toasts.push([message, 'success']); } static raiseToast(message) { toasts.push([message, 'danger']); } },
    ToastType: {},
    setTimeout: (callback) => { nextTimer += 1; timers.set(nextTimer, callback); return nextTimer; },
    clearTimeout: (id) => timers.delete(id),
    isNull: (value) => value === null || value === undefined,
    uploadedTreeUrl: () => 'https://github.com/tester/repo/tree/main/SWEA',
  });
  for (const file of ['scripts/swexpertacademy/variables.js', 'scripts/swexpertacademy/util.js']) vm.runInContext(source(file), context);
  return { context, toasts, icon, inserted: () => inserted, fire: (id) => timers.get(id)?.() };
}

test('풀이 화면은 아이콘 없이 올리고 결과를 문제 번호가 든 토스트로 알린다', () => {
  const s = loadStatus({ resultPage: false });
  s.context.markUploadFailedCSS();
  assert.deepEqual(s.toasts, [], '업로드를 시작하기 전의 실패는 알리지 않는다');
  s.context.startUpload('1959');
  assert.equal(s.inserted(), null, '화면 구석에 배지를 띄우지 않는다');
  s.context.markUploadedCSS({}, 'SWEA/D2/1959', true);
  s.context.markUploadedCSS({}, 'SWEA/D2/1959', undefined);
  s.context.markUploadFailedCSS();
  assert.deepEqual(s.toasts, [
    ['SWEA 1959번 풀이를 GitHub 에 올렸습니다.', 'success'],
    ['SWEA 1959번: 같은 코드가 이미 GitHub 에 올라가 있습니다.', 'success'],
    ['SWEA 1959번 풀이를 GitHub 에 올리지 못했습니다.', 'danger'],
  ]);
});

test('같은 풀이 화면에서 다시 Pass 하면 앞 업로드의 워치독이 새 업로드를 실패로 알리지 않는다', () => {
  const s = loadStatus({ resultPage: false });
  s.context.startUpload('1959'); // 워치독 1
  s.context.markUploadedCSS({}, 'SWEA/D2/1959', true);
  s.context.startUpload('1959'); // 워치독 2: 첫 업로드의 20초가 지나기 전에 다시 제출해 맞음
  s.fire(1); // 두 번째 업로드가 진행 중일 때 첫 업로드의 20초가 지난다
  assert.deepEqual(s.toasts, [['SWEA 1959번 풀이를 GitHub 에 올렸습니다.', 'success']]);
  s.fire(2);
  assert.deepEqual(s.toasts.at(-1), ['SWEA 1959번 풀이를 GitHub 에 올리지 못했습니다.', 'danger'], '두 번째 업로드 자신의 워치독은 그대로 실패를 알린다');
});

test('결과 페이지는 지금처럼 버튼 옆 아이콘으로 표시하고 토스트를 띄우지 않는다', () => {
  const s = loadStatus({ resultPage: true });
  s.context.startUpload('1959');
  assert.equal(s.inserted()?.id, 'BaekjoonHub_progress_anchor_element');
  s.context.markUploadedCSS({}, 'SWEA/D2/1959', true);
  assert.equal(s.icon.className, 'markuploaded');
  assert.equal(s.icon.style.cursor, 'pointer');
  s.context.markUploadFailedCSS();
  assert.equal(s.icon.className, 'markuploadfailed');
  assert.deepEqual(s.toasts, []);
});
