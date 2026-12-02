'use strict';

// 풀이를 올릴 폴더와 파일 이름(scripts/utils/solutionPath.js). 일곱 플랫폼의 parsing.js 와 백준의 예제 업로드가 buildDirectory 에 넘기는 (플랫폼 키, 변수)를 통째로 비교한다.
// 사용자 경로 템플릿은 변수에 있는 이름만 바꾸므로(없는 이름은 빈 문자열, 값이 undefined 인 이름은 'undefined'),
// 변수가 하나 늘거나 빠지면 템플릿을 쓰는 사용자의 폴더가 달라지고, 캐시 키(폴더/파일 이름)가 달라져 같은 풀이를 다시 올린다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { source, directoryStubs } = require('./helpers/source.js');

const U = String.fromCodePoint(0x2005); // 기본 폴더 이름에서 문제 번호 뒤와 제목의 단어 사이에 오는 공백 (FOUR-PER-EM SPACE)

/** util.js · solutionPath.js 와 files 를 올린다. buildDirectory 가 받은 (키, 변수)는 calls 에 쌓인다 */
function load(files, extra = {}) {
  const calls = [];
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    ...directoryStubs,
    // 받은 것을 남기는 buildDirectory 로 바꾼다. { ...variables }: 이 영역의 객체로 옮긴다 (deepEqual 은 프로토타입도 비교한다). 값이 undefined 인 이름도 그대로 남는다
    buildDirectory: async (platform, variables) => {
      calls.push([platform, { ...variables }]);
      return variables._defaultDir;
    },
    ...extra,
  });
  for (const file of ['scripts/util.js', 'scripts/utils/solutionPath.js', ...files]) vm.runInContext(source(file), context, { filename: file });
  return { context, calls };
}

const BOJ_FILES = ['scripts/baekjoon/variables.js', 'scripts/baekjoon/parsing.js'];
const BOJ_VARIABLES = { platform: '백준', level: 'Bronze', levelFull: 'Bronze V', id: '1000', title: 'A＋B', _defaultDir: `백준/Bronze/1000.${U}A＋B` };

const CASES = [
  {
    name: '백준: 티어 이름(levelFull)과 그 첫 단어(level), 언어는 버전을 뗀 이름',
    files: BOJ_FILES,
    make: (context) =>
      context.makeDetailMessageAndReadme({ problemId: '1000', result: '맞았습니다!!', title: 'A+B', level: 'Bronze V', problem_tags: ['수학'], code: 'x', language: 'Java 11', memory: 1, runtime: 2 }),
    expected: ['baekjoon', { ...BOJ_VARIABLES, language: 'Java' }],
    fileName: 'A＋B.java',
  },
  {
    name: '프로그래머스: 레벨 숫자, 언어는 화면 표기 그대로',
    files: ['scripts/utils/languageExtension.js', 'scripts/programmers/parsing.js'],
    make: (context) => context.makeData({ link: 'L', problemId: '43165', level: '2', title: '타겟 넘버', division: 'D', language_extension: 'py', code: 'x', language: 'Python3' }),
    expected: ['programmers', { platform: '프로그래머스', level: '2', id: '43165', title: `타겟${U}넘버`, language: 'Python3', _defaultDir: `프로그래머스/2/43165.${U}타겟${U}넘버` }],
    fileName: `타겟${U}넘버.py`,
  },
  {
    name: 'SWEA: 모두 대문자인 언어는 첫 글자만 대문자로',
    files: ['scripts/swexpertacademy/parsing.js'],
    make: (context) => context.makeData({ link: 'L', problemId: '1961', level: 'D2', title: '숫자 배열 회전', extension: 'py', code: 'x', runtime: 'R', memory: 'M', length: '1', language: 'PYTHON' }),
    expected: ['swea', { platform: 'SWEA', level: 'D2', id: '1961', title: `숫자${U}배열${U}회전`, language: 'Python', _defaultDir: `SWEA/D2/1961.${U}숫자${U}배열${U}회전` }],
    fileName: `숫자${U}배열${U}회전.py`,
  },
  {
    name: '정올: 티어 이름(levelFull)과 그 첫 단어(level)',
    files: ['scripts/jungol/variables.js', 'scripts/jungol/parsing.js'],
    make: (context) => context.makeData({ m_time: 23, m_memory: 9184, language: 'PYTHON3', source: [{ source: 'x' }], problemId: 6268, additional: { time: 0 }, problemInfo: { title: '어떤 함수 f(x)', tier: { tier: 5 }, fTier: null } }),
    expected: ['jungol', { platform: '정올', level: 'Bronze', levelFull: 'Bronze I', id: '6268', title: `어떤${U}함수${U}f（x）`, language: 'Python', _defaultDir: `정올/Bronze/6268.${U}어떤${U}함수${U}f（x）` }],
    fileName: `어떤${U}함수${U}f（x）.py`,
  },
  {
    name: 'DOJ: 티어 이름(levelFull)과 그 첫 단어(level)',
    files: ['scripts/doj/variables.js', 'scripts/doj/parsing.js'],
    make: (context) => context.makeData({ problemDisplayId: 1, language: 'cpp17', createdAt: '2026-11-22T11:46:16.048Z' }, { titles: { ko: '레몬 게임 (Easy)' }, difficulty: 6 }, 'x'),
    expected: ['doj', { platform: 'DOJ', level: 'Silver', levelFull: 'Silver V', id: '1', title: `레몬${U}게임${U}（Easy）`, language: 'C++', _defaultDir: `DOJ/Silver/1.${U}레몬${U}게임${U}（Easy）` }],
    fileName: `레몬${U}게임${U}（Easy）.cpp`,
  },
  {
    name: 'LeetCode: 난이도가 level 이고 levelFull 은 없다',
    files: ['scripts/leetcode/variables.js', 'scripts/leetcode/parsing.js'],
    make: (context) => context.makeData({ code: 'x', timestamp: 0, lang: { name: 'python3', verboseName: 'Python3' }, question: { questionFrontendId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' } }),
    expected: ['leetcode', { platform: 'LeetCode', level: 'Easy', id: '1', title: `Two${U}Sum`, language: 'Python', _defaultDir: `LeetCode/Easy/1.${U}Two${U}Sum` }],
    fileName: `Two${U}Sum.py`,
  },
  {
    name: 'Codeforces: 난이도 숫자가 level 이고 levelFull 은 없다',
    files: ['scripts/codeforces/variables.js', 'scripts/codeforces/parsing.js'],
    make: (context) => context.makeData({ creationTimeSeconds: 0, problem: { contestId: 4, index: 'A', name: 'Watermelon', rating: 800 }, programmingLanguage: 'C++20 (GCC 13-64)' }, 'x'),
    expected: ['codeforces', { platform: 'Codeforces', level: '800', id: '4A', title: 'Watermelon', language: 'C++', _defaultDir: `Codeforces/800/4A.${U}Watermelon` }],
    fileName: 'Watermelon.cpp',
  },
];

for (const { name, files, make, expected, fileName } of CASES) {
  test(name, async () => {
    const { context, calls } = load(files);
    const data = await make(context);
    assert.deepEqual(calls, [expected]);
    assert.equal(data.directory, expected[1]._defaultDir);
    assert.equal(data.fileName, fileName);
  });
}

test('백준 예제 업로드: 풀이 업로드와 같은 변수에 언어만 빈 문자열이다 (같은 폴더에 올라간다)', async () => {
  const committed = [];
  const { context, calls } = load([...BOJ_FILES, 'scripts/baekjoon/uploadfunctions.js'], {
    getToken: async () => 'token',
    getHook: async () => 'me/repo',
    samplesToFileEntries: () => [{ filename: 'input.txt', content: '1 2' }],
    recordUploadInStats: async () => {},
    GitHub: class {
      async getDefaultBranchOnRepo() { return 'main'; }
      async createBlob(content, path) { return path; }
      async commitTreeItems(branch, items) { committed.push(...items); }
    },
  });
  // parsing.js 가 선언한 뒤에 바꾼다
  context.parseProblemDescription = () => ({ problemId: '1000', title: '페이지 제목' });
  context.getSolvedACById = async () => ({ titleKo: 'A+B', level: 1 });
  await context.uploadExamplesFromProblemPage([{ input: '1 2', output: '3' }]);
  assert.deepEqual(calls, [['baekjoon', { ...BOJ_VARIABLES, language: '' }]]);
  assert.deepEqual(committed, [`백준/Bronze/1000.${U}A＋B/input.txt`]);
});
