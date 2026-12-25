import { isNull, isEmpty, preProcessEmptyObj, toPathSegment, parseNumberFromString, getDateString, unescapeHtml, log, solvedTierName } from '../util.js';
import { buildDirectory } from '../utils/directory.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { RESULT_CATEGORY, getLanguageExtension } from './variables.js';
import { fetchBoj } from './fetch.js';
import { PROBLEM_CACHE_FORMAT, updateProblemsFromStats, getProblemFromStats, getSubmitCodeFromStats, updateSubmitCodeFromStats, getSolvedACFromStats, updateSolvedACFromStats } from './storage.js';
import { convertResultTableHeader, convertImageTagAbsoluteURL, selectBestSubmissionList } from './util.js';

/*
  문제가 맞았다면 문제 관련 데이터를 파싱하는 함수의 모음입니다.
  풀이 업로드는 findData()·findDataOfSubmission(), 전체 업로드의 목록은 findUniqueResultTableListByUsername(),
  예제 업로드는 parseSampleData()·parseProblemDescription() 등을 직접 부릅니다.
*/

export function parseSampleData(doc) {
  const samples = [];
  let i = 1;
  while (true) {
    const inputContainer = doc.querySelector(`#sample-input-${i}`);
    const outputContainer = doc.querySelector(`#sample-output-${i}`);
    if (!inputContainer && !outputContainer) break;
    const inputEl = inputContainer?.tagName === 'PRE' ? inputContainer : inputContainer?.querySelector('pre');
    const outputEl = outputContainer?.tagName === 'PRE' ? outputContainer : outputContainer?.querySelector('pre');
    samples.push({
      input: inputEl ? inputEl.innerText : '',
      output: outputEl ? outputEl.innerText : '',
    });
    i++;
  }
  return samples;
}

/*
  bojData를 초기화하는 함수로 문제 요약과 코드를 파싱합니다.

  - 문제 설명: problem_description
  - Github repo에 저장될 디렉토리: directory
  - 커밋 메시지: message 
  - 백준 문제 분류: problem_tags
  - 파일명: fileName
  - Readme 내용 : readme
*/
export async function findData(data) {
  try {
    if (isNull(data)) {
      const table = findFromResultTable();
      if (isEmpty(table)) return null;
      // 자동 업로드는 맨 위 제출과 같은 언어로 낸 내 제출 가운데 가장 최근에 맞은 것을 쓴다 (과거 best 가 아닌 현재 제출).
      // includes: 부분 점수('pac')도 맞은 것으로 본다
      const username = findUsername();
      data = table.find((row) => row.resultCategory.includes(RESULT_CATEGORY.RESULT_ACCEPTED) && row.username.includes(username) && row.language.includes(table[0].language));
      if (isNull(data)) return null;
    }
    return await findDataOfSubmission(data);
  } catch (error) {
    console.error(error);
  }
  return null;
}

/** 대회 문제(번호가 1000 미만이거나 숫자가 아님)인가. 정책상 올리지 않는다. */
export function isContestProblem(problemId) {
  return !(Number(problemId) >= 1000);
}

/**
 * 제출 하나(제출 목록의 한 줄)의 문제 정보와 코드를 가져와 올릴 내용을 만듭니다. 가져오지 못하면 이유를 담아 throw 합니다.
 * @param {object} data - 제출 목록의 한 줄 { problemId, submissionId, language, … }
 * @returns {Promise<object>} data 에 문제 정보와 { directory, fileName, message, readme, code, samples } 를 더한 것
 */
export async function findDataOfSubmission(data) {
  if (isContestProblem(data.problemId)) throw new Error(`정책상 대회 문제는 업로드 되지 않습니다. 대회 문제가 아니라고 판단된다면 이슈로 남겨주시길 바랍니다.\n문제 ID: ${data.problemId}`);
  const info = await findProblemInfoAndSubmissionCode(data.problemId, data.submissionId);
  if (isNull(info)) throw new Error('제출 번호를 찾지 못했습니다.');
  data = { ...data, ...info };
  const detail = await makeDetailMessageAndReadme(preProcessEmptyObj(data));
  return { ...data, ...detail }; // detail 만 반환해도 되나, 확장성을 위해 모든 데이터를 반환합니다.
}

/**
 * 백준 풀이 폴더 경로. 풀이 업로드와 예제 업로드가 같은 폴더를 쓰도록 여기에서만 만든다
 * (예제 업로드가 따로 만들던 기본 경로는 번호 뒤가 보통 공백이라, 풀이 폴더 옆에 폴더가 하나 더 생겼다).
 * @param {string} problemId
 * @param {string} title
 * @param {string} level - 'Gold V' 같은 등급 이름
 * @param {string} language - 언어별 정리와 템플릿의 ${language} 에 쓴다. 예제 업로드는 언어를 몰라 ''
 * @returns {Promise<string>}
 */
export function buildBojDirectory(problemId, title, level, language) {
  const tier = level.replace(/ .*/, '');
  const safeTitle = toPathSegment(title);
  return buildDirectory('baekjoon', {
    platform: PLATFORM_FOLDERS.baekjoon,
    level: tier,
    levelFull: level,
    id: problemId,
    title: safeTitle,
    language,
    _defaultDir: `${PLATFORM_FOLDERS.baekjoon}/${tier}/${problemId}. ${safeTitle}`, // 번호 뒤는 U+2005 (제목의 공백을 바꾸는 문자와 같다)
  });
}

/**
 * 문제의 상세 정보를 가지고, 문제의 업로드할 디렉토리, 파일명, 커밋 메시지, 문제 설명을 파싱하여 반환합니다.
 * @param {Object} data
 * @returns {Object} { directory, fileName, message, readme, code }
 */
async function makeDetailMessageAndReadme(data) {
  const { problemId, result, title, level, problem_tags,
    problem_description, problem_input, problem_output, sections, submissionTime,
    code, language, memory, runtime, samples, deleted } = data;
  const score = parseNumberFromString(result);
  const directory = await buildBojDirectory(problemId, title, level, langVersionRemove(language));
  const message = `[${level}] Title: ${title}, Time: ${runtime} ms, Memory: ${memory} KB`
    + ((isNaN(score)) ? ' ' : `, Score: ${score} point `) // 서브 태스크가 있는 문제로, 점수가 있는 경우 점수까지 커밋 메시지에 표기
    + `-BaekjoonHub`;
  const category = problem_tags.join(', ');
  const fileName = `${toPathSegment(title)}.${getLanguageExtension(language)}`;
  const dateInfo = submissionTime ?? getDateString(new Date(Date.now()));
  // prettier-ignore-start
  const readme = `# [${level}] ${title} - ${problemId} \n\n`
    + `[문제 링크](https://acmicpc.net/problem/${problemId}) \n\n`
    + `### 성능 요약\n\n`
    + `메모리: ${memory} KB, `
    + `시간: ${runtime} ms, `
    + `언어: ${language}`
    + (isNaN(score) ? '' : `, 점수: ${score}점`) // 부분 점수를 받은 제출이 README 에서 만점 풀이로 읽히지 않게 한다 (#424)
    + `\n\n`
    + `### 분류\n\n`
    + `${category || "Empty"}\n\n`
    + (deleted
        ? `### 안내\n\n`
          + `이 문제는 출제자에 의해 삭제되었거나 비공개 상태로 전환되어 설명을 가져올 수 없습니다.\n\n`
          + `### 제출 일자\n\n${dateInfo}\n\n`
        : (!!problem_description
            ? ''
              + `### 제출 일자\n\n`
              + `${dateInfo}\n\n`
              + `### 문제 설명\n\n${problem_description}\n\n`
              + `### 입력 \n\n ${problem_input}\n\n`
              + `### 출력 \n\n ${problem_output}\n\n`
              + (sections || []).map((section) => `### ${section.title}\n\n${section.html}\n\n`).join('')
            : ''));
  // prettier-ignore-end
  return {
    directory,
    fileName,
    message,
    readme,
    code,
    samples
  };
}

/*
  현재 로그인된 유저를 파싱합니다.
*/
export function findUsername() {
  const el = document.querySelector('a.username');
  if (isNull(el)) return null;
  const username = el?.innerText?.trim();
  if (isEmpty(username)) return null;
  return username;
}

/*
  유저 정보 페이지에서 유저 이름을 파싱합니다.
*/
export function findUsernameOnUserInfoPage() {
  const el = document.querySelector('div.page-header > h1');
  if (isNull(el)) return null;
  const username = el.textContent.trim();
  if (isEmpty(username)) return null;
  return username;
}

/*
  결과 테이블의 존재 여부를 확인합니다.
*/
export function isExistResultTable() {
  return document.getElementById('status-table') !== null;
}

/*
  결과 테이블을 파싱하는 함수입니다.
*/
function parsingResultTableList(doc) {
  const table = doc.getElementById('status-table');
  if (isNull(table)) return [];
  const headers = Array.from(table.rows[0].cells, (x) => convertResultTableHeader(x.innerText.trim()));

  const list = [];
  for (let i = 1; i < table.rows.length; i++) {
    const row = table.rows[i];
    const cells = Array.from(row.cells, (x, index) => {
      switch (headers[index]) {
        case 'result':
          return { result: x.innerText.trim(), resultCategory: x.firstChild.getAttribute('data-color').replace('-eng', '').trim() };
        case 'language':
          return unescapeHtml(x.innerText).replace(/\/.*$/g, '').trim();
        case 'submissionTime':
          const el = x.querySelector('a.show-date');
          if (isNull(el)) return null;
          /* 화면에 그려진 표의 data-original-title(백준 툴팁, 월에 0 을 채우지 않음)은 fetch 로 받은 표에는 없다.
             단건·전체 업로드의 제출 일자 형식이 같도록 data-timestamp(초)가 있으면 항상 그것으로 만든다. */
          const timestamp = Number(el.getAttribute('data-timestamp'));
          return timestamp ? getDateString(new Date(timestamp * 1000)) : el.getAttribute('data-original-title') || null;
        case 'problemId':
          const a = x.querySelector('a.problem_title');
          if (isNull(a)) return null;
          return {
            problemId: a.getAttribute('href').replace(/^.*\/([0-9]+)$/, '$1'),
          };
        default:
          return x.innerText.trim();
      }
    });
    let obj = {};
    obj.elementId = row.id;
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = cells[j];
    }
    obj = { ...obj, ...obj.result, ...obj.problemId};
    list.push(obj);
  }
  log('TableList', list);
  return list;
}

/*
  제출 화면의 데이터를 파싱하는 함수로 다음 데이터를 확인합니다.
    - 유저이름: username
    - 실행결과: result (화면의 글), resultCategory (data-color)
    - 메모리: memory
    - 실행시간: runtime
    - 제출언어: language
    - 제출시간: submissionTime
    - 제출번호: submissionId
    - 문제번호: problemId
    - 표의 행(tr)의 id: elementId
*/
export function findFromResultTable() {
  if (!isExistResultTable()) {
    log('Result table not found');
  }
  return parsingResultTableList(document);
}

/*
  문제 페이지의 문서에서 다음 정보를 읽습니다. 문제 번호나 설명이 없으면 빈 객체를 돌려줍니다.

    - 문제 번호: problemId
    - 문제 제목: title
    - 문제 설명: problem_description
    - 문제 입력값: problem_input
    - 문제 출력값: problem_output
    - 추가 영역(서브태스크 등): sections
    - 예제 입출력: samples
*/
export function parseProblemDescription(doc = document) {
  const descEl = doc.getElementById('problem_description');
  if (isNull(descEl)) return {};
  const problemId = doc.getElementsByTagName('title')[0]?.textContent?.split(':')[0]?.replace(/[^0-9]/, '') || '';
  const title = doc.getElementById('problem_title')?.textContent?.trim() ?? '';
  // innerHTML 을 그대로 쓴다: 글자 < 는 &lt; 로 나오는데 디코드하면 GitHub 이 태그로 읽는다
  const html = (el) => {
    if (isNull(el)) return '';
    convertImageTagAbsoluteURL(el);
    removeIndent(el);
    return el.innerHTML.trim();
  };
  const problem_description = html(descEl);
  const problem_input = html(doc.getElementById('problem_input')) || 'Empty';
  const problem_output = html(doc.getElementById('problem_output')) || 'Empty';
  // 인터랙션·구현·서브태스크 같은 추가 영역. 제목은 그 영역의 h2 다
  const sections = Array.from(doc.querySelectorAll('.problem-text[id^="problem_custom_"], .problem-text[id^="problem_subtask"]'), (el) => ({
    title: el.closest('section')?.querySelector('h2')?.textContent?.trim() || el.id,
    html: html(el),
  })).filter((section) => section.html);
  const samples = parseSampleData(doc);
  if (problemId && problem_description) return { problemId, title, problem_description, problem_input, problem_output, sections, samples };
  return {};
}

/** 제목: solved.ac 제목, 없으면 백준 페이지의 제목, 그것도 없으면 `문제 번호`. NFD 한글이 폴더·파일 이름이 되지 않게 NFC 로 맞춘다. */
export function pickProblemTitle(problemId, solvedTitle, pageTitle) {
  return (solvedTitle || pageTitle || `문제 ${problemId}`).normalize('NFC');
}

/** pre·code·textarea 밖의 글에서 줄바꿈 뒤 들여쓰기를 지운다: 빈 줄 다음의 탭·공백 4칸은 Markdown 에서 코드 블록이 된다. */
function removeIndent(node) {
  for (const child of node.childNodes) {
    if (child.nodeType === 3) child.data = child.data.replace(/\n[ \t]+/g, '\n');
    else if (!/^(PRE|CODE|TEXTAREA)$/.test(child.tagName)) removeIndent(child);
  }
}

async function fetchProblemDescriptionById(problemId) {
  const res = await fetchBoj(`/problem/${problemId}`);
  if (res.status === 404) {
    // 404 = 출제자가 삭제했거나 비공개 처리된 문제. 제출 이력엔 남아있어 업로드 대상에 포함되지만
    // 설명 페이지는 가져올 수 없다. 소스코드는 보존하고 README에 안내를 남기도록 placeholder 반환.
    return {
      problemId: String(problemId),
      deleted: true,
      problem_description: '',
      problem_input: '',
      problem_output: '',
      sections: [],
      samples: [],
    };
  }
  if (!res.ok) throw new Error(`백준 요청 실패 (${res.status}) /problem/${problemId}`);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return parseProblemDescription(doc);
}

async function fetchSubmitCodeById(submissionId) {
  const res = await fetchBoj(`/source/download/${submissionId}`);
  // 오류 응답의 본문을 풀이 코드로 올리지 않는다
  if (!res.ok) throw new Error(`백준 요청 실패 (${res.status}) /source/download/${submissionId}`);
  return res.text();
}

async function fetchSolvedACById(problemId) {
  return chrome.runtime.sendMessage({sender: "baekjoon", task : "SolvedApiCall", problemId : problemId});
}

async function getProblemDescriptionById(problemId) {
  let problem = await getProblemFromStats(problemId);
  // 형식 표식이 다른 항목(예전 버전이 저장한 디코드·화면 DOM 설명, src="" 그림, 추가 영역·제목 없음)은 다시 받는다
  if (isNull(problem) || problem.format !== PROBLEM_CACHE_FORMAT) {
    problem = await fetchProblemDescriptionById(problemId);
    if (problem && problem.problemId && problem.problem_description) {
      updateProblemsFromStats(problem); // not await
    }
  }
  return problem;
}

async function getSubmitCodeById(submissionId) {
  let code = await getSubmitCodeFromStats(submissionId);
  // v1.7.2 까지는 막힌 요청의 403 응답 본문을 코드로 캐시했다. 캐시 수명(1주)이 지난 뒤에는 이 검사를 지워도 된다.
  if (isNull(code) || code.includes('<title>403</title>403 Forbidden')) {
    code = await fetchSubmitCodeById(submissionId);
    updateSubmitCodeFromStats({ submissionId, code }); // not await
  }
  return code;
}

export async function getSolvedACById(problemId) {
  let jsonData = await getSolvedACFromStats(problemId);
  if (isNull(jsonData)) {
    jsonData = await fetchSolvedACById(problemId);
    updateSolvedACFromStats({ problemId, jsonData }); // not await
  }
  return jsonData;
}

/**
 * 제출 소스코드, 문제 설명, 예시 입력, 예시 출력, 문제 태그를 반환합니다.
 * @param {Object} problemId
 * @param {Object} submissionId
 * @returns {Object} { problemId, submissionId, code, problem_description, problem_input, problem_output, problem_tags }
 */
async function findProblemInfoAndSubmissionCode(problemId, submissionId) {
  log('in find with promise');
  if (isNull(problemId) || isNull(submissionId)) return null;
  const [description, code, solvedJson] = await Promise.all([
    getProblemDescriptionById(problemId),
    getSubmitCodeById(submissionId),
    getSolvedACById(problemId),
  ]);
  // solved.ac 응답이 없어도(429 지속 실패, service worker 재기동 등) 업로드는 진행되도록 fallback.
  const safeSolved = solvedJson || {};
  const problem_tags = Array.isArray(safeSolved.tags)
    ? safeSolved.tags.flatMap((tag) => tag.displayNames).filter((tag) => tag.language === 'ko').map((tag) => tag.name)
    : [];
  const title = pickProblemTitle(problemId, safeSolved.titleKo, description?.title);
  const level = solvedTierName(safeSolved.level);

  const { problem_description, problem_input, problem_output, sections, samples, deleted } = description || {};
  return {
    problemId, submissionId, title, level, code,
    problem_description, problem_input, problem_output, sections: sections || [], problem_tags,
    samples: samples || [],
    deleted: Boolean(deleted),
  };
}

/**
 * user가 "맞았습니다!!" 결과를 맞은 중복되지 않은 제출 결과 리스트를 가져오는 함수
 * @param username: 백준 아이디
 * @returns Promise<Array<Object>>
 */
export async function findUniqueResultTableListByUsername(username) {
  return selectBestSubmissionList(await findResultTableListByUsername(username));
}

/**
 * user가 "맞았습니다!!" 결과를 맞은 모든 제출 결과 리스트를 가져오는 함수
 * @param username: 백준 아이디
 * @return Promise<Array<Object>>
 */
async function findResultTableListByUsername(username) {
  const result = [];
  let doc = await findHtmlDocumentByUrl(`/status?user_id=${username}&result_id=4`);
  if (doc.getElementById('status-table') === null) {
    throw new Error('status-table을 찾을 수 없습니다. 로그인/백준 페이지 상태를 확인해 주세요.');
  }
  for (;;) {
    result.push(...parsingResultTableList(doc));
    const next_page = doc.getElementById('next_page');
    if (next_page === null) return result;
    doc = await findHtmlDocumentByUrl(new URL(next_page.getAttribute('href'), location.origin).toString());
  }
}

/**
 * url에 해당하는 html 문서를 가져오는 함수
 * @param url: url 주소
 * @returns html document
 */
async function findHtmlDocumentByUrl(url) {
  const res = await fetchBoj(url);
  if (!res.ok) throw new Error(`백준 요청 실패 (${res.status}) ${url}`);
  const text = await res.text();
  const parser = new DOMParser();
  return parser.parseFromString(text, 'text/html');
}

/**
 * 백준이 표기한 언어에서 공백으로 띄운 버전을 뗍니다. ("Python 3.8" → "Python", "Java 11" → "Java", "PyPy3" 는 그대로)
 * @param {string} lang
 * @return {string}
 */
function langVersionRemove(lang) {
  const parts = lang.split(' ');
  if (/^\d/.test(parts[parts.length - 1])) parts.pop();
  return parts.join(' ');
}
