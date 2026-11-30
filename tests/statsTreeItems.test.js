'use strict';

// 업로드 후 submission 캐시 갱신과 재구축 견고성 검증.
// - e686e20 회귀: createTree 응답의 tree 는 루트 한 단계 목록이라, 그것으로 캐시를 갱신하면 최상위 폴더 노드가
//   tree SHA 문자열로 덮여 레포 캐시 전체가 무너졌다(2026-09-23 E2E 에서 확인).
// - #346: 파일 sha(문자열) 노드를 정규화로 수렴한 디렉토리 키가 관통해도 재구축이 멈추지 않아야 한다.
// storage.js · stats.js 는 실제 번들과 같이 js-sha1(node_modules) + scripts/util.js 와 함께 로드하고, 기대 blob SHA 는 따로 계산한다.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { FakeGithub, loadPlatform, settle, HOOK } = require('./helpers/versionHarness.js');

/** 실제 업로드 번들(SWEA)을 메모리 chrome.storage 위에 로드한다 (tests/helpers/versionHarness.js) */
async function load() {
  const loaded = loadPlatform(new FakeGithub(), 'swexpertacademy');
  await settle();
  return loaded;
}

/** git hash-object 와 같은 방식으로 계산한 blob SHA (독립 구현) */
function gitBlobSHA(content) {
  const body = Buffer.from(content, 'utf8');
  return crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${body.length}\0`), body])).digest('hex');
}

const BOJ = '백준/Bronze/1000. A＋B/A＋B.py';
const PROG = '프로그래머스/1/12906. 같은 숫자는 싫어/같은 숫자는 싫어.cpp';

/** 무너지기 전의 정상 캐시: 다른 플랫폼 폴더가 이미 기록되어 있다 */
function existingSubmission(sandbox) {
  const submission = {};
  sandbox.updateObjectDatafromPath(submission, `${HOOK}/${BOJ}`, 'sha-boj');
  sandbox.updateObjectDatafromPath(submission, `${HOOK}/${PROG}`, 'sha-prog');
  return submission;
}

describe('recordTreeItemsInStats — 업로드한 항목만 캐시에 기록', () => {
  test('blob 항목은 중첩 경로에 기록되고, 다른 플랫폼 폴더와 tree 항목이 캐시를 덮지 않는다 (e686e20 회귀)', async () => {
    const { sandbox } = await load();
    const submission = existingSubmission(sandbox);
    const dir = 'SWEA/D3/1234. 정수의 길이';
    sandbox.recordTreeItemsInStats(submission, HOOK, [
      { path: `${dir}/정수의 길이.cc`, sha: 'sha-code', mode: '100644', type: 'blob' },
      { path: `${dir}/README.md`, sha: 'sha-readme', mode: '100644', type: 'blob' },
      { path: '백준', mode: '040000', type: 'tree', sha: 'tree-sha' },
    ]);
    const read = (p) => sandbox.getObjectDatafromPath(submission, `${HOOK}/${p}`);
    assert.equal(read(`${dir}/정수의 길이.cc`), 'sha-code');
    assert.equal(read(`${dir}/README.md`), 'sha-readme');
    assert.equal(read(BOJ), 'sha-boj', 'tree 항목이 폴더 노드를 문자열로 덮으면 안 된다');
    assert.equal(read(PROG), 'sha-prog');
  });

  test('content 로 넣은 항목(전체 업로드)은 git blob SHA 를 계산해 기록한다', async () => {
    const { sandbox } = await load();
    const codes = [
      '# 한글 주석\nprint("정답")\n',
      'int main() {\r\n  return 0;\r\n}\r\n',
      '\uFEFFpublic class Main {}\n',
      '// emoji \u{1F600} 4byte\n',
      '',
      // 외톨이 서러게이트: 업로드 경로(createTree/createBlob)가 U+FFFD 로 정규화해 보내므로 그 바이트의 SHA 여야 한다
      'a\uD800b\n',
    ];
    for (const code of codes) {
      const submission = {};
      sandbox.recordTreeItemsInStats(submission, HOOK, [{ path: BOJ, mode: '100644', type: 'blob', content: code }]);
      assert.equal(sandbox.getObjectDatafromPath(submission, `${HOOK}/${BOJ}`), gitBlobSHA(code), `업로드 후 같은 코드를 다시 내면 캐시 비교로 스킵되어야 한다: ${JSON.stringify(code)}`);
    }
  });
});

/** vm 의 배열을 이쪽 배열로 옮긴다 (deepEqual 은 프로토타입도 비교한다) */
const movedFrom = async (sandbox, directory) => Array.from(await sandbox.getMovedFromFolders(HOOK, directory));

/** 저장소에 files 가 있는 상태에서 캐시를 다시 만든다 */
async function rebuilt(files) {
  const loaded = loadPlatform(new FakeGithub({ files }), 'swexpertacademy');
  await settle();
  await loaded.sandbox.updateLocalStorageStats();
  return loaded;
}

describe('문제 폴더의 실제 경로 기록 (#415)', () => {
  test('올린 파일의 폴더를 정규화한 키로 기록하고, 키는 같고 경로만 다른 폴더(lv1 → 1)는 옛 경로로 돌려준다', async () => {
    const { sandbox, store } = await load();
    await sandbox.recordUploadInStats(HOOK, 'main', [
      { path: '프로그래머스/lv1/42862. 체육복/체육복.py', mode: '100644', type: 'blob', sha: 'sha-a' },
      { path: 'README.md', mode: '100644', type: 'blob', sha: 'sha-root' },
    ]);
    assert.deepEqual(Object.values(store.get('stats').folders), ['프로그래머스/lv1/42862. 체육복']);
    assert.deepEqual(await movedFrom(sandbox, '프로그래머스/1/42862. 체육복'), ['프로그래머스/lv1/42862. 체육복']);
    assert.deepEqual(await movedFrom(sandbox, '프로그래머스/lv1/42862. 체육복'), [], '같은 폴더');
    assert.deepEqual(await movedFrom(sandbox, '프로그래머스/1/42863. 다른 문제'), [], '다른 문제');
  });

  test('재구축은 트리의 실제 폴더를 기록한다', async () => {
    const { sandbox } = await rebuilt({ '프로그래머스/lv1/42862. 체육복/체육복.py': 'a', 'README.md': 'r' });
    assert.deepEqual(await movedFrom(sandbox, '프로그래머스/1/42862. 체육복'), ['프로그래머스/lv1/42862. 체육복']);
  });

  // #419: 파일 목록에서 'Gold V/' 는 'Gold/' 보다 앞이다. 뒤쪽 폴더만 적으면 지금 쓰는 폴더가 기록되어 옛 폴더를 알 수 없다
  test('재구축은 같은 문제의 폴더가 둘이면 둘 다 기록하고, 옛 폴더는 옮기면서 지운 뒤에야 기록에서 빠진다', async () => {
    const [old, now] = ['백준/Gold V/2138. 전구와 스위치', '백준/Gold/2138. 전구와 스위치'];
    const { sandbox, store } = await rebuilt({ [`${old}/전구와 스위치.py`]: 'a', [`${old}/README.md`]: 'r', [`${now}/전구와 스위치.py`]: 'b' });
    assert.deepEqual(await movedFrom(sandbox, now), [old]);
    assert.deepEqual(await movedFrom(sandbox, old), [now]);
    assert.deepEqual(await movedFrom(sandbox, '백준/Silver/2138. 전구와 스위치'), [old, now], '티어가 또 바뀌면 둘 다 옛 폴더다');
    // 옮기지 않은 업로드(예제 파일 올리기)는 옛 폴더를 잊지 않는다
    await sandbox.recordUploadInStats(HOOK, 'main', [{ path: `${now}/input1.txt`, mode: '100644', type: 'blob', sha: 'sha-in' }]);
    assert.deepEqual(await movedFrom(sandbox, now), [old]);
    // 옮긴 업로드: 옛 폴더의 파일을 지운 항목(sha null)이 있으면 그 폴더를 기록에서 뺀다
    await sandbox.recordUploadInStats(HOOK, 'main', [
      { path: `${now}/전구와 스위치.py`, mode: '100644', type: 'blob', sha: 'sha-c' },
      { path: `${old}/전구와 스위치.py`, mode: '100644', type: 'blob', sha: null },
      { path: `${old}/README.md`, mode: '100644', type: 'blob', sha: null },
    ]);
    assert.deepEqual(await movedFrom(sandbox, now), []);
    assert.deepEqual(Object.values(store.get('stats').folders).filter((folder) => `${folder}`.includes('2138')), [now]);
  });
});

describe('updateObjectDatafromPath·getObjectDatafromPath — 파일/디렉토리 키 충돌 (#346)', () => {
  test('문자열(파일 sha) 노드를 디렉토리 키가 관통해도 크래시 없이 디렉토리로 바꿔 기록한다', async () => {
    const { updateObjectDatafromPath } = (await load()).sandbox;
    for (const [label, filePath, deepPath] of [
      // git 재귀 트리 순서: 루트 blob 'Python' 이 먼저 기록되고, 'Python3/...' 가 'Python/...' 키로 수렴한다
      ['루트 파일 + 정규화 수렴 키', 'owner/repo/Python', 'owner/repo/Python3/백준/1000.제목/제목.py'],
      ['더 깊은 위치의 파일', 'owner/repo/Python/백준', 'owner/repo/Python/백준/1000.제목/제목.py'],
    ]) {
      const submission = {};
      updateObjectDatafromPath(submission, filePath, 'sha-file');
      updateObjectDatafromPath(submission, deepPath, 'sha-code');
      assert.equal(submission.owner.repo.Python['백준']['1000.제목']['제목.py'], 'sha-code', label);
    }
  });

  test('이미 무너진 캐시에서 경로 조회가 sha 문자열의 글자를 집어오지 않는다', async () => {
    const { sandbox } = await load();
    const submission = { tester: { algorithm: { 프로그래머스: '16a08716399b003653d3cc4365681bf0fb704b4b' } } };
    assert.equal(sandbox.getObjectDatafromPath(submission, `${HOOK}/프로그래머스/0/0`), null);
  });
});

describe('recordUploadInStats — 저장 직전에 다시 읽어 다른 탭의 기록을 덮지 않는다', () => {
  test('업로드가 도는 사이 다른 탭이 남긴 캐시가 살아남는다', async () => {
    const { sandbox, store } = await load();
    store.set('stats', { version: '1.4.20', branches: { [HOOK]: 'main' }, submission: existingSubmission(sandbox) });

    // 예전 전체 업로드는 시작할 때 읽은 stats 를 수 분 뒤 통째로 저장해, 그 사이 다른 탭이 올린 문제의 캐시를 지웠다
    const staleAtStart = await sandbox.getStats();
    const otherTab = await sandbox.getStats();
    sandbox.updateObjectDatafromPath(otherTab.submission, `${HOOK}/SWEA/D3/1. 다른 탭/다른 탭.py`, 'sha-other-tab');
    await sandbox.saveStats(otherTab);

    const saved = await sandbox.recordUploadInStats(HOOK, 'main', [
      { path: '프로그래머스/2/2. 이번 업로드/이번 업로드.py', mode: '100644', type: 'blob', sha: 'sha-mine' },
    ]);
    const persisted = store.get('stats');
    const read = (p) => sandbox.getObjectDatafromPath(persisted.submission, `${HOOK}/${p}`);
    assert.equal(read('SWEA/D3/1. 다른 탭/다른 탭.py'), 'sha-other-tab');
    assert.equal(read('프로그래머스/2/2. 이번 업로드/이번 업로드.py'), 'sha-mine');
    assert.equal(read(BOJ), 'sha-boj');
    assert.equal(persisted.version, '1.4.20');
    assert.equal(sandbox.getObjectDatafromPath(saved.submission, `${HOOK}/SWEA/D3/1. 다른 탭/다른 탭.py`), 'sha-other-tab', '반환값도 저장한 최신 stats 다');
    assert.equal(sandbox.getObjectDatafromPath(staleAtStart.submission, `${HOOK}/SWEA/D3/1. 다른 탭/다른 탭.py`), null);
  });

  test('stats 가 비어 있어도 submission/branches 를 만들어 기록하고, branch 를 모르면 브랜치 기록을 지우지 않는다', async () => {
    const { sandbox, store } = await load();
    store.delete('stats');
    await sandbox.recordUploadInStats(HOOK, 'master', [{ path: 'a/b.py', mode: '100644', type: 'blob', content: 'x\n' }]);
    assert.deepEqual(store.get('stats').branches, { [HOOK]: 'master' });
    assert.equal(sandbox.getObjectDatafromPath(store.get('stats').submission, `${HOOK}/a/b.py`), gitBlobSHA('x\n'));
    await sandbox.recordUploadInStats(HOOK, undefined, []);
    assert.deepEqual(store.get('stats').branches, { [HOOK]: 'master' });
  });
});
