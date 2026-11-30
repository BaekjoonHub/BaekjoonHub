import { toPathSegment, getDateString, isEmpty, isNull } from '../util.js';
import { extensionFromFileLabel } from '../utils/languageExtension.js';
import { buildDirectory } from '../utils/directory.js';

/*
  문제가 맞았다면 문제 관련 데이터를 파싱하는 함수의 모음입니다.
  모든 해당 파일의 모든 함수는 parseData()를 통해 호출됩니다.
*/

/* 빈칸 채우기 문제: 입력 칸의 값을 끼워 넣어 코드 원문을 다시 만든다 */
function reconstructFillBlankCode(node) {
  let result = '';
  for (const child of node.childNodes) {
    if (child.tagName === 'INPUT') {
      result += child.value;
    } else if (child.childNodes && child.childNodes.length > 0) {
      result += reconstructFillBlankCode(child);
    } else {
      result += child.textContent;
    }
  }
  return result;
}

/*
  bojData를 초기화하는 함수로 문제 요약과 코드를 파싱합니다.
  - directory : 레포에 기록될 폴더명
  - message : 커밋 메시지
  - fileName : 파일명
  - readme : README.md에 작성할 내용
  - code : 소스코드 내용
*/
export async function parseData() {
  const lessonEl = document.querySelector('.lesson-content') || document.querySelector('[data-lesson-id]');
  const problemId = lessonEl.getAttribute('data-lesson-id');
  const level = lessonEl.getAttribute('data-challenge-level');
  /* 레슨 페이지의 og:url / twitter:url 은 모두 사이트 루트(https://programmers.co.kr/)를 가리키므로
     문제 링크로 쓸 수 없다. 전체 업로드 경로(fetchProblemCodeAndData)와 동일하게 문제 번호로 구성한다. */
  const link = `https://school.programmers.co.kr/learn/courses/30/lessons/${problemId}`;
  // 구분은 README 에만 쓰므로 폴더 이름용 변환(전각 문자·U+2005)을 거치지 않는다 (#421)
  const division = [...document.querySelector('ol.breadcrumb').childNodes]
    .filter((x) => x.className !== 'active')
    .map((x) => (x.innerText || '').trim())
    .filter((x) => x)
    .join(' > ');
  const title = document.querySelector('.algorithm-title .challenge-title').textContent.replace(/\\n/g, '').trim();
  const problem_description = document.querySelector('div.guide-section-description > div.markdown').innerHTML;
  /* `split('.')[1]` 은 탭 라벨에 점이 없으면 undefined 라 `제목.undefined` 가 올라갔다
     (실제 사례: 프로그래머스 SQL 문제). 대량 업로드 경로와 같은 헬퍼로 통일한다. */
  const language_extension = extensionFromFileLabel(document.querySelector('div.editor > ul > li.nav-item > a').innerText);
  const codeTextarea = document.querySelector('textarea#code');
  const codeMirrorEl = document.querySelector('.CodeMirror');
  const fillBlankInputs = document.querySelectorAll('input[name^="input_code"]');
  let code;
  if (codeMirrorEl && codeMirrorEl.CodeMirror) {
    code = codeMirrorEl.CodeMirror.getValue();
  } else if (codeTextarea) {
    code = codeTextarea.value;
  } else if (fillBlankInputs.length > 0) {
    const pre = fillBlankInputs[0].closest('pre');
    code = reconstructFillBlankCode(pre);
  } else {
    code = '';
  }
  const result_message =
    [...document.querySelectorAll('#output .console-message')]
      .map((node) => node.textContent)
      .filter((text) => text.includes(':'))
      .reduce((cur, next) => (cur ? `${cur}<br/>${next}` : next), '');
  const { runtime, memory } = parsePassedPerformance([...document.querySelectorAll('td.result.passed')].map((x) => x.innerText)) ?? {};

  /*프로그래밍 언어별 폴더 정리 옵션을 위한 언어 값 가져오기*/
  const language = document.querySelector('div#tour7 > button').textContent.trim();

  return makeData({ link, problemId, level, title, problem_description, division, language_extension, code, result_message, runtime, memory, language, submissionTime: getDateString(new Date(Date.now())) });
}

/* 통과 칸 글자에서 가장 느린 칸의 시간·메모리를 고른다. SQL 처럼 측정값이 없으면 undefined */
function parsePassedPerformance(texts) {
  const cells = texts.map((text) => text.match(/([\d.]+)\s*ms,\s*([\d.]+)\s*MB/)).filter(Boolean);
  if (cells.length === 0) return undefined;
  const [, ms, mb] = cells.reduce((slow, cell) => (Number(cell[1]) > Number(slow[1]) ? cell : slow));
  return { runtime: `${ms} ms`, memory: `${mb} MB` };
}

/* 전체 업로드(fetchProblemCodeAndData)는 채점 결과와 제출 시각을 볼 수 없어 runtime·memory·result_message·submissionTime 없이 부른다.
   그때 README 에는 성능 요약·채점결과·제출 일자 절이 없다(커밋 메시지는 전체 업로드가 쓰지 않는다). */
async function makeData(origin) {
  const { problem_description, problemId, level, result_message, division, language_extension, title, runtime, memory, code, language, link, submissionTime } = origin;
  const directory = await buildDirectory('programmers', {
    platform: '프로그래머스',
    level,
    id: problemId,
    title: toPathSegment(title),
    language,
    _defaultDir: `프로그래머스/${level}/${problemId}. ${toPathSegment(title)}`,
  });
  const levelWithLv = `${level}`.includes('lv') ? level : `lv${level}`.replace('lv', 'level ');
  const message = `[${levelWithLv}] Title: ${title}${isNull(runtime) ? '' : `, Time: ${runtime}, Memory: ${memory}`} -BaekjoonHub`;
  const fileName = `${toPathSegment(title)}.${language_extension}`;
  // prettier-ignore
  const readme =
    `# [${levelWithLv}] ${title} - ${problemId} \n\n`
    + `[문제 링크](${link}) \n\n`
    + (isNull(runtime) ? '' : `### 성능 요약\n\n메모리: ${memory}, 시간: ${runtime}, 언어: ${language}\n\n`)
    + `### 구분\n\n`
    + `${division}\n\n`
    + (isEmpty(result_message) ? '' : `### 채점결과\n\n${result_message}\n\n`)
    + (isEmpty(submissionTime) ? '' : `### 제출 일자\n\n${submissionTime}\n\n`)
    + `### 문제 설명\n\n`
    + `${problem_description}\n\n`
    + `> 출처: 프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges`;
  return { problemId, directory, message, fileName, readme, code };
}

/**
 * 프로그래머스 풀이 목록 페이지에서 모든 풀이 완료된 문제를 파싱합니다.
 */
export async function findAllSolvedProblems() {
  const problems = [];
  let page = 1;
  while (true) {
    const res = await fetch(`/api/v2/school/challenges/?perPage=100&statuses[]=solved&order=acceptance_desc&search=&page=${page}`);
    // 읽지 못한 것을 "풀이 없음"으로 넘기면 전체 업로드가 이미 모두 올렸다고 안내한다
    if (!res.ok) throw new Error(`프로그래머스 풀이 목록 조회 실패 (${res.status})`);
    const data = await res.json();
    if (!data.result || data.result.length === 0) break;
    for (const item of data.result) {
      problems.push({
        problemId: String(item.id),
        title: item.title,
        level: String(item.level),
      });
    }
    if (page >= data.totalPages) break;
    page++;
  }
  return problems;
}

/**
 * 개별 문제 페이지에서 코드와 메타데이터를 가져옵니다. 가져오지 못하면 이유를 담아 throw 합니다(전체 업로드가 결과에 보여 준다).
 */
export async function fetchProblemCodeAndData(problemInfo) {
  const { problemId, level } = problemInfo;
  const res = await fetch(`/learn/courses/30/lessons/${problemId}`);
  if (!res.ok) throw new Error(`프로그래머스 요청 실패 (${res.status})`);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Extract code from textarea#code
  const codeEl = doc.querySelector('textarea#code');
  const code = codeEl ? codeEl.value : '';
  if (!code) throw new Error('제출한 코드를 찾지 못했습니다.');

  // 제목은 단건 업로드처럼 문제 페이지에서 읽는다. 목록 API 의 제목은 띄어쓰기가 다른 문제가 있어 폴더·파일 이름이 달라진다 (#425)
  const title = doc.querySelector('.algorithm-title .challenge-title')?.textContent.trim() || problemInfo.title;

  // Extract language extension from editor tab
  const langTab = doc.querySelector('div.editor ul li.nav-item a, .editor .nav-item a');
  const language_extension = extensionFromFileLabel(langTab ? langTab.textContent : '');

  // Extract problem description
  const descEl = doc.querySelector('div.guide-section-description > div.markdown');
  const problem_description = descEl ? descEl.innerHTML : '';

  // Extract division from breadcrumb
  const breadcrumb = doc.querySelector('ol.breadcrumb');
  const division = breadcrumb
    ? [...breadcrumb.querySelectorAll('li')]
        .filter((x) => !x.classList.contains('active'))
        .map((x) => x.textContent.trim())
        .filter((x) => x)
        .join(' > ')
    : '코딩테스트 연습';

  // Extract language name for org option
  const langBtnEl = doc.querySelector('div#tour7 > button, .language-select button');
  const language = langBtnEl ? langBtnEl.textContent.trim() : language_extension;

  const link = `https://school.programmers.co.kr/learn/courses/30/lessons/${problemId}`;

  return makeData({ link, problemId, level, title, problem_description, division, language_extension, code, language });
}
