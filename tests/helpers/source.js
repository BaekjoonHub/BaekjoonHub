'use strict';

// scripts/ 의 소스는 ES 모듈이고, 확장에는 esbuild 가 진입점별로 묶은 dist/ 의 번들이 실린다.
// 테스트는 파일을 골라 한 vm 전역에 올리고 나머지는 전역 스텁으로 채우므로, import 문과 export 키워드를 걷어 낸
// 스크립트로 읽는다. import 한 이름은 그 전역에서 찾게 되어, 스텁을 전역에 두는 방식이 그대로 통한다.
// 걷어 내는 정규식이 기대는 소스 규약과 import 가 빠짐없이 적혔는지는 bundleGuards.test.js 가 확인한다.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

/* 소스 규약: import 는 파일 맨 위에 한 줄씩(상대 경로의 .js, 또는 npm 패키지 이름), export 는 최상위 선언 앞에만 쓴다 (export default · export { } · re-export 없음) */
const IMPORT_LINE = /^import (?:(?:[\w$]+|\{ [\w$]+(?:, [\w$]+)* \}) from )?'(?:\.{1,2}\/[\w./-]+\.js|[\w-]+)';$/;
const EXPORT_LINE = /^export (?:async function|function|const|let|class) ([\w$]+)/;

/** 모듈 소스에서 import 문과 export 키워드를 걷어 낸 스크립트 */
function source(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8')
    .split('\n')
    .filter((line) => !IMPORT_LINE.test(line.trimEnd()))
    .map((line) => (EXPORT_LINE.test(line) ? line.slice('export '.length) : line))
    .join('\n');
}

/** 모듈을 테스트와 같은 realm 에서 평가해 이름으로 꺼낸다. globals: 모듈이 import 하는 이름의 스텁 (vm 컨텍스트에서 만든 객체는 deepEqual 에서 프로토타입이 달라 실패한다) */
function evaluate(files, names, globals = {}) {
  return new Function(...Object.keys(globals), `${files.map(source).join('\n')}\nreturn { ${names.join(', ')} };`)(...Object.values(globals));
}

/** 진짜 buildDirectory. 스토리지만 스텁이다: template(경로 템플릿)과 orgOption(정리 방식)을 주지 않으면 기본 설정이다 */
function directoryBuilder(template, orgOption) {
  const globals = { getObjectFromLocalStorage: async () => template, getOrgOption: async () => orgOption };
  return evaluate(['scripts/utils/pathNormalize.js', 'scripts/utils/pathTemplate.js', 'scripts/utils/directory.js'], ['buildDirectory'], globals).buildDirectory;
}

module.exports = { source, evaluate, directoryBuilder, IMPORT_LINE, EXPORT_LINE };
