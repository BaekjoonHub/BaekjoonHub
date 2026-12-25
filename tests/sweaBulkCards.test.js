// SWEA 전체 업로드: 제출 목록 카드·제출 이력·코드 상세 파싱과 공통 흐름(uploadAll.js 의 uploadAllSolved)까지 실제 코드로 돌린다.
// 전체 업로드의 일시정지와 성공 뒤 새로 고침은 일부러 검증하지 않는다 (업로드 결과와 무관한 화면 동작).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source: readSource } = require('./helpers/source.js');

const source = readSource('scripts/swexpertacademy/parsing.js');
const context = vm.createContext({});
vm.runInContext(source, context);

function element(text, attrs = {}) {
  return { textContent: text, getAttribute: (name) => attrs[name] || null };
}
function card(id, title, level, contestId) {
  const fields = {
    '.week_text a[onclick*="fn_move_prob"]': element(title, { onclick: `fn_move_prob('${contestId}','N','CODE')` }),
    '.week_num': element(`${id}.`),
    '.badge': element(level),
  };
  return { querySelector: (selector) => fields[selector] || null };
}

test('SWEA 카드형 제출 목록에서 문제 정보와 영숫자 contestProbId를 읽는다', () => {
  const cards = [card(1989, '초심자의 회문 검사', 'D2', 'AV5PyTLqAf4DFAUq'), card(1859, '백만 장자 프로젝트', 'D2', 'AV5LrsUaDxcDFAXc')];
  const root = { querySelectorAll: (selector) => selector === '#submitProb .widget-box-sub' ? cards : [] };
  const result = context.parseSolvedProblemCardsSWEA(root);
  assert.equal(result.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(result[0])), {
    problemId: '1989', contestProbId: 'AV5PyTLqAf4DFAUq', title: '초심자의 회문 검사', level: 'D2',
  });
});

test('SWEA 제출 이력에서 다른 사람의 Pass를 건너뛰고 내 Pass만 고른다', () => {
  function submission(name, result) {
    const fields = { '.club_name .name': element(name), '.info .txt-success': result === 'Pass' ? element(result) : null };
    return { querySelector: (selector) => fields[selector] || null };
  }
  const cards = [submission('other', 'Pass'), submission('my-user', 'Fail'), submission('my-user', 'Pass')];
  const root = { querySelectorAll: () => cards };
  assert.equal(context.findMyPassedSubmissionSWEA(root, 'my-user'), cards[2]);
});

test('전체 업로드 버튼은 SWEA 검색 폼(searchForm)을 제출하지 않고 전체 업로드를 시작한다', async () => {
  let onClick;
  let uploads = 0;
  let prevented = false;
  const button = { style: {}, addEventListener: (type, listener) => { onClick = listener; } };
  const ctx = vm.createContext({
    document: { querySelector: () => ({ appendChild() {} }), createElement: () => button },
    isNull: (value) => value == null,
    confirmModal: async () => true,
  });
  // 버튼의 아이콘과 확인 질문은 uploadAll.js 의 uploadAllIcon · confirmUploadAll 이 만든다
  for (const file of ['uploadAll.js', 'swexpertacademy/util.js']) vm.runInContext(readSource(`scripts/${file}`), ctx);
  ctx.insertUploadAllButton(() => { uploads += 1; });
  assert.equal(button.type, 'button');
  await onClick({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(uploads, 1);
});

function listPage(cards, total, pageSize) {
  return {
    querySelectorAll: (selector) => selector === '#submitProb .widget-box-sub' ? cards : [],
    querySelector: (selector) => ({
      'h4.club_box_tit span': element(String(total)),
      'select[name="rowNum"]': { value: String(pageSize) },
    })[selector] || null,
  };
}

function paginationContext(pages, total) {
  const requested = [];
  const ctx = vm.createContext({
    document: listPage(pages[1], total, 2),
    location: new URL('https://swexpertacademy.com/main/userpage/code/userCode.do?userId=test&pageIndex=2'),
    URL, URLSearchParams,
    fetch: async (url) => {
      const params = new URL(url).searchParams;
      requested.push(Number(params.get('pageIndex')));
      assert.equal(params.get('userId'), 'test');
      assert.equal(params.get('rowNum'), '2');
      return { ok: true, text: async () => params.get('pageIndex') };
    },
    DOMParser: class { parseFromString(page) { return listPage(pages[Number(page) - 1], total, 2); } },
  });
  vm.runInContext(source, ctx);
  return { ctx, requested };
}

test('전체 페이지의 카드 수를 먼저 확인하고 Problem Box의 중복 문제를 제거한다', async () => {
  const a = card(1959, '두 개의 숫자열', 'D2', 'abc');
  const b = card(1989, '초심자의 회문 검사', 'D2', 'def');
  const { ctx, requested } = paginationContext([[a, b], [a, a], [b]], 5);
  const result = await ctx.findAllSolvedProblemsSWEA();
  assert.deepEqual(Array.from(result, (item) => item.problemId).sort(), ['1959', '1989']);
  assert.deepEqual(requested, [1, 3]);
});

test('중복 문제를 허용해도 실제로 카드를 덜 읽은 경우에는 실패한다', async () => {
  const a = card(1959, '두 개의 숫자열', 'D2', 'abc');
  const { ctx } = paginationContext([[a, a], [a]], 4);
  await assert.rejects(ctx.findAllSolvedProblemsSWEA(), /4개 중 3개만/);
});

function submissionContext({ passed = true, code = 'a[b[i]]>0', historyStatus = 200, detailStatus = 200 } = {}) {
  const requests = [];
  const errors = [];
  const fields = {
    '.club_name .name': element('my-user'),
    '.info .txt-success': passed ? element('Pass') : null,
    'a[href*="codeview("]': element('', { href: "javascript:codeview('history-123')" }),
  };
  const submission = {
    querySelector: (selector) => fields[selector] || null,
    querySelectorAll: () => ['PYTHON', '62,720  kb', '100 ms', '30'].map((text) => ({ querySelector: () => element(text) })),
  };
  // DOMParser decodes &gt; in <textarea class="brush:cpp">a[b[i]]&gt;0</textarea> into .value.
  const textarea = { value: code, textContent: code };
  const codeWrap = { textContent: code, querySelector: (selector) => selector === 'textarea' ? textarea : null };
  const ctx = vm.createContext({
    URLSearchParams,
    location: { origin: 'https://swexpertacademy.com' },
    console: { error: (...args) => errors.push(args) },
    isNull: (value) => value == null,
    getNickname: () => 'my-user',
    languages: {}, resolveLanguageExtension: () => 'py',
    fetch: async (url, options) => {
      requests.push({ url, options });
      const history = url.endsWith('problemSubmitHistory.do');
      const status = history ? historyStatus : detailStatus;
      return { ok: status === 200, status, text: async () => history ? 'history' : 'detail' };
    },
    DOMParser: class {
      parseFromString(html) {
        return html === 'history'
          ? { querySelectorAll: () => [submission] }
          : { querySelector: (selector) => selector === '.code_wrap' ? codeWrap : null };
      }
    },
  });
  vm.runInContext(source, ctx);
  ctx.makeData = async (data) => data;
  return { ctx, requests, errors };
}

const problem = { problemId: '1959', contestProbId: 'abc', title: '두 개의 숫자열', level: 'D2' };

test('상세 textarea의 중첩 인덱스, CDATA 모양의 문자열과 공백을 원문 그대로 보존한다', async () => {
  const code = '  if a[b[i]]>0:\n    print("<![CDATA[test]]>")\n';
  const { ctx, requests } = submissionContext({ code });
  const result = await ctx.fetchSWEASubmissionCode(problem);
  assert.equal(result.status, 'success');
  assert.equal(result.data.code, code);
  assert.equal(result.data.memory, '62,720 KB', '값 안의 이어진 공백은 단건 업로드처럼 한 칸으로 줄인다 (#426)');
  assert.equal(requests[1].options.method, 'POST');
  assert.equal(requests[1].options.body.get('contestHistoryId'), 'history-123');
});

test('내 Pass가 없으면 상세 요청 없이 건너뛰고(skipped), 실제 조회 실패는 그와 구분해 failed 로 알린다', async () => {
  const cases = [
    [{ passed: false }, 'skipped', 0],
    [{ historyStatus: 503 }, 'failed', 1],
    [{ detailStatus: 503 }, 'failed', 1],
    [{ code: '   ' }, 'failed', 1],
  ];
  for (const [options, status, errorCount] of cases) {
    const { ctx, requests, errors } = submissionContext(options);
    const result = await ctx.fetchSWEASubmissionCode(problem);
    const name = JSON.stringify(options);
    assert.equal(result.status, status, name);
    assert.equal(result.problemId, '1959', name);
    assert.equal(errors.length, errorCount, `${name}: 오류 기록 수`);
    if (status === 'skipped') assert.equal(requests.length, 1, `${name}: 상세 요청을 보내지 않는다`);
  }
});

/** 전체 업로드의 공통 흐름(uploadAll.js 의 uploadAllSolved)까지 실제 코드로 돌린다. 결과는 진행 모달의 finish 로 받는다. */
function bulkContext(results) {
  const commits = [];
  const recorded = [];
  const finished = []; // [문구, 옵션]
  let progress = 0;
  const ctx = vm.createContext({
    console: { error() {}, warn() {} },
    TextEncoder,
    JSZip: class { constructor() { this.files = {}; } file() { return this; } },
    GitHub: class {
      async getReference() {}
      async commitTreeItems(branch, items) { commits.push(items); }
    },
    updateLocalStorageStats: async () => ({ branches: { 'my/repo': 'main' } }),
    getHook: async () => 'my/repo', getToken: async () => 'test',
    getSaveExamplesOption: async () => false,
    findAllSolvedProblemsSWEA: async () => results.map((result, index) => ({ problemId: result.problemId || result.data.problemId, index })),
    fetchSWEASubmissionCode: async ({ index }) => results[index],
    recordUploadInStats: async (hook, branch, items) => recorded.push(items),
    progressModal: () => ({
      update: ({ value }) => { if (value !== undefined) progress = value; },
      running: async () => {},
      finish: (message, options) => finished.push([message, options]),
    }),
    location: { reload() {} },
  });
  for (const file of ['util.js', 'utils/pathTemplate.js', 'upload.js', 'uploadAll.js', 'swexpertacademy/uploadfunctions.js']) vm.runInContext(readSource(`scripts/${file}`), ctx);
  return { ctx, commits, recorded, finished, progress: () => progress };
}

const validResult = { status: 'success', data: { problemId: '1959', directory: 'SWEA/D2/1959', fileName: 'solution.py', code: 'a[b[i]]>0', readme: '# 1959' } };

test('addBulkFiles 는 같은 파일을 zip 과 커밋 트리 양쪽에 같은 경로로 넣는다', () => {
  const zipped = [];
  const tree = [];
  const zip = { file: (name, content) => zipped.push([name, content]) };
  bulkContext([]).ctx.addBulkFiles(zip, tree, 'SWEA/D2/1959', [['a.py', 'x'], ['README.md', 'y']]);
  assert.deepEqual(zipped, [['SWEA/D2/1959/a.py', 'x'], ['SWEA/D2/1959/README.md', 'y']]);
  assert.deepEqual(tree.map((item) => [item.path, item.content, item.mode, item.type]), zipped.map((file) => [...file, '100644', 'blob']));
});

test('Pass 없음과 요청 실패가 섞여 있어도 정상 코드는 커밋하고 제외된 문제 번호와 이유를 알린다', async () => {
  const s = bulkContext([validResult, { status: 'skipped', problemId: '1989' }, { status: 'failed', problemId: '2072' }]);
  await s.ctx.uploadAllSolvedProblem();
  assert.equal(s.commits.length, 1);
  assert.equal(s.commits[0].length, 2);
  assert.equal(s.commits[0][0].content, 'a[b[i]]>0');
  assert.equal(s.recorded.length, 1);
  const [message, options] = s.finished[0];
  assert.equal(message, '1개 문제를 GitHub에 올렸습니다. 2개는 가져오지 못했습니다.');
  assert.deepEqual(Array.from(options.details), ['1989: Pass 한 제출을 찾지 못했습니다.', '2072: 제출 코드를 가져오지 못했습니다.']);
  assert.equal(typeof options.onRetry, 'function');
  assert.equal(options.failed, undefined);
  assert.equal(s.progress(), 3);
});

test('모든 문제가 제외되면 빈 커밋이나 "이미 모두 올라가 있습니다" 대신 실패와 제외 사유를 알린다', async () => {
  const s = bulkContext([{ status: 'skipped', problemId: '1989' }, { status: 'failed', problemId: '2072' }]);
  await s.ctx.uploadAllSolvedProblem();
  assert.equal(s.commits.length, 0);
  assert.equal(s.recorded.length, 0);
  const [message, options] = s.finished[0];
  assert.equal(message, '문제를 하나도 가져오지 못했습니다.');
  assert.equal(options.failed, true);
  assert.match(options.details.join(' '), /1989.*2072/);
  assert.equal(options.onClose, null, '올린 것이 없으면 새로 고치지 않는다');
});

test('자동 업로드는 SWEA 코드 저장이 끝난 뒤 파싱을 시작한다: parseCode 는 저장이 끝나야 끝난다', async () => {
  let finishSave;
  let saved;
  const contestInput = { value: 'abc' };
  const elements = { 'div.problem_box > h3': { innerText: '1859. 백만 장자 프로젝트' }, '#textSource': { value: 'class Solution {}' } };
  const context = vm.createContext({
    getObjectFromLocalStorage: async () => ({}),
    saveObjectInLocalStorage: (obj) => new Promise((resolve) => { finishSave = () => { saved = obj; resolve(); }; }),
    CustomEvent: class {},
    document: {
      querySelector: (selector) => elements[selector],
      querySelectorAll: (selector) => (selector === '#contestProbId' ? [contestInput] : []),
      documentElement: { setAttribute() {}, dispatchEvent() {}, removeAttribute() {} },
    },
  });
  for (const file of ['util.js', 'swexpertacademy/storage.js', 'swexpertacademy/parsing.js']) vm.runInContext(readSource(`scripts/${file}`), context);
  const promise = context.parseCode();
  let completed = false;
  promise.then(() => { completed = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(completed, false);
  finishSave();
  assert.deepEqual({ ...(await promise) }, { problemId: '1859', contestProbId: 'abc' });
  assert.equal(completed, true);
  assert.equal(saved.swea['1859'].code, 'class Solution {}');
  assert.equal(saved.swea['1859'].contestProbId, 'abc');
});
