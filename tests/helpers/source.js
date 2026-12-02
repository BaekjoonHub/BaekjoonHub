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

/** 순수 함수 모듈을 테스트와 같은 realm 에서 평가해 이름으로 꺼낸다 (vm 컨텍스트에서 만든 객체는 deepEqual 에서 프로토타입이 달라 실패한다) */
function evaluate(files, names) {
  return new Function(`${files.map(source).join('\n')}\nreturn { ${names.join(', ')} };`)();
}

/** scripts/utils/solutionPath.js 를 올리는 테스트가 utils/directory.js 대신 전역에 두는 것: 플랫폼 폴더 이름과, 기본 폴더(_defaultDir)를 그대로 돌려주는 buildDirectory */
const directoryStubs = { ...evaluate(['scripts/utils/directory.js'], ['PLATFORM_FOLDERS']), buildDirectory: async (platform, variables) => variables._defaultDir };

module.exports = { source, evaluate, directoryStubs, IMPORT_LINE, EXPORT_LINE };
