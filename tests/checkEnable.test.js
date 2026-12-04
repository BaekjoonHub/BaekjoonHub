'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source } = require('./helpers/source.js');

/* 다른 테스트는 checkEnable 을 스텁하므로, 실제 enable.js 는 여기서만 실행된다 */
function load(runtime, stored) {
  const sandbox = { chrome: { runtime }, console: { log() {} }, reads: 0 };
  sandbox.getObjectFromLocalStorage = async () => {
    sandbox.reads += 1;
    return stored;
  };
  vm.createContext(sandbox);
  vm.runInContext(source('scripts/enable.js'), sandbox);
  return sandbox;
}

test('확장 컨텍스트가 무효가 되면 storage 를 읽지 않고 꺼진 것으로 본다', async () => {
  for (const runtime of [undefined, {}]) {
    const sandbox = load(runtime, true);
    assert.equal(await sandbox.checkEnable(), false);
    assert.equal(sandbox.reads, 0);
  }
});

test('컨텍스트가 유효하면 저장된 스위치 값을 돌려준다', async () => {
  assert.equal(await load({ id: 'abc' }, true).checkEnable(), true);
  assert.equal(await load({ id: 'abc' }, false).checkEnable(), false);
});

test('값이 없으면 켜진 것으로 본다', async () => {
  assert.equal(await load({ id: 'abc' }, undefined).checkEnable(), true);
});
