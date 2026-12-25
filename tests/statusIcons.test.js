'use strict';

// extractUploadedProblemIds: 업로드 캐시에서 이미 올린 문제 번호를 모은다. 전체 업로드가 이미 올린 문제를 건너뛰는 근거다(uploadAll.js).
// #367: 문제 페이지 상단 탭("1000번", "질문 게시판") 뒤에 업로드 체크 아이콘이 붙어 탭 아래 줄에 따로 보였다.
// 실제 uploadAll.js · statusicons.js 를 vm 에 로드하고, 실제 문제 페이지(fixtures/boj/problem-1000.html)의 링크에 아이콘이 어디 붙는지 본다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const PAGE = 'https://acmicpc.net/problem/1000';
const EXTRA = [
  '<a href="https://www.acmicpc.net/problem/1000">www 주소</a>',
  '<a href="https://example.com/problem/1000">외부 사이트</a>',
  '<a href="/board/search/all/problem/1000">탭 밖의 게시판 링크</a>',
].join('');

/** a[href] 만 읽는 최소한의 문서. shortcut: closest 는 .problem-menu 만 안다, 다른 선택자가 필요해지면 DOM 라이브러리로 바꾼다. */
function fakeDocument(html) {
  const menuStart = html.indexOf('problem-menu');
  const menuEnd = html.indexOf('</ul>', menuStart);
  const icons = [];
  const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => {
    const href = m[1].replace(/&amp;/g, '&');
    const url = new URL(href, PAGE);
    const inMenu = m.index > menuStart && m.index < menuEnd;
    return {
      dataset: {},
      getAttribute: () => href,
      hostname: url.hostname,
      pathname: url.pathname,
      closest: (selector) => (selector === '.problem-menu' && inMenu ? {} : null),
      insertAdjacentElement: (position) => icons.push(`${position} ${href}`),
    };
  });
  return { icons, querySelectorAll: () => links, createElement: () => ({}) };
}

test('이미 올린 문제 번호는 플랫폼 폴더가 레포 바로 아래에 있든 언어 폴더 아래에 있든 모으고, 다른 플랫폼의 번호는 섞지 않는다', () => {
  const context = vm.createContext({ isNull: (v) => v === null || v === undefined });
  vm.runInContext(source('scripts/uploadAll.js'), context, { filename: 'uploadAll.js' });
  const stats = { submission: { tester: { repo: {
    백준: { '1000.A+B': {}, 'README.md': 'sha' },
    Python: { 백준: { '2557.Hello': {} }, 프로그래머스: { '12345.제목': {} } },
    프로그래머스: { '42576.완주': {} },
    'README.md': 'sha',
  } } } };
  const ids = (platform, hook = 'tester/repo') => [...context.extractUploadedProblemIds(stats, hook, platform)].sort();
  assert.deepEqual(ids('백준'), ['1000', '2557']);
  assert.deepEqual(ids('프로그래머스'), ['12345', '42576']);
  assert.deepEqual(ids('SWEA'), []);
  assert.deepEqual([ids('백준', 'tester/other'), ids('백준', 'tester'), ids('백준', null)], [[], [], []]);
});

test('이미 올린 문제 번호는 템플릿이 플랫폼 폴더 아래에 더한 폴더(언어·레벨) 안에서도 찾고, 문제 폴더 안으로는 내려가지 않는다 (#407)', () => {
  const context = vm.createContext({ isNull: (v) => v === null || v === undefined });
  vm.runInContext(source('scripts/uploadAll.js'), context, { filename: 'uploadAll.js' });
  const blockedSha = '178a959522ce55eb27b5a8734133a7d4beed8b6e';
  const stats = { submission: { tester: { repo: {
    백준: { Python: { '1000.A+B': { 'A+B.py': 'sha' } }, 'C#': { '1001.A-B': { 'A-B.cs': 'sha' }, Gold: { '1002.C': { 'C.cs': blockedSha } } }, '2000.깊은': { 'README.md': 'sha', '3000.안쪽': { 'a.py': 'sha' } } },
    프로그래머스: { 'README.md': 'sha' },
  } } } };
  const ids = (platform, blocked) => [...context.extractUploadedProblemIds(stats, 'tester/repo', platform, blocked)].sort();
  assert.deepEqual(ids('백준'), ['1000', '1001', '2000']);
  assert.deepEqual(ids('백준', true), ['1002']);
  assert.deepEqual(ids('프로그래머스'), []);
  // 프로그래머스 기본 경로의 레벨 폴더(`0`·`1`)처럼 폴더만 담은 숫자 폴더는 문제 폴더가 아니다
  stats.submission.tester.repo.프로그래머스 = { 0: { '12345.제목': { 'README.md': 'sha' } }, 1: { '42862.체육복': { '체육복.py': 'sha' } } };
  stats.submission.tester.repo.SWEA = { 2: { '1234.문제': {} } };
  assert.deepEqual(ids('프로그래머스'), ['12345', '42862']);
  assert.deepEqual(ids('SWEA'), ['1234']);
});

test('문제 페이지 상단 탭에는 아이콘을 붙이지 않고, 본문의 업로드한 문제 링크에만 붙인다', async () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures/boj/problem-1000.html'), 'utf8') + EXTRA;
  const document = fakeDocument(html);
  const stats = { submission: { tester: { repo: { 백준: { '1000.A+B': {}, '1001.A-B': {} } } } } };
  const context = vm.createContext({
    document,
    location: new URL(PAGE),
    isNull: (v) => v === null || v === undefined,
    checkEnable: async () => true,
    getStats: async () => stats,
    getHook: async () => 'tester/repo',
  });
  for (const file of ['scripts/utils/pathTemplate.js', 'scripts/uploadAll.js']) vm.runInContext(source(file), context, { filename: file });
  const src = source('scripts/baekjoon/statusicons.js');
  // 파일 끝의 자동 실행 한 줄을 빼고 로드해서 끝날 때까지 기다린다
  vm.runInContext(src.slice(0, src.lastIndexOf('injectUploadStatusIcons();')), context, { filename: 'statusicons.js' });
  await vm.runInContext('injectUploadStatusIcons()', context);

  assert.deepEqual(document.icons, [
    'afterend /problem/1001', // 문제 본문 아래 "비슷한 문제" 목록
    'afterend https://www.acmicpc.net/problem/1000',
  ]);
});
