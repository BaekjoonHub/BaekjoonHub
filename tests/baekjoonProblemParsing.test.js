'use strict';

// 백준 문제 페이지를 README 로 옮기는 과정 (#395 #396 #398 #400 #402 #403 #404 #405 #408 #411 #416).
// 이 테스트는 DOM 라이브러리가 없어, 글 노드와 요소만 있는 작은 가짜 DOM 으로 실제 parsing.js · util.js 를 돌린다.
// 가짜 요소의 innerHTML 은 브라우저처럼 글 노드의 < & 를 &lt; &amp; 로 내놓는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, evaluate, directoryStubs } = require('./helpers/source.js');

const { PROBLEM_CACHE_FORMAT } = evaluate(['scripts/baekjoon/storage.js'], ['PROBLEM_CACHE_FORMAT']);

const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function text(data) {
  return { nodeType: 3, data };
}

function el(tagName, attrs = {}, ...children) {
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id: attrs.id,
    attrs: { ...attrs },
    childNodes: children,
    parent: null,
    getAttribute: (name) => node.attrs[name] ?? null,
    setAttribute: (name, value) => { node.attrs[name] = value; },
    closest: (tag) => { for (let p = node.parent; p; p = p.parent) if (p.tagName === tag.toUpperCase()) return p; return null; },
    querySelector: (selector) => node.querySelectorAll(selector)[0] ?? null,
    querySelectorAll: (selectors) => {
      // 'tag.class[attr^="value"], …' 꼴만 읽는다
      const matchers = selectors.split(',').map((selector) => {
        const [, tag, cls, attr, prefix] = selector.trim().match(/^(\w*)(?:\.([\w-]+))?(?:\[([\w-]+)(?:\^="([^"]*)")?\])?$/);
        return (n) => (!tag || n.tagName === tag.toUpperCase()) && (!cls || (n.attrs.class || '').split(' ').includes(cls))
          && (!attr || (n.attrs[attr] != null && (prefix == null || n.attrs[attr].startsWith(prefix))));
      });
      const found = [];
      const walk = (n) => n.childNodes.forEach((child) => { if (child.nodeType === 1) { if (matchers.some((m) => m(child))) found.push(child); walk(child); } });
      walk(node);
      return found;
    },
    get textContent() { return node.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join(''); },
    get innerHTML() {
      return node.childNodes.map((c) => (c.nodeType === 3 ? escapeText(c.data)
        : `<${c.tagName.toLowerCase()}${Object.entries(c.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>${c.innerHTML}</${c.tagName.toLowerCase()}>`)).join('');
    },
  };
  children.forEach((child) => { child.parent = node; });
  return node;
}

/** 문제 페이지. parts 는 { description, input, output, extra: [요소…], title } */
function problemPage({ description, input, output, extra = [], title = 'A+B', pageTitle = '1000번: A+B' }) {
  const body = el('div', {},
    el('span', { id: 'problem_title' }, text(title)),
    el('div', { id: 'problem_description', class: 'problem-text' }, ...description),
    ...(input ? [el('div', { id: 'problem_input', class: 'problem-text' }, ...input)] : []),
    ...(output ? [el('div', { id: 'problem_output', class: 'problem-text' }, ...output)] : []),
    ...extra);
  const byId = (id) => body.querySelectorAll('div, span').find((n) => n.id === id) ?? null;
  return {
    getElementById: byId,
    getElementsByTagName: () => [{ textContent: pageTitle }],
    querySelector: () => null, // 예제 입출력은 이 테스트의 대상이 아니다
    querySelectorAll: (selector) => body.querySelectorAll(selector),
  };
}

function section(id, heading, ...children) {
  return el('section', {}, el('div', {}, el('h2', {}, text(heading))), el('div', { id, class: 'problem-text' }, ...children));
}

const ORIGIN = 'https://acmicpc.net';

function load(extra = {}) {
  const context = vm.createContext({
    console: { ...console, warn: () => {} },
    URL,
    TextEncoder,
    setTimeout, // 요청 사이의 간격(fetchBoj)
    location: new URL(`${ORIGIN}/problem/1000`),
    Date,
    ...directoryStubs,
    getProblemFromStats: async () => null,
    updateProblemsFromStats: () => {},
    getSubmitCodeFromStats: async () => 'print(1)',
    updateSubmitCodeFromStats: () => {},
    getSolvedACFromStats: async () => undefined,
    updateSolvedACFromStats: () => {},
    chrome: { runtime: { sendMessage: async () => undefined } },
    PROBLEM_CACHE_FORMAT,
    ...extra,
  });
  for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', 'scripts/upload.js', 'scripts/uploadAll.js', 'scripts/baekjoon/variables.js', 'scripts/baekjoon/util.js', 'scripts/baekjoon/fetch.js', 'scripts/baekjoon/parsing.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  return context;
}

test('그림과 링크는 src·href 속성값에서 절대 주소로 바뀐다 (currentSrc 가 빈 문서에서도 src 가 남는다)', () => {
  const context = load();
  const abs = el('img', { src: 'https://acmicpc.net/a.png' });
  const rel = el('img', { src: '/upload/x.png', currentSrc: '' });
  const none = el('img', {});
  const empty = el('img', { src: '' });
  const problem = el('a', { href: '/problem/1001' });
  const workbook = el('a', { href: '/workbook/view/7' });
  const anchor = el('a', { href: '#sample' });
  const bare = el('a', {});
  context.convertImageTagAbsoluteURL(el('div', {}, abs, rel, none, empty, problem, workbook, anchor, bare));
  assert.deepEqual([abs, rel, none, empty].map((x) => x.attrs.src), ['https://acmicpc.net/a.png', `${ORIGIN}/upload/x.png`, undefined, '']);
  assert.deepEqual([problem, workbook, anchor, bare].map((x) => x.attrs.href), [`${ORIGIN}/problem/1001`, `${ORIGIN}/workbook/view/7`, '#sample', undefined]);
});

test('설명·입력·출력 모두에서 그림과 링크가 절대 주소가 되고, 글자 < 는 &lt; 로 남는다', () => {
  const context = load();
  const page = problemPage({
    description: [text('#include <iostream> $a<b$ '), el('a', { href: '/problem/1001' }, text('다음'))],
    input: [el('img', { src: '/upload/in.png' })],
    output: [el('img', { src: '/upload/201004/pn.PNG' })],
  });
  const problem = context.parseProblemDescription(page);
  assert.equal(problem.problem_description, `#include &lt;iostream> $a&lt;b$ <a href="${ORIGIN}/problem/1001">다음</a>`);
  assert.equal(problem.problem_input, `<img src="${ORIGIN}/upload/in.png"></img>`);
  assert.equal(problem.problem_output, `<img src="${ORIGIN}/upload/201004/pn.PNG"></img>`);
  assert.equal(problem.title, 'A+B');
});

test('pre·code·textarea 밖에서만 줄바꿈 뒤 들여쓰기를 지운다', () => {
  const context = load();
  const page = problemPage({
    description: [
      el('ul', {}, text('\n\t'), el('li', {}, text('C++: '), el('code', {}, text('a\n\t\tb')), text('\n\n\t')), el('li', {}, text('x'))),
      el('pre', {}, text('1 2\n    123\n\t4')),
      el('textarea', {}, text('t\n  u')),
    ],
  });
  const { problem_description } = context.parseProblemDescription(page);
  assert.equal(problem_description, '<ul>\n<li>C++: <code>a\n\t\tb</code>\n\n</li><li>x</li></ul><pre>1 2\n    123\n\t4</pre><textarea>t\n  u</textarea>');
});

test('추가 영역(인터랙션·구현·서브태스크)을 제목과 함께 모으고, 비었거나 다른 영역은 넣지 않는다', () => {
  const context = load();
  const page = problemPage({
    description: [text('설명')],
    extra: [
      section('problem_custom_interaction', '인터랙션', text('질의 <q>'), el('img', { src: '/upload/i.png' })),
      section('problem_subtask', '서브태스크', text('1번')),
      section('problem_subtask1', '서브태스크 1', text('  ')),
      section('problem_limit', '제한', text('무시')),
    ],
  });
  const { sections } = context.parseProblemDescription(page);
  assert.deepEqual(JSON.parse(JSON.stringify(sections)), [
    { title: '인터랙션', html: `질의 &lt;q><img src="${ORIGIN}/upload/i.png"></img>` },
    { title: '서브태스크', html: '1번' },
  ]);
  assert.deepEqual(Array.from(context.parseProblemDescription(problemPage({ description: [text('설명')] })).sections), []);
});

test('문제 페이지를 읽어도 캐시에 쓰지 않는다 (화면에 그려진 MathJax DOM 이 캐시에 들어가지 않는다)', () => {
  const written = [];
  const context = load({ updateProblemsFromStats: (problem) => written.push(problem) });
  context.parseProblemDescription(problemPage({ description: [text('설명')] }));
  assert.deepEqual(written, []);
});

function readme(context, overrides = {}) {
  return context.makeDetailMessageAndReadme({
    problemId: '1000', submissionId: '1', result: '맞았습니다!!', title: 'A+B', level: 'Bronze V', problem_tags: ['수학'],
    problem_description: '설명', problem_input: '입력', problem_output: '출력', sections: [], submissionTime: '2026년 03월 14일 10:20:30',
    code: 'x', language: 'Java 11', memory: 50628, runtime: 532, samples: [], deleted: false, ...overrides,
  });
}

test('README: 성능 요약 줄에 언어가 들어가고, 추가 영역은 출력 뒤에 이어 붙는다', async () => {
  const context = load();
  const plain = (await readme(context)).readme;
  assert.match(plain, /### 성능 요약\n\n메모리: 50628 KB, 시간: 532 ms, 언어: Java 11\n\n/);
  assert.ok(plain.endsWith('### 출력 \n\n 출력\n\n'), '추가 영역이 없으면 지금과 같다');
  const withSections = (await readme(context, { sections: [{ title: '인터랙션', html: '질의' }, { title: '구현', html: '함수' }] })).readme;
  assert.ok(withSections.endsWith('### 출력 \n\n 출력\n\n### 인터랙션\n\n질의\n\n### 구현\n\n함수\n\n'));
});

// #424: 점수는 커밋 메시지에만 있어, 부분 점수를 받은 제출의 README 가 만점 풀이로 읽혔다
test('README: 점수가 있는 제출은 성능 요약 줄에 점수가 있고, 점수가 없는 제출은 지금과 같다', async () => {
  const context = load();
  const partial = await readme(context, { result: '54점' });
  assert.match(partial.readme, /### 성능 요약\n\n메모리: 50628 KB, 시간: 532 ms, 언어: Java 11, 점수: 54점\n\n### 분류/);
  assert.match(partial.message, /Score: 54 point/);
  assert.match((await readme(context)).readme, /언어: Java 11\n\n### 분류/);
});

test('업로드 데이터를 통째로 비교한다: 커밋 메시지, README 의 머리·성능 요약·분류와 본문 세 갈래(문제 설명 있음·삭제된 문제·설명 없음)', async () => {
  const context = load();
  const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤에 오는 공백 (FOUR-PER-EM SPACE)
  const HEAD = '# [Bronze V] A+B - 1000 \n\n[문제 링크](https://acmicpc.net/problem/1000) \n\n### 성능 요약\n\n메모리: 50628 KB, 시간: 532 ms, 언어: Java 11';
  const DATE = '### 제출 일자\n\n2026년 03월 14일 10:20:30\n\n';
  const BODY = `${DATE}### 문제 설명\n\n설명\n\n### 입력 \n\n 입력\n\n### 출력 \n\n 출력\n\n`;
  const samples = [{ input: '1 2', output: '3' }];
  assert.deepEqual({ ...(await readme(context, { samples })) }, {
    directory: `백준/Bronze/1000.${U}A＋B`,
    fileName: 'A＋B.java',
    message: '[Bronze V] Title: A+B, Time: 532 ms, Memory: 50628 KB -BaekjoonHub',
    readme: `${HEAD}\n\n### 분류\n\n수학\n\n${BODY}`,
    code: 'x',
    samples,
  });

  const partial = await readme(context, { result: '54점', problem_tags: ['수학', '구현'] });
  assert.equal(partial.message, '[Bronze V] Title: A+B, Time: 532 ms, Memory: 50628 KB, Score: 54 point -BaekjoonHub');
  assert.equal(partial.readme, `${HEAD}, 점수: 54점\n\n### 분류\n\n수학, 구현\n\n${BODY}`);

  const deleted = await readme(context, { deleted: true, problem_tags: [] });
  assert.equal(deleted.readme, `${HEAD}\n\n### 분류\n\nEmpty\n\n### 안내\n\n이 문제는 출제자에 의해 삭제되었거나 비공개 상태로 전환되어 설명을 가져올 수 없습니다.\n\n${DATE}`);

  const bare = await readme(context, { problem_description: '' });
  assert.equal(bare.readme, `${HEAD}\n\n### 분류\n\n수학\n\n`);
});

test('캐시 항목의 형식 표식이 없거나 다르면 문제 페이지를 다시 받고, 같으면 그대로 쓴다', async () => {
  const requested = [];
  let cached;
  const context = load({
    getProblemFromStats: async () => cached,
    fetch: async (url) => { requested.push(url); return { ok: true, status: 200, text: async () => '' }; },
    DOMParser: class { parseFromString() { return problemPage({ description: [text('새 설명')] }); } },
  });
  const entry = { id: '1000', problem_description: '옛 설명 <img src="">', problem_input: 'i', problem_output: 'o' };
  for (cached of [undefined, entry, { ...entry, format: PROBLEM_CACHE_FORMAT - 1 }]) {
    requested.length = 0;
    assert.equal((await context.getProblemDescriptionById(1000)).problem_description, '새 설명');
    assert.deepEqual(requested, ['/problem/1000']);
  }
  cached = { ...entry, format: PROBLEM_CACHE_FORMAT };
  requested.length = 0;
  assert.equal((await context.getProblemDescriptionById(1000)).problem_description, entry.problem_description);
  assert.deepEqual(requested, []);
});

test('캐시에 새로 쓰는 항목은 형식 표식·제목·추가 영역을 담는다', async () => {
  const stored = [];
  // TTLCacheStats 의 전역 의존(getStats · updateStats · isNull · log)을 채워 한 항목이 어떻게 저장되는지만 본다
  const stats = { problem: { last_check_date: Date.now() } };
  const run = new Function('isNull', 'log', 'getStats', 'updateStats', 'setTimeout', `${source('scripts/baekjoon/storage.js')}\nreturn updateProblemsFromStats;`);
  await run((v) => v == null, () => {}, async () => stats, async (fn) => { fn(stats); stored.push(JSON.parse(JSON.stringify(stats.problem['1000']))); }, (fn) => fn())({
    problemId: '1000', title: 'A+B', problem_description: 'd', problem_input: 'i', problem_output: 'o', sections: [{ title: 't', html: 'h' }],
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([stored[0].format, stored[0].title, stored[0].sections], [PROBLEM_CACHE_FORMAT, 'A+B', [{ title: 't', html: 'h' }]]);
});

async function infoOf(context, solved, pageTitle) {
  context.getSolvedACFromStats = async () => solved;
  context.getProblemFromStats = async () => ({ id: '1000', format: PROBLEM_CACHE_FORMAT, title: pageTitle, problem_description: 'd', problem_input: 'i', problem_output: 'o' });
  return context.findProblemInfoAndSubmissionCode('1000', '1');
}

test('제목: solved.ac → 백준 페이지 → 문제 <번호>, 그리고 NFC', async () => {
  const context = load();
  assert.equal((await infoOf(context, { titleKo: 'solved 제목' }, '페이지 제목')).title, 'solved 제목');
  assert.equal((await infoOf(context, { titleKo: '' }, '페이지 제목')).title, '페이지 제목');
  assert.equal((await infoOf(context, {}, '페이지 제목')).title, '페이지 제목');
  assert.equal((await infoOf(context, { titleKo: '' }, undefined)).title, '문제 1000');
  const nfd = '쉽게'.normalize('NFD');
  assert.notEqual(nfd.length, '쉽게'.length);
  context.getSolvedACFromStats = async () => ({ titleKo: nfd, level: 1 });
  const nfc = await context.findDataOfSubmission({ problemId: '1000', submissionId: '1', language: 'Python 3', result: '맞았습니다!!', memory: '1', runtime: '2' });
  assert.ok(nfc.directory.includes('쉽게') && nfc.fileName.startsWith('쉽게') && nfc.readme.startsWith('# [Bronze V] 쉽게 - 1000') && nfc.message.includes('Title: 쉽게,'));
});

test('제출 일자: data-timestamp 가 있으면 항상 0 을 채운 같은 형식이다', () => {
  const context = load();
  const cell = (text, found = {}) => ({ innerText: text, querySelector: (selector) => found[selector] || null });
  const parse = (attrs) => context.parsingResultTableList({ getElementById: () => ({ rows: [
    { cells: [cell('제출 번호'), cell('제출한 시간')] },
    { id: 'solution-1', cells: [cell('1'), cell('', { 'a.show-date': { getAttribute: (name) => attrs[name] ?? null } })] },
  ] }) })[0].submissionTime;
  const march = Date.UTC(2026, 2, 14, 12) / 1000; // 어느 시간대에서도 3월
  const expected = context.getDateString(new Date(march * 1000));
  assert.match(expected, /^2026년 03월 14일 \d{2}:\d{2}:\d{2}$/);
  assert.equal(parse({ 'data-original-title': '2026년 3월 14일 10:20:30', 'data-timestamp': String(march) }), expected);
  assert.equal(parse({ 'data-timestamp': String(march) }), expected);
  assert.equal(parse({ 'data-original-title': '2026년 3월 14일 10:20:30' }), '2026년 3월 14일 10:20:30');
  assert.equal(parse({}), null);
});

test('예제 업로드의 제목은 solved.ac → 페이지 제목 → 문제 <번호> 이고, solved.ac 응답이 없어도 던지지 않는다', async () => {
  const blobs = [];
  const context = load({
    getToken: async () => 'token',
    getHook: async () => 'me/repo',
    recordUploadInStats: async () => {},
    GitHub: class {
      async getDefaultBranchOnRepo() { return 'main'; }
      async createBlob(content, path) { blobs.push(path); return { path }; }
      async commitTreeItems() {}
    },
  });
  vm.runInContext(source('scripts/baekjoon/uploadfunctions.js'), context, { filename: 'uploadfunctions.js' });
  const upload = async (solved, pageTitle) => {
    blobs.length = 0;
    context.getSolvedACFromStats = async () => solved;
    context.parseProblemDescription = () => ({ problemId: '1000', title: pageTitle });
    await context.uploadExamplesFromProblemPage([{ input: '1', output: '2' }]);
    return blobs[0];
  };
  assert.match(await upload({ titleKo: 'solved' }, '페이지'), /.solved\/[^/]+$/);
  assert.match(await upload({ titleKo: '' }, '페이지'), /..페이지\/[^/]+$/);
  assert.match(await upload(undefined, undefined), /..문제.1000\/[^/]+$/);
});
