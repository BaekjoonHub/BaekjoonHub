'use strict';

// 실제 업로드 스크립트를 SWEA 번들로 한 vm 에 로드해(tests/helpers/versionHarness.js 의 loadPlatform), 가짜 GitHub 서버와
// 메모리 chrome.storage 위에서 업로드 흐름을 검증한다.
// - SWEA 단일 업로드: 캐시된 브랜치가 사라졌거나 없을 때 기본 브랜치를 다시 조회해 한 번만 커밋하고 캐시를 고친다.
//   예전 getReference 는 복수 엔드포인트(git/refs/heads/<이름>)라, 이름이 그것으로 시작하는 다른 브랜치가 있으면
//   404 대신 배열 200 을 받아 TypeError 로 끝났다.
// - updateLocalStorageStats: 트리를 읽지 못하면(타임아웃 등) 캐시를 비우지 않고, 조회 사이 다른 탭의 기록을 살린다.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, evaluate } = require('./helpers/source.js');

const { FakeGithub, loadPlatform, solved, settle, HOOK, VERSION } = require('./helpers/versionHarness.js');

const API = `https://api.github.com/repos/${HOOK}`;
const { PROBLEM_CACHE_FORMAT } = evaluate(['scripts/baekjoon/storage.js'], ['PROBLEM_CACHE_FORMAT']);

function jsonResponse(status, body, headers = {}) {
  return { status, ok: status >= 200 && status < 300, json: async () => body, headers: { get: (name) => headers[name.toLowerCase()] ?? null } };
}

/**
 * 브랜치 여러 개를 가진 가짜 GitHub. 단수 ref 조회는 정확히 일치할 때만 200, 아니면 404 (실제 API 와 같다).
 * 복수 ref(git/refs/heads/<이름>) GET 은 다루지 않아, 코드가 그 경로를 쓰면 요청이 실패해 드러난다.
 */
function makeServer({ branches = { main: 'c0' }, defaultBranch = 'main', tree = [], onGetTree = null } = {}) {
  const state = { branches: { ...branches }, commits: {}, requests: [] };
  let seq = 0;
  const route = async (req) => {
    const { url, method, body } = req;
    state.requests.push(`${method} ${url.replace(API, '')}`);
    if (method === 'GET' && url === API) return jsonResponse(200, { default_branch: defaultBranch });
    let m = url.match(/\/git\/ref\/heads\/(.+)$/);
    if (method === 'GET' && m) {
      const sha = state.branches[m[1]];
      return sha ? jsonResponse(200, { ref: `refs/heads/${m[1]}`, object: { sha } }) : jsonResponse(404, { message: 'Not Found' });
    }
    m = url.match(/\/git\/refs\/heads\/(.+)$/);
    if (method === 'POST' && url === `${API}/git/trees`) return jsonResponse(201, { sha: 't' });
    if (method === 'POST' && url === `${API}/git/commits`) {
      seq += 1;
      state.commits[`n${seq}`] = body;
      return jsonResponse(201, { sha: `n${seq}` });
    }
    if (method === 'PATCH' && m) {
      if (!state.commits[body.sha].parents.includes(state.branches[m[1]])) return jsonResponse(422, { message: 'Update is not a fast forward' });
      state.branches[m[1]] = body.sha;
      return jsonResponse(200, { ref: `refs/heads/${m[1]}`, object: { sha: body.sha } });
    }
    if (method === 'GET' && url === `${API}/git/trees/HEAD?recursive=1`) {
      if (onGetTree) return onGetTree(req);
      return jsonResponse(200, { tree, truncated: false });
    }
    throw new Error(`unexpected request ${method} ${url}`);
  };
  return { state, route };
}

async function load(server, stats) {
  const loaded = loadPlatform(server, 'swexpertacademy', { stats });
  await settle();
  return loaded;
}

const SWEA_DATA = { code: 'print(1)\n', readme: '# readme\n', directory: 'SWEA/D2/1000. 문제', fileName: '문제.py', message: 'msg' };

test('SWEA 단일 업로드: 캐시된 브랜치가 사라졌거나 없으면 기본 브랜치를 조회해 한 번만 커밋하고 캐시를 고친다', async () => {
  for (const [label, branches, cachedBranches] of [
    // 복수 엔드포인트였다면 'master-old' 배열을 받아 TypeError 로 끝났던 경우
    ['캐시된 master 가 지워지고 같은 이름으로 시작하는 브랜치만 남음', { trunk: 'c0', 'master-old': 'c9' }, { [HOOK]: 'master' }],
    ['캐시된 브랜치가 없음', { trunk: 'c0' }, {}],
  ]) {
    const server = makeServer({ branches, defaultBranch: 'trunk' });
    const { sandbox, store } = await load(server, { version: VERSION, branches: cachedBranches, submission: {} });
    let callbackBranches = null;
    await sandbox.uploadOneSolveProblemOnGit(SWEA_DATA, (b) => { callbackBranches = b; });
    await settle();

    assert.ok(server.state.requests.includes('GET '), `${label}: 기본 브랜치를 조회한다`);
    assert.equal(server.state.requests.filter((r) => r.startsWith('GET /git/refs/')).length, 0, `${label}: ref 조회는 단수 엔드포인트로 한다`);
    assert.deepEqual(Object.keys(server.state.commits), ['n1'], `${label}: 커밋은 한 번만 만든다`);
    assert.equal(server.state.branches.trunk, 'n1', label);
    assert.equal(server.state.branches['master-old'], branches['master-old'], label);
    assert.equal(store.get('stats').branches[HOOK], 'trunk', label);
    assert.equal(callbackBranches[HOOK], 'trunk', label);
    const recorded = sandbox.getObjectDatafromPath(store.get('stats').submission, `${HOOK}/${SWEA_DATA.directory}/${SWEA_DATA.fileName}`);
    assert.equal(recorded, sandbox.calculateBlobSHA(SWEA_DATA.code), label);
  }
});

test('토큰 오류(401)는 브랜치를 다시 찾지 않고 바로 실패로 표시하며 아무것도 기록하지 않는다', async () => {
  const requests = [];
  const server = { route: async ({ url, method }) => { requests.push(`${method} ${url.replace(API, '')}`); return jsonResponse(401, { message: 'Bad credentials' }); } };
  const { sandbox, store, calls } = await load(server, { version: VERSION, branches: { [HOOK]: 'main' }, submission: {} });
  await sandbox.uploadOneSolveProblemOnGit(SWEA_DATA, () => {}); // TokenExpiredError 만 실패 표시 후 조용히 끝난다
  assert.equal(calls.failed, 1, '실패 표시를 한 번 한다');
  assert.deepEqual(requests, ['GET /git/ref/heads/main'], '기본 브랜치를 다시 찾지 않는다');
  assert.deepEqual(store.get('stats').submission, {}, '캐시에 아무것도 기록하지 않는다');
});

test('완료 콜백의 세 번째 인자는 새로 커밋했을 때만 true 다 (정올·DOJ 와 SWEA 풀이 화면이 "올렸습니다" 안내를 이 값으로 정한다)', async () => {
  // 백준은 정올·DOJ 와 같은 upload.js 의 upload 를, SWEA 는 자체 uploadSWEA 를 쓴다
  for (const platform of ['baekjoon', 'swexpertacademy']) {
    const { sandbox } = loadPlatform(new FakeGithub(), platform);
    await settle();
    const seen = [];
    for (let i = 0; i < 2; i += 1) await sandbox.uploadUnlessSame(solved(platform, 'print(1)\n'), (branches, directory, committed) => seen.push(committed), sandbox.uploadOneSolveProblemOnGit);
    assert.deepEqual(seen, [true, undefined], `${platform}: 같은 코드를 다시 올리면 커밋 없이 완료 표시만 한다`);
    // 같은 코드 검사를 거치지 않는 경로(수동 업로드, 두 탭의 동시 업로드)에서 바뀐 파일이 없어 커밋하지 않았을 때
    await sandbox.uploadOneSolveProblemOnGit(solved(platform, 'print(1)\n'), (branches, directory, committed) => seen.push(committed));
    assert.equal(seen[2], false, `${platform}: 커밋하지 않았으면 올렸다고 알리지 않는다`);
  }
});

test('uploadOrThrow(정올·DOJ·LeetCode·Codeforces 가 넘기는 업로드 함수): 토큰이나 저장소가 없으면 요청 없이 던지고, 있으면 커밋한다', async () => {
  for (const missing of ['BaekjoonHub_token', 'BaekjoonHub_hook', null]) {
    const server = new FakeGithub();
    const { sandbox, store } = loadPlatform(server, 'baekjoon');
    await settle();
    if (missing) store.delete(missing);
    const before = server.requests.length;
    const seen = [];
    const upload = sandbox.uploadOrThrow(solved('baekjoon', 'print(1)\n'), (branches, directory, committed) => seen.push(committed));
    if (missing === null) {
      await upload;
      assert.deepEqual(seen, [true]);
      continue;
    }
    await assert.rejects(upload, /연결되어 있지 않습니다/, missing);
    assert.deepEqual([seen, server.requests.length], [[], before], missing);
  }
});

test('GitHub 403: 요청 한도 초과와 토큰 문제를 서로 다른 안내로 알린다 (백준 업로드)', async () => {
  const shown = {};
  for (const [kind, headers] of [['limit', { 'x-ratelimit-remaining': '0' }], ['token', { 'x-ratelimit-remaining': '4990' }]]) {
    const { sandbox } = loadPlatform({ route: async () => jsonResponse(403, { message: 'from GitHub' }, headers) }, 'baekjoon');
    await settle();
    const toasts = [];
    sandbox.Toast = { raiseToast: (message) => toasts.push(message) };
    const upload = sandbox.uploadOneSolveProblemOnGit(solved('baekjoon', 'print(1)\n'), () => {});
    // 한도 초과는 실패로 던져 부른 쪽이 실패로 표시하고, 토큰 문제는 예전처럼 안내만 하고 끝난다
    if (kind === 'limit') await assert.rejects(upload, (error) => error.name === 'GitHubRateLimitError');
    else await upload;
    assert.equal(toasts.length, 1, kind);
    shown[kind] = toasts[0];
  }
  assert.match(shown.limit, /요청 한도/);
  assert.doesNotMatch(shown.limit, /토큰/);
  assert.match(shown.token, /토큰/);
});

/** 채점 현황 줄의 수동 업로드 버튼 */
function makeButton() {
  const classes = new Set(['bjh-manual-upload-btn', 'bjh-upload-icon']);
  return { classes, title: 'GitHub에 업로드', classList: { add: (c) => classes.add(c), remove: (...cs) => cs.forEach((c) => classes.delete(c)), contains: (c) => classes.has(c) } };
}

test('백준 수동 업로드: 토큰이나 저장소가 없으면 업로드 완료로 바꾸지 않고, 실패를 알리고 버튼을 원래대로 둔다', async () => {
  for (const missing of ['BaekjoonHub_token', 'BaekjoonHub_hook', null]) {
    const server = new FakeGithub();
    const { sandbox, store } = loadPlatform(server, 'baekjoon');
    await settle();
    if (missing) store.delete(missing);
    const toasts = [];
    sandbox.Toast = { raiseToast: (message) => toasts.push(message) };
    sandbox.findData = async () => solved('baekjoon', 'print(1)\n');
    const button = makeButton();
    const { classes } = button;
    sandbox.__item = { data: { elementId: 'solution-1' }, button };
    await vm.runInContext('manualUploadQueue.push(__item); processManualUploadQueue();', sandbox);
    await settle();
    if (missing === null) { // 대조군: 연결돼 있으면 올리고 완료로 바꾼다
      assert.ok(classes.has('bjh-upload-success'), '연결돼 있으면 업로드 완료');
      assert.deepEqual(toasts, []);
      continue;
    }
    assert.deepEqual([...classes].sort(), ['bjh-manual-upload-btn', 'bjh-upload-icon'], `${missing}: 버튼은 누르기 전 상태 그대로다`);
    assert.equal(button.title, 'GitHub에 업로드', missing);
    assert.equal(toasts.length, 1, `${missing}: 실패를 알린다`);
    assert.match(toasts[0], /연결/, missing);
    assert.deepEqual(server.requests, [], `${missing}: GitHub 에 요청하지 않는다`);
  }
});

test('저장소가 연결되지 않았을 때 토큰 값을 콘솔에 남기지 않는다', async () => {
  for (const platform of ['baekjoon', 'programmers', 'swexpertacademy']) {
    const { sandbox, store } = loadPlatform(new FakeGithub(), platform);
    await settle();
    store.set('BaekjoonHub_token', 'gho_SECRET');
    store.delete('BaekjoonHub_hook');
    const lines = [];
    for (const level of ['log', 'warn', 'error']) sandbox.console[level] = (...args) => lines.push(JSON.stringify(args));
    await sandbox.uploadOneSolveProblemOnGit(solved(platform, 'print(1)\n'), () => {});
    assert.equal(lines.length, 1, `${platform}: 올리지 않은 이유는 남긴다`);
    if (platform === 'baekjoon') await sandbox.uploadExamplesFromProblemPage([{ input: '1', output: '2' }]).catch(() => {});
    assert.doesNotMatch(lines.join('\n'), /gho_SECRET/, platform);
  }
});

test('버전이 바뀐 뒤 처음 다시 제출해도 같은 코드면 완료로 표시하고, 링크의 브랜치를 안다', async () => {
  const { directory, fileName } = solved('baekjoon', '');
  for (const [label, branchFails, expected] of [
    ['재구축에서 브랜치를 읽었다', false, 'main'],
    ['재구축에서 브랜치를 읽지 못했다', true, 'HEAD'], // github.com 의 /tree/HEAD/ 는 기본 브랜치를 보여 준다
  ]) {
    const server = new FakeGithub({ files: { [`${directory}/${fileName}`]: 'print(1)\n' } });
    const route = server.route;
    if (branchFails) server.route = async (req) => (req.url === API ? jsonResponse(500, { message: 'Server Error' }) : route(req));
    const { sandbox } = loadPlatform(server, 'baekjoon', { stats: { version: '0.9.0', branches: { [HOOK]: 'main' }, submission: {} } });
    await settle();
    const urls = [];
    await sandbox.uploadUnlessSame(solved('baekjoon', 'print(1)\n'), (branches, dir) => urls.push(sandbox.uploadedTreeUrl(branches, dir)), () => assert.fail('같은 코드는 다시 올리지 않는다'));
    assert.equal(urls.length, 1, label);
    assert.ok(urls[0].startsWith(`https://github.com/${HOOK}/tree/${expected}/`), `${label}: ${urls[0]}`);
  }
});

test('백준 수동 업로드: 토큰이 만료됐으면 안내하고, 버튼은 업로드 완료가 아니라 실패로 바뀐다', async () => {
  const { sandbox } = loadPlatform({ route: async () => jsonResponse(401, { message: 'Bad credentials' }) }, 'baekjoon');
  await settle();
  const toasts = [];
  sandbox.Toast = { raiseToast: (message) => toasts.push(message) };
  sandbox.findData = async () => solved('baekjoon', 'print(1)\n');
  const button = makeButton();
  sandbox.__item = { data: {}, button };
  await vm.runInContext('manualUploadQueue.push(__item); processManualUploadQueue();', sandbox);
  assert.deepEqual([...button.classes].sort(), ['bjh-manual-upload-btn', 'bjh-upload-fail']);
  assert.match(button.title, /업로드 실패/);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /토큰이 만료/);
});

test('백준 예제 업로드: 토큰이나 저장소가 없으면 요청 없이 던져, 버튼이 업로드 완료로 바뀌지 않는다', async () => {
  for (const missing of ['BaekjoonHub_token', 'BaekjoonHub_hook']) {
    const server = new FakeGithub();
    const { sandbox, store } = loadPlatform(server, 'baekjoon');
    await settle();
    store.delete(missing);
    await assert.rejects(sandbox.uploadExamplesFromProblemPage([{ input: '1', output: '2' }]), /연결되어 있지 않습니다/, missing);
    assert.deepEqual(server.requests, [], missing);
  }
});

test('백준 수동 업로드: 2667번처럼 추가 영역이 없는 문제도 파싱한 코드와 README를 올린다', async () => {
  const server = new FakeGithub();
  const { sandbox } = loadPlatform(server, 'baekjoon');
  await settle();
  // 2667번 공개 페이지에는 추가 영역이 없고, 예제 입출력은 있다. 설명과 코드는 대체 값이다.
  Object.assign(sandbox, {
    getProblemFromStats: async () => ({
      format: PROBLEM_CACHE_FORMAT, problemId: '2667', title: '단지번호붙이기',
      problem_description: '설명', problem_input: '입력', problem_output: '출력',
      sections: [], samples: [{ input: 'example input', output: 'example output' }],
    }),
    PROBLEM_CACHE_FORMAT,
    getSubmitCodeFromStats: async () => '// source placeholder\n',
    getSolvedACFromStats: async () => ({ titleKo: '단지번호붙이기', level: 6, tags: [] }),
    buildDirectory: async (_platform, variables) => variables._defaultDir,
  });
  for (const file of ['scripts/baekjoon/variables.js', 'scripts/baekjoon/parsing.js']) {
    vm.runInContext(source(file), sandbox, { filename: file });
  }
  const data = { problemId: '2667', submissionId: '1', result: '맞았습니다!!', language: 'Java 11', memory: '1000', runtime: '10', submissionTime: '2026년 12월 2일 10:00:00' };
  const parsed = await sandbox.findData(data);
  assert.ok(parsed, '문제 정보와 코드를 읽으면 업로드 데이터를 만든다');
  assert.deepEqual(Object.keys(parsed).filter((key) => !sandbox.isNotEmpty(parsed[key])), ['sections']);
  const button = makeButton();
  sandbox.__item = { data, button };
  await vm.runInContext('manualUploadQueue.push(__item); processManualUploadQueue();', sandbox);
  assert.equal(button.title, '업로드 완료');
  const files = server.filesAtHead();
  assert.equal(files[`${parsed.directory}/${parsed.fileName}`], parsed.code);
  assert.equal(files[`${parsed.directory}/README.md`], parsed.readme);
});

test('백준 수동 업로드: 선택 정보가 비어 있어도 올리지만, 코드나 README나 저장 경로가 없으면 올리지 않는다', async () => {
  const server = new FakeGithub();
  const { sandbox } = loadPlatform(server, 'baekjoon');
  await settle();
  for (const missing of [null, 'code', 'readme', 'directory', 'data']) {
    const data = solved('baekjoon', '// source placeholder\n', { sections: [], samples: [], submissionTime: null });
    if (missing && missing !== 'data') data[missing] = '';
    sandbox.findData = async () => missing === 'data' ? null : data;
    const button = makeButton();
    const before = server.requests.length;
    sandbox.__item = { data: {}, button };
    await vm.runInContext('manualUploadQueue.push(__item); processManualUploadQueue();', sandbox);
    assert.equal(button.title, missing ? '데이터 파싱 실패' : '업로드 완료', String(missing));
    if (missing) assert.equal(server.requests.length, before, String(missing));
  }
});

test('백준 수동 업로드: 대기 중인 버튼을 다시 눌러도 같은 제출을 한 번만 올리고, 건너뛰면 버튼을 원래대로 돌린다', async () => {
  const server = new FakeGithub();
  const { sandbox, store } = loadPlatform(server, 'baekjoon');
  await settle();
  sandbox.Toast = { raiseToast: () => {} };
  sandbox.findData = async (data) => solved('baekjoon', `print("${data.elementId}")\n`); // 제출마다 코드가 다르다
  const first = makeButton();
  const waiting = makeButton();
  sandbox.__args = [[{ elementId: 'solution-1' }, first], [{ elementId: 'solution-2' }, waiting], [{ elementId: 'solution-2' }, waiting]];
  vm.runInContext('__args.forEach(([data, button]) => queueManualUpload(data, button))', sandbox);
  assert.equal(waiting.title, '업로드 대기 중...', '큐에서 기다리는 동안 대기 상태다');
  assert.ok(waiting.classes.has('BaekjoonHub_progress') && !waiting.classes.has('bjh-upload-icon'));
  await settle();
  assert.equal(server.history().length, 3, '대기 중 다시 눌러도 커밋은 버튼마다 한 번이다 (init 포함 3개)');
  assert.ok(first.classes.has('bjh-upload-success') && waiting.classes.has('bjh-upload-success'));

  store.delete('BaekjoonHub_token'); // 연결이 없어 건너뛰면 원래 아이콘으로 돌아간다
  const skipped = makeButton();
  vm.runInContext('queueManualUpload({ elementId: "solution-3" }, __skipped)', Object.assign(sandbox, { __skipped: skipped }));
  await settle();
  assert.deepEqual([...skipped.classes].sort(), ['bjh-manual-upload-btn', 'bjh-upload-icon']);
  assert.equal(skipped.title, 'GitHub에 업로드');
});

// #418: 수동 업로드는 같은 코드인지 보지 않고 올린다(README 를 새로 올리는 길). 내용이 그대로면 커밋만 생기지 않아야 한다
test('백준 수동 업로드: 이미 올라간 제출의 버튼을 누르면 커밋 없이 업로드 완료로 바뀐다', async () => {
  const server = new FakeGithub();
  const { sandbox } = loadPlatform(server, 'baekjoon');
  await settle();
  sandbox.Toast = { raiseToast: () => {} };
  sandbox.findData = async () => solved('baekjoon', 'print(1)\n');
  const press = async () => {
    const button = makeButton();
    vm.runInContext('queueManualUpload({ elementId: "solution-1" }, __button)', Object.assign(sandbox, { __button: button }));
    await settle();
    return button;
  };
  assert.ok((await press()).classes.has('bjh-upload-success'));
  assert.equal(server.history().length, 2, '처음에는 커밋한다 (init 포함 2개)');
  const again = await press(); // 페이지를 새로 연 뒤 같은 제출의 버튼
  assert.equal(server.history().length, 2, '바뀐 파일이 없으면 커밋하지 않는다');
  assert.ok(again.classes.has('bjh-upload-success'), '버튼은 업로드 완료로 바뀐다');

  sandbox.findData = async () => solved('baekjoon', 'print(1)\n', { readme: '# new readme\n' }); // 같은 코드, 새 README
  await press();
  assert.equal(server.history().length, 3, 'README 가 바뀌면 같은 코드여도 커밋한다');
});

test('저장소 이름이 난이도 폴더와 같아도(Easy, Gold, 1, D3, 800) 업로드 기록의 키에 저장소 이름이 남는다', async () => {
  const { sandbox, store } = loadPlatform(new FakeGithub(), 'baekjoon');
  await settle();
  const folder = '백준/Gold/1000. A+B';
  const hooks = ['me/algorithm', 'me/Easy', 'me/Gold', 'me/1', 'me/D3', 'me/800', 'Gold/Silver', 'me/Codeforces'];
  for (const hook of hooks) await sandbox.recordUploadInStats(hook, 'main', [{ path: `${folder}/a.py`, type: 'blob', sha: `sha-${hook}` }]);
  const { submission, folders } = store.get('stats');
  for (const hook of hooks) {
    const [owner, repo] = hook.split('/');
    assert.deepEqual(submission[owner][repo], { 백준: { '1000.A+B': { 'a.py': `sha-${hook}` } } }, hook);
    assert.equal(folders[`${hook}/백준/1000.A+B`], folder, hook);
    assert.ok(await sandbox.getStatsSHAfromPath(hook), `${hook}: 저장소의 기록을 찾아, 업로드마다 다시 만들지 않는다`);
    assert.equal(await sandbox.getStatsSHAfromPath(`${hook}/백준/Silver/1000. A+B/a.py`), `sha-${hook}`, `${hook}: 티어가 바뀐 폴더는 여전히 같은 키다`);
  }
  // Codeforces 라는 이름의 저장소에서 바로 아래의 난이도 폴더는 예전처럼 접힌다 (이미 저장된 키를 바꾸지 않는다)
  await sandbox.recordUploadInStats('me/Codeforces', 'main', [{ path: '800/4A. Watermelon/a.cpp', type: 'blob', sha: 'sha-4A' }]);
  assert.equal(await sandbox.getStatsSHAfromPath('me/Codeforces/900/4A. Watermelon/a.cpp'), 'sha-4A');
  // 난이도 폴더가 Codeforces 폴더 바로 위에 있고 저장소 이름도 숫자일 때
  await sandbox.recordUploadInStats('me/800', 'main', [{ path: 'Codeforces/4A. Watermelon/a.cpp', type: 'blob', sha: 'sha-4A' }]);
  assert.equal(store.get('stats').submission.me['800'].Codeforces['4A.Watermelon']['a.cpp'], 'sha-4A');
});

describe('같은 탭에서 stats 저장이 겹쳐도 서로의 변경을 지우지 않는다', () => {
  const other = [{ path: '백준/other.py', type: 'blob', mode: '100644', sha: 'sha-other' }];
  const ticks = async (n) => { for (let i = 0; i < n; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const recorded = (loaded) => loaded.sandbox.getObjectDatafromPath(loaded.store.get('stats').submission, `${HOOK}/백준/other.py`);
  // 겹치는 시점은 정할 수 없으므로, 두 번째 저장을 조금씩 늦춰 가며 모두 확인한다
  const DELAYS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

  test('캐시 재구축과 업로드 기록', async () => {
    for (const delay of DELAYS) {
      const server = makeServer({ tree: [{ path: '백준/a.py', type: 'blob', sha: 'sha-a' }] });
      let loaded = null;
      let recording = null;
      const route = async (req) => {
        if (req.url === API) recording = ticks(delay).then(() => loaded.sandbox.recordUploadInStats(HOOK, 'main', other));
        return server.route(req);
      };
      loaded = await load({ route }, { version: '1.0.0', branches: {}, submission: {} });
      await loaded.sandbox.updateLocalStorageStats({ version: VERSION });
      await recording;
      assert.equal(recorded(loaded), 'sha-other', `${delay}: 업로드 기록이 남는다`);
      assert.equal(loaded.sandbox.getObjectDatafromPath(loaded.store.get('stats').submission, `${HOOK}/백준/a.py`), 'sha-a', `${delay}: 재구축한 기록이 남는다`);
      assert.equal(loaded.store.get('stats').version, VERSION, `${delay}: 재구축한 버전이 남는다`);
    }
  });

  test('stats 를 처음 만드는 저장과 업로드 기록', async () => {
    for (const delay of DELAYS) {
      const loaded = loadPlatform(makeServer(), 'swexpertacademy', { stats: null });
      await ticks(delay);
      await loaded.sandbox.recordUploadInStats(HOOK, 'main', other);
      await settle();
      assert.equal(recorded(loaded), 'sha-other', `${delay}: 업로드 기록이 남는다`);
      assert.equal(loaded.store.get('stats').version, '0.0.0', `${delay}: 처음 만든 버전이 남는다`);
    }
  });

  test('설치하고 처음 연 페이지에서 stats 를 만들기 전에 읽어도 전체 업로드 버튼을 붙인다', async () => {
    for (const delay of DELAYS) {
      const { sandbox } = loadPlatform(new FakeGithub(), 'programmers', { stats: null });
      sandbox.checkEnable = () => ticks(delay).then(() => true);
      assert.equal(await sandbox.prepareUploadAllPage(), true, `${delay}`);
    }
  });

  test('SWEA 업로드 뒤의 브랜치 재확인과 업로드 기록', async () => {
    for (const delay of DELAYS) {
      const server = makeServer({ branches: { old: 'c0', trunk: 'c0' }, defaultBranch: 'trunk' });
      const loaded = await load(server, { version: VERSION, branches: { [HOOK]: 'old' }, submission: {} });
      await loaded.sandbox.uploadOneSolveProblemOnGit(SWEA_DATA, () => {});
      await ticks(delay);
      await loaded.sandbox.recordUploadInStats(HOOK, null, other);
      await settle();
      assert.equal(recorded(loaded), 'sha-other', `${delay}: 업로드 기록이 남는다`);
      assert.equal(loaded.store.get('stats').branches[HOOK], 'trunk', `${delay}: 새 기본 브랜치가 남는다`);
    }
  });
});

describe('updateLocalStorageStats — 레포 파일 목록으로 캐시 재구축', () => {
  const OLD = { tester: { algorithm: { 백준: { 'a.py': 'sha-a-old', 'deleted.py': 'sha-deleted' } } } };
  const OLD_STATS = { version: '1.0.0', branches: {}, submission: OLD };

  test('트리를 읽으면 트리 기준으로 다시 만들고(지운 파일 정리) 버전을 같은 저장에 기록한다', async () => {
    const server = makeServer({ tree: [{ path: '백준/a.py', type: 'blob', sha: 'sha-a' }, { path: '백준', type: 'tree', sha: 'tree' }] });
    const { sandbox, store } = await load(server, { ...OLD_STATS, other: { x: 1 } });
    await sandbox.updateLocalStorageStats({ version: VERSION });
    const stats = store.get('stats');
    assert.equal(sandbox.getObjectDatafromPath(stats.submission, `${HOOK}/백준/a.py`), 'sha-a');
    assert.equal(sandbox.getObjectDatafromPath(stats.submission, `${HOOK}/백준/deleted.py`) ?? null, null);
    assert.equal(stats.version, VERSION);
    assert.equal(stats.branches[HOOK], 'main');
    assert.deepEqual(stats.other, { x: 1 }, '재구축과 무관한 필드는 그대로 둔다');
  });

  test('트리 조회가 타임아웃되면 캐시를 비우지 않고 버전도 기록하지 않는다 (다음에 다시 재구축)', async () => {
    let treeRequested = false;
    const server = makeServer({
      onGetTree: (req) => {
        treeRequested = true;
        req.init.signal.aborted = true;
        const error = new Error('The operation was aborted due to timeout');
        error.name = 'TimeoutError';
        throw error;
      },
    });
    const { sandbox, store } = await load(server, OLD_STATS);
    await sandbox.updateLocalStorageStats({ version: VERSION });
    const stats = store.get('stats');
    assert.ok(treeRequested);
    assert.deepEqual(stats.submission, OLD, '전체 업로드가 이미 올린 문제를 다시 올리지 않도록 캐시를 지킨다');
    assert.equal(stats.version, '1.0.0');
    assert.equal(stats.branches[HOOK], 'main', '브랜치는 따로 갱신한다');
  });

  test('빈 레포(409·404)는 빈 트리로 보고 캐시를 비운다', async () => {
    for (const status of [409, 404]) {
      const server = makeServer({ onGetTree: () => jsonResponse(status, { message: 'Git Repository is empty.' }) });
      const { sandbox, store } = await load(server, OLD_STATS);
      await sandbox.updateLocalStorageStats({ version: VERSION });
      assert.deepEqual(store.get('stats').submission, {}, `${status}`);
      assert.equal(store.get('stats').version, VERSION, `${status}`);
    }
  });

  test('hook·토큰이 없으면 요청을 보내지 않고 저장·버전 기록도 하지 않는다', async () => {
    for (const missing of ['BaekjoonHub_hook', 'BaekjoonHub_token']) {
      const server = makeServer();
      const { sandbox, store } = await load(server, OLD_STATS);
      store.delete(missing);
      const returned = await sandbox.updateLocalStorageStats({ version: VERSION });
      await settle();
      assert.deepEqual(server.state.requests, [], missing);
      assert.equal(store.get('stats').version, '1.0.0', `${missing}: 연결한 뒤 재구축하도록 버전을 남겨 둔다`);
      assert.deepEqual(store.get('stats').submission, OLD, missing);
      assert.deepEqual({ ...returned.branches }, {}, `${missing}: 호출하는 쪽이 branches 를 바로 읽을 수 있다`);
    }
  });

  test('트리를 조회하는 사이 다른 탭이 기록한 업로드는 재구축 뒤에도 남는다', async () => {
    let sandboxRef = null;
    const server = makeServer({
      // 트리는 조회 시점의 상태(a.py 는 옛 sha). 응답 직전에 다른 탭이 a.py 새 버전과 b.py 를 올리고 기록한다.
      onGetTree: async () => {
        await sandboxRef.recordUploadInStats(HOOK, 'main', [
          { path: '백준/a.py', type: 'blob', mode: '100644', sha: 'sha-a-new' },
          { path: '백준/b.py', type: 'blob', mode: '100644', sha: 'sha-b' },
        ]);
        return jsonResponse(200, { tree: [{ path: '백준/a.py', type: 'blob', sha: 'sha-a-old' }] });
      },
    });
    const { sandbox, store } = await load(server, OLD_STATS);
    sandboxRef = sandbox;
    await sandbox.updateLocalStorageStats({ version: VERSION });
    const { submission } = store.get('stats');
    assert.equal(sandbox.getObjectDatafromPath(submission, `${HOOK}/백준/a.py`), 'sha-a-new', '다른 탭이 올린 새 버전을 옛 값으로 되돌리지 않는다');
    assert.equal(sandbox.getObjectDatafromPath(submission, `${HOOK}/백준/b.py`), 'sha-b');
    assert.equal(sandbox.getObjectDatafromPath(submission, `${HOOK}/백준/deleted.py`) ?? null, null, '그 사이 바뀌지 않은 옛 항목은 트리 기준으로 정리된다');
  });
});
