'use strict';

// 설정 페이지(welcome.js)가 GitHub 의 요청 한도 초과(403·429)를 저장소 접근 권한 문제로 알리지 않는지 본다.
// 한도 초과는 429 이거나, x-ratelimit-remaining 이 0 이거나 retry-after 가 있거나 메시지가 한도를 알리는 403 이다
// (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

const messages = source('scripts/i18n.js');

/** welcome.js 를 가짜 DOM 위에 올린다. bound: 요소 id → 마지막으로 표시한 문구의 키 */
function loadWelcome(status, headers, message) {
  const bound = {};
  const elements = {};
  const element = (id) => {
    elements[id] = elements[id] || {
      id, value: '', checked: false, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {}, setAttribute() {}, removeAttribute() {}, appendChild() {}, focus() {},
    };
    return elements[id];
  };
  const sandbox = {
    console: { log() {}, error() {} },
    URLSearchParams,
    location: { search: '', pathname: '/welcome.html' },
    document: { getElementById: element, querySelectorAll: () => [], querySelector: () => ({ value: 'private' }), createElement: element, documentElement: element('html') },
    chrome: { storage: { local: { get() {}, set() {}, remove() {} } }, runtime: { getManifest: () => ({ version: '1' }) } },
    I18N: { init() {}, bind: (el, key) => { bound[el.id] = key; }, t: (key) => key },
    oAuth2: {},
    parseRepoInput: () => null,
    fetch: async () => ({ status, ok: false, json: async () => ({ message }), headers: { get: (name) => headers[name.toLowerCase()] ?? null } }),
  };
  vm.createContext(sandbox);
  for (const file of ['scripts/util.js', 'scripts/Github.js', 'scripts/utils/pathTemplate.js', 'welcome.js']) {
    vm.runInContext(file === 'scripts/util.js' ? `var sha1;\n${source(file)}` : source(file), sandbox, { filename: file });
  }
  return { sandbox, bound };
}

test('설정 페이지: 요청 한도 초과와 접근 권한 문제를 서로 다른 문구로 알린다', async () => {
  for (const [label, status, headers, connection, linking, creating, message = 'from GitHub'] of [
    ['1차 한도', 403, { 'x-ratelimit-remaining': '0' }, 'welcome.conn.status.rateLimited', 'welcome.error.rateLimited', 'welcome.error.rateLimited'],
    ['2차 한도', 403, { 'x-ratelimit-remaining': '4990', 'retry-after': '60' }, 'welcome.conn.status.rateLimited', 'welcome.error.rateLimited', 'welcome.error.rateLimited'],
    ['메시지로만 알리는 2차 한도', 403, { 'x-ratelimit-remaining': '4990' }, 'welcome.conn.status.rateLimited', 'welcome.error.rateLimited', 'welcome.error.rateLimited', 'You have exceeded a secondary rate limit.'],
    ['헤더 없는 429', 429, {}, 'welcome.conn.status.rateLimited', 'welcome.error.rateLimited', 'welcome.error.rateLimited'],
    ['429 로 온 한도', 429, { 'x-ratelimit-remaining': '0' }, 'welcome.conn.status.rateLimited', 'welcome.error.rateLimited', 'welcome.error.rateLimited'],
    ['권한이 없는 403', 403, { 'x-ratelimit-remaining': '4990' }, 'welcome.conn.status.repoGone', 'welcome.error.linking403', 'welcome.error.creating403'],
    ['없는 저장소', 404, { 'x-ratelimit-remaining': '4990' }, 'welcome.conn.status.repoGone', 'welcome.error.linking404', 'welcome.error.unknown'],
    ['서버 오류', 500, {}, 'welcome.conn.status.unknown', 'welcome.error.unknown', 'welcome.error.unknown'],
  ]) {
    const { sandbox, bound } = loadWelcome(status, headers, message);
    await sandbox.checkConnection('token', 'owner/repo');
    assert.equal(bound.conn_status, connection, label);
    await sandbox.submitRepo('token', 'owner/repo', true);
    assert.equal(bound.repo_error, linking, `${label}: 기존 저장소 연결`);
    await sandbox.submitRepo('token', 'repo', false);
    assert.equal(bound.repo_error, creating, `${label}: 새 저장소`);
    for (const key of [connection, linking, creating]) assert.equal(messages.split(`'${key}':`).length - 1, 2, `${key}: 영어와 한국어 문구가 있다`);
  }
});
