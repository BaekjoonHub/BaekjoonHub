'use strict';

// 번들 가드.
// scripts/ 의 소스는 ES 모듈이고, 확장에는 esbuild 가 진입점별로 묶은 dist/ 의 번들이 실린다 (npm run build, npm test 가 먼저 돌린다).
// - manifest·확장 페이지가 가리키는 파일이 빌드 결과에 없거나 릴리스 zip 에서 빠지면, 설치된 확장에서야 깨진다.
// - 다른 모듈의 이름을 import 없이 쓰면 번들에서는 그 코드 경로가 ReferenceError 로 끝난다. 테스트는 모듈들을 한 전역에 올리므로
//   (helpers/source.js) 그런 코드도 통과한다. 프로그래머스 번들이 toast.js 를 싣지 않아 전체 업로드 실패 안내가 ReferenceError 로 바뀐 적이 있다.
// - 업로드는 브랜치를 fast-forward 로만 옮긴다(commitTreeItems). force 가 꺼져 있는지는 githubCommit.test.js 가 요청 본문으로 확인한다.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const esbuild = require('esbuild');
const { source, IMPORT_LINE, EXPORT_LINE } = require('./helpers/source.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

/* 페이지의 JS 세계에 <script> 로 넣는 독립 파일. 모듈이 아니고 번들하지 않는다. */
const PAGE_SCRIPTS = ['scripts/baekjoon/statusrefresh.js', 'scripts/baekjoon/submitfilter.js'];

/** 번들에 들어가는 모듈 소스: scripts/ 아래의 .js(페이지 스크립트 제외)와 확장 페이지의 진입 파일 */
const MODULE_FILES = [
  ...fs.readdirSync(path.join(ROOT, 'scripts'), { recursive: true }).map((file) => 'scripts/' + file.split(path.sep).join('/')).filter((file) => file.endsWith('.js') && !PAGE_SCRIPTS.includes(file)).sort(),
  'popup.js',
  'welcome.js',
];

/** 주석을 뺀 코드 (정규식 가드가 원인 설명 주석에 걸리지 않게). 문자열 안의 // 는 드물어 무시한다. */
function codeOf(file) {
  return read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

/** 무엇을 읽든 호출하든 자기 자신을 돌려주는 스텁. 최상위 코드가 DOM/chrome 에 닿아도 끝까지 가게 한다. */
function universalStub() {
  const target = function stub() {};
  const proxy = new Proxy(target, {
    get: (t, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : proxy),
    apply: () => proxy,
    construct: () => proxy,
  });
  return proxy;
}

/**
 * 번들 하나를 로드한다. 최상위 런타임 오류(스텁이라 생기는 것)는 무시하고,
 * 문법 오류(SyntaxError)와 로드하면서 보낸 window.postMessage 만 모아 돌려준다.
 */
function loadBundle(filename) {
  const problems = [];
  const stub = universalStub();
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    chrome: stub,
    document: stub,
    location: stub,
    navigator: stub,
    MutationObserver: stub,
    setInterval: () => 0,
    setTimeout: () => 0,
    clearInterval() {},
    clearTimeout() {},
    fetch: () => new Promise(() => {}),
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  // 콘텐츠 스크립트가 보낸 window.postMessage 는 페이지의 message 리스너에도 전달된다. jszip 3.10 부터 든 setImmediate 폴리필이 로드할 때 보낸다.
  sandbox.postMessage = (data) => problems.push(`로드하면서 window.postMessage(${JSON.stringify(data)}) 를 보낸다`);
  vm.createContext(sandbox);
  try {
    vm.runInContext(read(filename), sandbox, { filename });
  } catch (error) {
    if (error && error.name === 'SyntaxError') problems.push(`${filename}: ${error.message}`);
  }
  return problems;
}

/** manifest, 확장 페이지, chrome.runtime.getURL('…') 이 가리키는 확장 안의 파일 */
function referencedFiles() {
  const files = new Set([
    manifest.action.default_popup,
    manifest.action.default_icon,
    ...Object.values(manifest.icons),
    manifest.background.service_worker,
    ...manifest.declarative_net_request.rule_resources.map((rule) => rule.path),
    ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
    ...manifest.content_scripts.flatMap((entry) => [...entry.js, ...(entry.css || [])]),
  ]);
  for (const file of MODULE_FILES) for (const match of codeOf(file).matchAll(/chrome\.runtime\.getURL\('([^']+)'\)/g)) files.add(match[1]);
  for (const page of [...files].filter((file) => file.endsWith('.html'))) {
    // 주소에 스킴이 있거나(https:, data:) # 로 시작하면 확장 안의 파일이 아니다
    for (const match of read(page).matchAll(/\s(?:src|href)="([^"]+)"/g)) if (!/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(match[1])) files.add(match[1].split(/[?#]/)[0]);
  }
  return [...files].sort();
}

/** 확장 페이지가 <script src> 로 싣는 파일 */
function pageScripts(page) {
  return Array.from(read(page).matchAll(/<script[^>]*\ssrc="([^"]+)"/g), (match) => match[1]);
}

/** release.yml 의 zip 줄에서 포함 경로와 -x 제외 패턴을 읽는다 */
function releaseZipList() {
  const line = read('.github/workflows/release.yml').split(/\r?\n/).find((text) => /^\s*zip -r /.test(text));
  assert.ok(line, 'release.yml 에 "zip -r" 줄이 없다');
  const unquote = (text) => text.replace(/^["']|["']$/g, '');
  const args = line.replace(/\$\{\{[^}]*\}\}/g, '').trim().split(/\s+/).slice(3).map(unquote); // zip -r <zip 이름> 뒤
  const at = args.indexOf('-x');
  return { include: at < 0 ? args : args.slice(0, at), exclude: at < 0 ? [] : args.slice(at + 1) };
}

describe('manifest 와 번들', () => {
  test('페이지 컨텍스트 스크립트(statusrefresh.js, submitfilter.js)는 BOJ 출처에만 웹 접근 가능으로 열고, 콘텐츠 스크립트에는 "world" 키가 없다', () => {
    for (const file of PAGE_SCRIPTS) {
      const entries = manifest.web_accessible_resources.filter((entry) => entry.resources.includes(file));
      assert.equal(entries.length, 1, file);
      assert.deepEqual(entries[0].matches, ['https://www.acmicpc.net/*', 'https://acmicpc.net/*']);
      assert.ok(manifest.content_scripts.every((entry) => !('world' in entry) && !entry.js.includes(file)));
    }
  });

  test('manifest 와 확장 페이지가 가리키는 파일이 모두 있고, 스크립트와 CSS 는 dist/ 의 번들 하나씩이며 문법 오류 없이 로드된다', () => {
    for (const file of referencedFiles()) assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} 이 없다 (dist/ 는 npm run build 가 만든다)`);
    const loads = [
      ...manifest.content_scripts.map((entry) => entry.js),
      [manifest.background.service_worker],
      pageScripts(manifest.action.default_popup),
      pageScripts('welcome.html'),
    ];
    for (const files of loads) {
      assert.ok(files.length === 1 && files[0].startsWith('dist/'), `${files.join(', ')}: dist/ 의 번들 하나만 싣는다 (라이브러리는 import 해서 번들에 넣는다)`);
      assert.deepEqual(loadBundle(files[0]), [], files[0]);
    }
    for (const { matches, css = [] } of manifest.content_scripts) {
      assert.ok(css.length <= 1 && css.every((file) => file.startsWith('dist/')), `${matches[0]}: CSS 는 dist/ 의 번들 하나만 싣는다 (함께 쓰는 CSS 는 @import 한다)`);
    }
  });

  test('확장 페이지의 번들에는 storage.js 가 들어가지 않는다 (import 하면 stats 를 저장한다)', () => {
    for (const file of ['popup.js', 'welcome.js']) {
      const { metafile } = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], absWorkingDir: ROOT, bundle: true, write: false, metafile: true, outdir: 'dist', logLevel: 'silent' });
      const inputs = Object.keys(metafile.inputs);
      assert.ok(inputs.includes('scripts/i18n.js'), `${file}: 번들의 입력 목록을 읽지 못했다`);
      assert.ok(!inputs.includes('scripts/storage.js'), `${file}: storage.js 를 싣는다`);
    }
  });

  test('번들에 넣은 js-sha1 로 계산한 blob SHA 가 git 의 값과 같다', () => {
    // 다른 테스트는 import 를 걷어 내고 전역의 sha1 을 쓴다(helpers/source.js). esbuild 가 패키지에서 고르는 파일은 여기서만 실행한다.
    const { outputFiles } = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'scripts/util.js')], bundle: true, write: false, format: 'iife', globalName: 'util', logLevel: 'silent' });
    const sandbox = { TextEncoder };
    vm.runInNewContext(outputFiles[0].text, sandbox);
    const body = Buffer.from('가나다\n');
    assert.equal(sandbox.util.calculateBlobSHA('가나다\n'), crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${body.length}\0`), body])).digest('hex'));
  });

  test('릴리스 zip 의 포함 목록(release.yml)에 manifest 와 확장 페이지가 가리키는 파일이 모두 들어 있고, 번들한 소스는 없다', () => {
    const { include, exclude } = releaseZipList();
    const excluded = exclude.map((pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
    const zipped = (file) => include.some((item) => file === item || file.startsWith(`${item}/`)) && !excluded.some((pattern) => pattern.test(file));
    for (const item of include) assert.ok(fs.existsSync(path.join(ROOT, item)), `포함 목록의 ${item} 이 없다 (zip 은 없는 경로를 경고만 하고 넘어간다)`);
    for (const file of referencedFiles()) assert.ok(zipped(file), `${file} 이 릴리스 zip 에 들어가지 않는다. release.yml 의 zip 줄에 더한다`);
    // css/ 에서 manifest 와 확장 페이지가 직접 가리키지 않는 파일은 dist/<플랫폼>.css 에 번들되는 소스다
    const bundledCss = fs.readdirSync(path.join(ROOT, 'css'), { recursive: true }).map((file) => 'css/' + file.split(path.sep).join('/')).filter((file) => file.endsWith('.css') && !referencedFiles().includes(file));
    for (const file of [...MODULE_FILES, ...bundledCss]) assert.ok(!zipped(file), `${file} 은 dist/ 에 번들되므로 릴리스 zip 에 넣지 않는다`);
  });
});

describe('모듈 소스', () => {
  // esbuild 가 읽은 import·export. 정규식(helpers/source.js)이 걷어 내는 것과 견준다.
  const modules = MODULE_FILES.map((file) => {
    const result = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], write: false, metafile: true, format: 'esm', logLevel: 'silent' });
    const { imports, exports } = Object.values(result.metafile.outputs)[0];
    return { file, imports, exports };
  });

  test('import 는 한 줄씩, export 는 최상위 선언 앞에만 쓴다 (테스트 헬퍼가 걷어 낼 수 있는 꼴)', () => {
    for (const { file, imports, exports } of modules) {
      const lines = read(file).split(/\r?\n/);
      const hint = `${file}: helpers/source.js 의 소스 규약을 벗어났다 (여러 줄 import, export default, export { }, re-export, 한 줄에 여러 이름)`;
      assert.equal(lines.filter((line) => IMPORT_LINE.test(line)).length, imports.length, hint);
      assert.deepEqual(lines.map((line) => EXPORT_LINE.exec(line)?.[1]).filter(Boolean).sort(), [...exports].sort(), hint);
      // 걷어 낸 것이 classic script 로 읽혀야 테스트가 vm 에 올릴 수 있다
      assert.doesNotThrow(() => new vm.Script(source(file), { filename: file }), hint);
    }
  });

  test('다른 모듈의 최상위 이름은 import 해서만 쓴다', () => {
    // define 은 선언·import 로 묶이지 않은 식별자만 바꾼다. 표식이 남으면 다른 모듈의 이름을 import 없이 쓴 것이다.
    // export 를 빠뜨린 이름도 잡도록, export 한 이름만이 아니라 모든 모듈의 최상위 선언을 건다.
    const MARK = '__BJH_NOT_IMPORTED_';
    const names = MODULE_FILES.flatMap((file) => Array.from(read(file).matchAll(/^(?:export )?(?:async function|function|const|let|class) ([\w$]+)/gm), (match) => match[1]));
    names.push('sha1', 'JSZip', 'saveAs'); // 라이브러리의 이름도 전역이 아니라 import 로만 온다
    const define = Object.fromEntries(names.map((name) => [name, MARK + name]));
    for (const file of MODULE_FILES) {
      const { code } = esbuild.transformSync(read(file), { define, logLevel: 'silent' });
      const missing = [...new Set(code.match(new RegExp(`${MARK}[\\w$]+`, 'g')) || [])].map((name) => name.slice(MARK.length));
      assert.deepEqual(missing, [], `${file}: import 없이 쓴다`);
    }
  });
});

// 아래 소스 가드는 행동 테스트(githubCommit·solutionVersions·uploadFlow)가 태우지 않는 전체 업로드 경로까지 막는다.
describe('업로드 소스 가드', () => {
  // 전체 업로드가 있는 플랫폼. 정올·DOJ·LeetCode·Codeforces 는 uploadfunctions.js 없이 upload.js 의 uploadOrThrow 를 쓴다.
  const platforms = ['baekjoon', 'programmers', 'swexpertacademy'];
  const uploadFiles = ['scripts/upload.js', 'scripts/uploadAll.js', ...platforms.map((dir) => `scripts/${dir}/uploadfunctions.js`)];
  // 커밋을 직접 만드는 파일. 프로그래머스의 uploadfunctions.js 는 upload.js 의 upload 와 uploadAll.js 의 uploadAllSolved 만 부른다.
  const committingFiles = ['scripts/upload.js', 'scripts/uploadAll.js', 'scripts/baekjoon/uploadfunctions.js', 'scripts/swexpertacademy/uploadfunctions.js'];

  test('업로드 코드는 commitTreeItems 로만 커밋한다 (ref 를 직접 옮기면 fast-forward 재시도가 빠진다)', () => {
    for (const file of uploadFiles) {
      const code = codeOf(file);
      assert.doesNotMatch(code, /\.updateHead\s*\(/, `${file}: updateHead 를 직접 부르면 fast-forward 재시도가 빠진다`);
      assert.doesNotMatch(code, /\.createCommit\s*\(/, `${file}: createCommit 은 commitTreeItems 안에서만 부른다`);
      if (committingFiles.includes(file)) assert.match(code, /\.commitTreeItems\s*\(/, `${file}: commitTreeItems 로 커밋해야 한다`);
    }
  });

  test('stats 는 저장 직전에 다시 읽어 기록하고, 캐시 비교 값은 지역 변수다', () => {
    for (const file of uploadFiles) {
      const code = codeOf(file);
      if (committingFiles.includes(file)) assert.match(code, /recordUploadInStats\s*\(/, `${file}`);
      // 업로드 시작 전에 읽은 stats 를 업로드가 끝난 뒤 통째로 저장하면 그 사이 다른 탭의 기록을 덮는다.
      // 직접 저장은 바로 앞(몇 줄 안)에서 새로 읽은 경우만 허용한다 (SWEA 의 브랜치 재확인).
      for (const match of code.matchAll(/saveStats\s*\(/g)) {
        const before = code.slice(Math.max(0, match.index - 200), match.index);
        assert.match(before, /await getStats\(\)/, `${file}: 저장 직전에 다시 읽지 않은 saveStats`);
      }
    }
    const upload = codeOf('scripts/upload.js');
    // versionUpdate 가 재구축 결과에 버전을 붙여 다시 저장하면 그 사이 다른 탭의 기록을 덮고, 재구축에 실패해도 버전이 기록된다
    const body = upload.slice(upload.indexOf('async function versionUpdate()'));
    const fn = body.slice(0, body.indexOf('\n}') + 2);
    assert.match(fn, /updateLocalStorageStats\(\{\s*version:\s*getVersion\(\)\s*\}\)/);
    assert.doesNotMatch(fn, /saveStats\s*\(/, 'versionUpdate 가 stats 를 다시 저장한다');
    // 선언 없이 대입하면 전역 변수가 되어 같은 탭의 다른 업로드와 값을 공유한다(비동기 업로드가 겹치면 섞인다).
    for (const name of ['cachedSHA', 'calcSHA']) {
      assert.match(upload, new RegExp(`\\b(?:const|let)\\s+${name}\\b`), `${name} 선언이 없다`);
      const bare = upload.split('\n').filter((line) => new RegExp(`^\\s*${name}\\s*=[^=]`).test(line));
      assert.deepEqual(bare, [], `선언 없이 ${name} 에 대입한다`);
    }
  });

  test('전체 업로드 버튼에는 진입 파일이 그 플랫폼의 uploadAllSolvedProblem 을 넘긴다', () => {
    // 버튼(util.js)은 uploadfunctions.js 를 import 하지 않는다. 인자를 빠뜨리면 버튼을 눌렀을 때에야 TypeError 가 난다.
    for (const dir of platforms) {
      assert.match(codeOf(`scripts/${dir}/${dir}.js`), /insertUploadAllButton\(uploadAllSolvedProblem\)/, dir);
    }
  });
});
