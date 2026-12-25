'use strict';

// #346 언어 폴더 마이그레이션 순수 플래너 검증.
// 커밋 내용을 결정하는 planLanguageFolderMigration 과 완료 플래그 조건(isMigrationComplete)의 계획 정확성을 고정한다.
// 글루(runLanguageFolderMigrationIfNeeded)는 저장소와 GitHub 를 스텁으로 바꿔 완료 표시의 판 번호만 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { evaluate, source } = require('./helpers/source.js');

const { planLanguageFolderMigration, isMigrationComplete } = evaluate(['scripts/utils/pathNormalize.js', 'scripts/utils/languageMigration.js'], ['planLanguageFolderMigration', 'isMigrationComplete']);

const U = String.fromCodePoint(0x2005); // 제목 단어 구분자(FOUR-PER-EM SPACE)

const blob = (path, sha = 'sha-' + path, mode = '100644') => ({ path, sha, mode, type: 'blob' });
const treeDir = (path) => ({ path, sha: 'tree-' + path, mode: '040000', type: 'tree' });

test('Python3/·PyPy3/ 최상위 폴더의 blob 을 mode 를 지켜 Python/ 으로 이동(+구 경로 삭제)', () => {
  const items = [
    blob(`Python3/프로그래머스/1/131112.${U}제목/제목.py`),
    blob(`PyPy3/백준/1000.${U}제목/run.sh`, 'sha-run', '100755'),
  ];
  const plan = planLanguageFolderMigration(items);
  assert.equal(plan.moved.length, 2);
  assert.equal(plan.merged.length, 0);
  assert.equal(plan.blocked.length, 0);
  assert.deepEqual(plan.treeEntries, [
    { path: `Python/프로그래머스/1/131112.${U}제목/제목.py`, mode: '100644', type: 'blob', sha: items[0].sha },
    { path: `Python3/프로그래머스/1/131112.${U}제목/제목.py`, mode: '100644', type: 'blob', sha: null },
    { path: `Python/백준/1000.${U}제목/run.sh`, mode: '100755', type: 'blob', sha: 'sha-run' },
    { path: `PyPy3/백준/1000.${U}제목/run.sh`, mode: '100755', type: 'blob', sha: null },
  ]);
  assert.equal(isMigrationComplete(plan), false, '이동이 남아 있으면 미완료');
});

test('폴더명 표기 변형이 모두 이동 대상 — 공백/U+2005/대소문자/버전 (normalizeLanguageName 판정 재사용)', () => {
  const tops = ['Python 3', `Python${U}3`, 'python3', 'PYTHON3', 'PYTHON', 'python', 'Python2', 'pypy', 'PyPy2'];
  for (const top of tops) {
    const { moved, treeEntries } = planLanguageFolderMigration([blob(`${top}/백준/1000.제목/제목.py`)]);
    assert.equal(moved.length, 1, `'${top}/' 폴더는 이동 대상이어야 함`);
    assert.equal(treeEntries[0].path, 'Python/백준/1000.제목/제목.py');
  }
});

test('표준 폴더 Python, 비파이썬 언어·플랫폼 폴더, 최상위 파일, tree 항목, 파이썬 유사 이름은 건드리지 않음', () => {
  const plan = planLanguageFolderMigration([
    blob('Python/백준/1000.제목/제목.py'), // 표준형 top 세그먼트 "Python" 정확일치 (/i 정규식과의 상호작용 회귀 가드)
    blob('Java/백준/1000.제목/제목.java'),
    blob('MySQL/프로그래머스/131112.제목/제목.sql'),
    blob('백준/Gold/1000.제목/제목.py'),
    blob('README.md'),
    blob('Python3'), // 루트에 있는 'Python3' 이름의 파일 — 폴더가 아니므로 비대상
    blob('Python3풀이/백준/1000.제목/제목.py'), // 세그먼트 전체가 파이썬 표기가 아님
    blob('Python&nbsp;3/백준/1000.제목/제목.py'), // NBSP 엔티티 표기 — 현행 한계(비대상) 명시
    treeDir('Python3'), // tree 항목은 blob 이동으로 자연 정리되므로 계획에서 제외
  ]);
  assert.deepEqual(plan, { treeEntries: [], moved: [], merged: [], blocked: [], renamed: [] });
  assert.equal(isMigrationComplete(plan), true);
});

// #423: 백준의 C++17·Kotlin (JVM)·node.js 폴더는 다른 플랫폼의 C++·Kotlin·JavaScript 폴더와 나뉘어 있었다
test('C++17·Kotlin (JVM)·node.js 폴더도 표준 폴더로 옮기고, 바꾼 폴더 이름을 renamed 로 알린다', () => {
  const plan = planLanguageFolderMigration([
    blob('C++/백준/Gold/1000.A/A.cc', 'sha-std'),
    blob('C++/프로그래머스/0/1.A/A.cpp'),
    blob('C++14/백준/Gold/1000.A/A.cc', 'sha-14'), // 표준 폴더에 같은 파일이 있다
    blob('C++17/백준/Silver/2000.B/B.cc'),
    blob('C99/백준/1.A/A.c'),
    blob('Java/백준/1.A/A.java'),
    blob('Kotlin (JVM)/백준/1.A/A.kt'),
    blob('Kotlin (Native)/백준/2.B/B.kt'),
    blob('node.js/백준/1.A/A.js'),
  ]);
  assert.deepEqual(plan.moved, ['C++17/백준/Silver/2000.B/B.cc', 'C99/백준/1.A/A.c', 'Kotlin (JVM)/백준/1.A/A.kt', 'Kotlin (Native)/백준/2.B/B.kt', 'node.js/백준/1.A/A.js']);
  assert.deepEqual(plan.merged, ['C++14/백준/Gold/1000.A/A.cc']);
  assert.deepEqual(plan.blocked, []);
  assert.deepEqual(plan.treeEntries.filter((e) => e.sha !== null).map((e) => e.path), ['C++/백준/Silver/2000.B/B.cc', 'C/백준/1.A/A.c', 'Kotlin/백준/1.A/A.kt', 'Kotlin/백준/2.B/B.kt', 'JavaScript/백준/1.A/A.js']);
  assert.deepEqual(plan.renamed, ['C++17 → C++', 'C++14 → C++', 'C99 → C', 'Kotlin (JVM) → Kotlin', 'Kotlin (Native) → Kotlin', 'node.js → JavaScript']);
});

test('같은 문제를 여러 C++ 표준으로 풀었으면 가장 새 표준의 풀이가 남는다 (98 은 11 보다 옛 표준이다)', () => {
  const { treeEntries, moved, merged } = planLanguageFolderMigration([
    blob('C++11/백준/1000.A/A.cc', 'sha-11'),
    blob('C++14/백준/1000.A/A.cc', 'sha-14'),
    blob('C++17 (Clang)/백준/1000.A/A.cc', 'sha-17-clang'),
    blob('C++17/백준/1000.A/A.cc', 'sha-17'),
    blob('C++98/백준/1000.A/A.cc', 'sha-98'),
  ]);
  assert.deepEqual(moved, ['C++17 (Clang)/백준/1000.A/A.cc']); // 같은 표준이면 트리 순서
  assert.deepEqual(merged, ['C++17/백준/1000.A/A.cc', 'C++14/백준/1000.A/A.cc', 'C++11/백준/1000.A/A.cc', 'C++98/백준/1000.A/A.cc']);
  assert.equal(treeEntries.find((e) => e.path === 'C++/백준/1000.A/A.cc').sha, 'sha-17-clang');
  // C2x 는 숫자로 적힌 C 표준(C90·C99·C11)보다 새 표준이다
  const c = planLanguageFolderMigration([blob('C11/백준/1000.A/A.c', 'sha-c11'), blob('C2x/백준/1000.A/A.c', 'sha-c2x'), blob('C90/백준/1000.A/A.c', 'sha-c90'), blob('C99/백준/1000.A/A.c', 'sha-c99')]);
  assert.deepEqual(c.moved, ['C2x/백준/1000.A/A.c']);
  assert.deepEqual(c.merged, ['C11/백준/1000.A/A.c', 'C99/백준/1000.A/A.c', 'C90/백준/1000.A/A.c']);
  assert.equal(c.treeEntries.find((e) => e.path === 'C/백준/1000.A/A.c').sha, 'sha-c2x');
});

test('언어 조각 다음 조각을 주면 그 값인 파일만 옮긴다: 언어별 정리 모드에서 사용자가 만든 node.js/ 폴더는 그대로다', () => {
  const items = [blob('node.js/백준/Gold/1000.A/A.js'), blob('node.js/package.json'), blob('node.js/src/a.js'), blob('Python3/notes/a.md')];
  const platforms = ['백준', '프로그래머스', 'SWEA', '정올', 'DOJ'];
  assert.deepEqual(planLanguageFolderMigration(items, 0, [], platforms).moved, ['node.js/백준/Gold/1000.A/A.js']);
  assert.equal(planLanguageFolderMigration(items).moved.length, 4, '주지 않으면 지금까지처럼 모두 옮긴다');
});

test('부분집합 목적지: 충돌 파일은 병합 삭제(표준 파일 유지), 나머지는 이동 — 반쪽 폴더가 남지 않는다', () => {
  // 구 폴더에 코드+README+예제, 표준 폴더에 코드+README 만 있는 경우(#346 이후 재제출로 생김)
  const { moved, merged, treeEntries } = planLanguageFolderMigration([
    blob('Python3/백준/1000.A/A.py'),
    blob('Python3/백준/1000.A/README.md'),
    blob('Python3/백준/1000.A/input1.txt'),
    blob('Python/백준/1000.A/A.py'),
    blob('Python/백준/1000.A/README.md'),
  ]);
  assert.deepEqual(moved, ['Python3/백준/1000.A/input1.txt']);
  assert.deepEqual(merged.sort(), ['Python3/백준/1000.A/A.py', 'Python3/백준/1000.A/README.md']);
  // 표준 경로의 기존 파일은 건드리지 않고, 새로 생기는 것은 옮긴 파일뿐이다
  assert.deepEqual(treeEntries.filter((e) => e.sha !== null).map((e) => e.path), ['Python/백준/1000.A/input1.txt']);
  // 구 폴더의 blob 3개 전부 삭제 항목이 존재 → Python3/ 는 완전히 사라진다
  const deletions = treeEntries.filter((e) => e.sha === null).map((e) => e.path).sort();
  assert.deepEqual(deletions, [
    'Python3/백준/1000.A/A.py',
    'Python3/백준/1000.A/README.md',
    'Python3/백준/1000.A/input1.txt',
  ]);
});

test('여러 구 폴더가 같은 표준 경로를 노리면 CPython 계열이 우선 이동하고 나머지는 병합 삭제', () => {
  // git 트리는 경로 오름차순이라 PyPy3 가 Python3 보다 먼저 오지만, 우선순위 정렬로 Python3 이 이긴다
  const { treeEntries, moved, merged } = planLanguageFolderMigration([
    blob('PyPy3/백준/1000.제목/제목.py', 'sha-pypy'),
    blob('Python3/백준/1000.제목/제목.py', 'sha-cpython'),
  ]);
  assert.deepEqual(moved, ['Python3/백준/1000.제목/제목.py']);
  assert.deepEqual(merged, ['PyPy3/백준/1000.제목/제목.py']);
  const added = treeEntries.find((e) => e.path === 'Python/백준/1000.제목/제목.py');
  assert.equal(added.sha, 'sha-cpython');
  // 구 경로 2곳 모두 삭제 — 병합 후 구 폴더는 완전히 빈다
  assert.equal(treeEntries.filter((e) => e.sha === null).length, 2);
});

test('파일/디렉토리 자리가 충돌하는 항목은 보류하고 지우지 않으며, 계획은 유효한 git 트리다', () => {
  for (const [label, items, moved, blocked] of [
    ["루트에 'Python' 이름의 파일", [blob('Python'), blob('Python3/백준/1000.제목/제목.py')], [], ['Python3/백준/1000.제목/제목.py']],
    ['깊은 조상이 파일인 항목만 보류', [blob('Python/백준'), blob('Python3/백준/1000.제목/제목.py'), blob('Python3/프로그래머스/1.제목/제목.py')],
      ['Python3/프로그래머스/1.제목/제목.py'], ['Python3/백준/1000.제목/제목.py']],
    // 'Python3/백준' 이 파일인데 목적지 'Python/백준' 은 표준 폴더에서 디렉토리
    ['역방향: 파일 목적지가 표준 폴더의 디렉토리 자리', [blob('Python3/백준'), blob('Python/백준/1000.A/A.py')], [], ['Python3/백준']],
    // CPython 우선순위로 파일이 먼저 자리를 차지하고 깊은 항목은 보류된다
    ['이번 커밋 내 상호 충돌', [blob('Python3/백준'), blob('PyPy3/백준/1000.A/A.py')], ['Python3/백준'], ['PyPy3/백준/1000.A/A.py']],
    // 트리 정렬상 'Python2/...'(깊은 항목)가 'Python3/백준'(파일)보다 먼저 처리되는 경우
    ['이번 커밋 내 상호 충돌(역순)', [blob('Python2/백준/1000.A/A.py'), blob('Python3/백준')], ['Python2/백준/1000.A/A.py'], ['Python3/백준']],
  ]) {
    const plan = planLanguageFolderMigration(items);
    assert.deepEqual(plan.moved, moved, label);
    assert.deepEqual(plan.blocked, blocked, label);
    assert.equal(isMigrationComplete(plan), false, `${label}: 보류 상태에서는 완료 플래그를 기록하지 않는다`);
    if (moved.length === 0) assert.equal(plan.treeEntries.length, 0, `${label}: 아무것도 삭제하지 않는다`);
    for (const path of blocked) assert.ok(!plan.treeEntries.some((e) => e.path === path), `${label}: 보류한 ${path} 는 삭제하지 않는다`);
    // 신규 경로가 서로의 조상이 아니어야 한다
    const added = plan.treeEntries.filter((e) => e.sha !== null).map((e) => e.path);
    for (const a of added) for (const b of added) assert.ok(!b.startsWith(`${a}/`), `${label}: ${a} 는 ${b} 의 조상이면 안 됨`);
  }
});

test('템플릿의 ${language} 자리(조각 1)의 PyPy3 폴더는 Python 으로 옮기고 앞뒤 조각은 그대로 둔다', () => {
  const plan = planLanguageFolderMigration([
    blob('백준/PyPy3/Silver/10828.스택/스택.py'),
    blob('백준/Python3/Gold/1.A/A.py'),
    blob('백준/Java/Silver/1.A/A.java'),
    blob('PyPy3/백준/1.A/A.py'), // 조각 0 의 PyPy3 는 이 템플릿의 언어 자리가 아니다
    blob('백준/README.md'),
  ], 1, ['백준']);
  assert.deepEqual(plan.treeEntries, [
    { path: '백준/Python/Gold/1.A/A.py', mode: '100644', type: 'blob', sha: 'sha-백준/Python3/Gold/1.A/A.py' },
    { path: '백준/Python3/Gold/1.A/A.py', mode: '100644', type: 'blob', sha: null },
    { path: '백준/Python/Silver/10828.스택/스택.py', mode: '100644', type: 'blob', sha: 'sha-백준/PyPy3/Silver/10828.스택/스택.py' },
    { path: '백준/PyPy3/Silver/10828.스택/스택.py', mode: '100644', type: 'blob', sha: null },
  ]);
  assert.deepEqual(plan.moved, ['백준/Python3/Gold/1.A/A.py', '백준/PyPy3/Silver/10828.스택/스택.py']);
});

test('조각 1: 같은 문제가 이미 백준/Python/ 에 있으면 기존 병합 규칙(표준 파일 유지, 구 사본 삭제)', () => {
  const plan = planLanguageFolderMigration([
    blob('백준/PyPy3/Silver/10828.스택/스택.py', 'sha-old'),
    blob('백준/Python/Silver/10828.스택/스택.py', 'sha-new'),
  ], 1, ['백준']);
  assert.deepEqual(plan.merged, ['백준/PyPy3/Silver/10828.스택/스택.py']);
  assert.deepEqual(plan.treeEntries, [{ path: '백준/PyPy3/Silver/10828.스택/스택.py', mode: '100644', type: 'blob', sha: null }]);
});

test('조각 위치를 주지 않으면 0 — 지금까지와 같다', () => {
  const items = [blob('PyPy3/백준/1.A/A.py'), blob('백준/PyPy3/1.A/A.py')];
  assert.deepEqual(planLanguageFolderMigration(items), planLanguageFolderMigration(items, 0));
  assert.deepEqual(planLanguageFolderMigration(items).moved, ['PyPy3/백준/1.A/A.py']);
});

test('앞 조각이 맞지 않는 폴더는 건드리지 않는다: 사용자의 notes/Python3/ 는 그대로, 리터럴 조각은 정확히 일치해야 한다', () => {
  const items = [
    blob('백준/PyPy3/Silver/10828.스택/스택.py'),
    blob('notes/Python3/foo.md'),
    blob('백준2/Python3/foo.md'),
  ];
  const plan = planLanguageFolderMigration(items, 1, ['백준']);
  assert.deepEqual(plan.moved, ['백준/PyPy3/Silver/10828.스택/스택.py']);
  assert.deepEqual(planLanguageFolderMigration(items, 1, ['solutions']).moved, []);
  // null 은 변수가 든 조각 — 아무 값이나 맞는다
  assert.deepEqual(planLanguageFolderMigration(items, 1, [null]).moved.sort(), ['notes/Python3/foo.md', '백준/PyPy3/Silver/10828.스택/스택.py', '백준2/Python3/foo.md']);
});

// #423: 표를 넓히기 전에 끝난 저장소(완료 표시 true)에는 C++17·node.js 폴더가 그대로 남아 있다
test('옛 완료 표시(true)가 있어도 한 번 더 검사해 옮기고, 표준 상태가 확인된 뒤에 판 번호를 적는다', async () => {
  const HOOK = 'tester/algorithm';
  const store = { BaekjoonHub_LangFolderMigration: { [HOOK]: true } };
  const commits = [];
  let tree = [blob('C++17/백준/1000.A/A.cc'), blob('Python/백준/1.B/B.py')];
  let treeReads = 0;
  const context = vm.createContext({
    isNull: (value) => value == null,
    log: () => {},
    getOrgOption: async () => 'language',
    getObjectFromLocalStorage: async (key) => store[key],
    saveObjectInLocalStorage: async (obj) => { Object.assign(store, JSON.parse(JSON.stringify(obj))); },
  });
  for (const file of ['scripts/utils/pathNormalize.js', 'scripts/utils/pathTemplate.js', 'scripts/utils/directory.js', 'scripts/utils/languageMigration.js']) vm.runInContext(source(file), context, { filename: file });
  const git = {
    getDefaultBranchOnRepo: async () => 'main',
    getReference: async () => ({ refSHA: 'c0', ref: 'refs/heads/main' }),
    getTreeWithTruncation: async () => { treeReads += 1; return { tree, truncated: false }; },
    createTree: async () => ({ sha: 't1' }),
    createCommit: async (message) => { commits.push(message); return 'n1'; },
    updateHead: async () => {},
  };
  assert.equal(await context.runLanguageFolderMigrationIfNeeded(git, HOOK), true);
  assert.deepEqual(commits, ['refactor: 언어 폴더 표준화 C++17 → C++ -BaekjoonHub']);
  assert.equal(store.BaekjoonHub_LangFolderMigration[HOOK], true, '커밋 직후에는 완료로 적지 않는다');

  tree = [blob('C++/백준/1000.A/A.cc'), blob('Python/백준/1.B/B.py')];
  assert.equal(await context.runLanguageFolderMigrationIfNeeded(git, HOOK), false);
  assert.equal(store.BaekjoonHub_LangFolderMigration[HOOK], 2);
  assert.equal(await context.runLanguageFolderMigrationIfNeeded(git, HOOK), false);
  assert.equal(treeReads, 2, '판 번호가 적힌 뒤에는 저장소를 읽지 않는다');
});
