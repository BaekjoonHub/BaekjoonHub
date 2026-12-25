import { uploadedTreeUrl, parseNumberFromString, isNull } from '../util.js';
import { Toast } from '../toast.js';
import { getStats, getHook } from '../storage.js';
import { uploadAllIcon, confirmUploadAll, extractUploadedProblemIds } from '../uploadAll.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { uploadState } from './variables.js';

/**
 * 로딩 버튼 추가
 */
export function startUpload() {
  const elem = document.createElement('span');
  elem.id = 'BaekjoonHub_progress_anchor_element';
  elem.className = 'runcode-wrapper__8rXm';
  elem.style = 'margin-left: 10px;padding-top: 0px;';
  elem.innerHTML = `<div id="BaekjoonHub_progress_elem" class="BaekjoonHub_progress"></div>`;
  const target = document.getElementById('status-table')?.childNodes[1].childNodes[0].childNodes[3] || document.querySelector('div.table-responsive > table > tbody > tr > td:nth-child(5)');
  target.append(elem);
  if (target.childNodes.length > 0) {
    target.childNodes[0].append(elem);
  }
  startUploadCountDown();
}

/**
 * 업로드 완료 아이콘 표시 및 링크 생성
 * @param {object} branches - 브랜치 정보 ('userName/repositoryName': 'branchName')
 * @param {string} directory - 디렉토리 정보 ('백준/Gold/1. 문제이름')
 * 1. 업로드 완료 아이콘을 표시합니다.
 * 2. 아이콘 클릭 시 업로드된 GitHub 링크로 이동하는 이벤트 리스너를 등록합니다.
 */
export function markUploadedCSS(branches, directory) {
  uploadState.uploading = false;
  const elem = document.getElementById('BaekjoonHub_progress_elem');
  if (!elem) return;
  elem.className = 'markuploaded';
  const uploadedUrl = uploadedTreeUrl(branches, directory);
  elem.addEventListener("click", function() {
    window.location.href = uploadedUrl;
  });
  elem.style.cursor = "pointer";
}

/**
 * 업로드 실패 아이콘 표시
 */
function markUploadFailedCSS() {
  uploadState.uploading = false;
  const elem = document.getElementById('BaekjoonHub_progress_elem');
  if (!elem) return;
  elem.className = 'markuploadfailed';
}

/**
 * 총 실행시간이 10초를 초과한다면 실패로 간주합니다.
 */
function startUploadCountDown() {
  uploadState.uploading = true;
  uploadState.countdown = setTimeout(() => {
    if (uploadState.uploading === true) {
      markUploadFailedCSS();
    }
  }, 10000);
}

/**
 * 제출 목록 비교함수입니다. 음수면 a 가 더 좋은 제출이다. (README 의 "백준 제출 기준")
 * 1. 서브태스크 점수가 양쪽에 있고 서로 다르면 점수가 높은 쪽
 * 2. 실행시간, 3. 메모리, 4. 코드길이가 작은 쪽 (같은 값이면 다음 기준으로 넘어간다)
 * 5. 제출번호가 큰(최신) 쪽
 */
function compareSubmission(a, b) {
  const scoreA = parseNumberFromString(a.result);
  const scoreB = parseNumberFromString(b.result);
  if (!isNaN(scoreA) && !isNaN(scoreB) && scoreA !== scoreB) return scoreB - scoreA;
  if (a.runtime !== b.runtime) return a.runtime - b.runtime;
  if (a.memory !== b.memory) return a.memory - b.memory;
  if (a.codeLength !== b.codeLength) return a.codeLength - b.codeLength;
  return b.submissionId - a.submissionId;
}

/** 제출 목록에서 문제마다 가장 좋은 제출 하나씩을 고릅니다 (compareSubmission). */
export function selectBestSubmissionList(submissions) {
  const best = {}; // 문제 번호 → 제출. 번호가 키라서 결과는 번호가 작은 문제부터다 (전체 업로드가 이 순서로 받고 올린다)
  for (const submission of submissions || []) {
    const picked = best[submission.problemId];
    // 앞서 고른 제출이 더 좋을 때만 그대로 둔다
    if (picked && compareSubmission(picked, submission) < 0) continue;
    best[submission.problemId] = submission;
  }
  return Object.values(best);
}

/**
 * 프로필 페이지의 nav-tabs에 "전체제출 업로드" 버튼을 삽입합니다.
 * @param {function(): void} uploadAll - 사용자가 확인했을 때 부를 함수 (uploadfunctions.js 의 uploadAllSolvedProblem)
 */
export function insertUploadAllButton(uploadAll) {
  const navTabs = document.querySelector('ul.nav.nav-tabs');
  if (isNull(navTabs)) return;
  const li = document.createElement('li');
  const btn = document.createElement('a');
  btn.innerHTML = `${uploadAllIcon(16, 'vertical-align:middle;margin-right:4px;')}전체제출 업로드`;
  btn.style.cursor = 'pointer';
  btn.addEventListener('click', async () => {
    if (await confirmUploadAll(await describeBulkUpload())) uploadAll();
  });
  li.appendChild(btn);
  navTabs.appendChild(li);
}

/**
 * 전체 업로드를 시작하기 전에 보여 줄 안내. 프로필의 맞은 문제 목록과 업로드 기록으로 새로 올릴 문제 수를 요청 없이 어림합니다.
 * 실제 대상은 시작한 뒤 제출 목록과 레포 파일 목록으로 다시 정하므로 조금 다를 수 있다.
 * @returns {Promise<string|undefined>} 맞은 문제 목록이 없는 화면이면 undefined
 */
async function describeBulkUpload() {
  const solved = new Set([...document.querySelectorAll('.problem-list a.result-ac')].map((link) => link.textContent.trim()));
  if (solved.size === 0) return undefined;
  const uploaded = extractUploadedProblemIds(await getStats(), await getHook(), PLATFORM_FOLDERS.baekjoon);
  const left = [...solved].filter((id) => !uploaded.has(id)).length;
  return `새로 올릴 문제는 약 ${left}개입니다. 맞은 문제 ${solved.size}개 중 ${solved.size - left}개는 이미 올라가 있습니다.`;
}

/**
 * v1.7.2 까지의 업로드가 백준의 403 응답을 풀이로 올린 문제가 있으면(extractUploadedProblemIds), 고치는 방법을 알립니다.
 */
export async function noticeBlockedUploads() {
  const count = extractUploadedProblemIds(await getStats(), await getHook(), PLATFORM_FOLDERS.baekjoon, true).size;
  if (count > 0) Toast.raiseToast(`백준이 요청을 막았을 때 잘못 올라간 풀이 ${count}개를 찾았습니다. '전체제출 업로드'를 누르면 다시 올립니다.`, 15000);
}

export function convertResultTableHeader(header) {
  switch (header) {
    case '문제번호':
    case '문제':
    case 'Problem':
      return 'problemId';
    case '난이도':
      return 'level';
    case '결과':
    case 'Result':
      return 'result';
    case '문제내용':
      return 'problemDescription';
    case '언어':
    case 'Language':
      return 'language';
    case '제출 번호':
    case 'Submission #':
      return 'submissionId';
    case '아이디':
    case 'User':
      return 'username';
    case '제출시간':
    case '제출한 시간':
    case 'Submitted':
      return 'submissionTime';
    case '시간':
    case 'Time':
      return 'runtime';
    case '메모리':
    case 'Memory':
      return 'memory';
    case '코드 길이':
    case 'Code Length':
      return 'codeLength';
    default:
      return 'unknown';
  }
}

export function convertImageTagAbsoluteURL(doc = document) {
  if(isNull(doc)) return;
  // img src 와 a href 의 상대 경로를 절대 주소로 바꾼다. currentSrc 는 DOMParser 문서에서 항상 빈 문자열이라 속성값을 읽는다.
  for (const [selector, attribute] of [['img[src]', 'src'], ['a[href]', 'href']]) {
    for (const x of doc.querySelectorAll(selector)) {
      const raw = x.getAttribute(attribute);
      if (!raw || raw.startsWith('#')) continue; // 페이지 안 링크는 그대로 둔다
      try {
        x.setAttribute(attribute, new URL(raw, location.origin).href);
      } catch (e) {
        // 주소로 읽을 수 없는 값은 그대로 둔다
      }
    }
  }
}

/**
 * 확장 파일을 페이지의 JS 세계에서 돌도록 <script> 요소로 넣는다(콘텐츠 스크립트는 격리된 세계라 페이지의 객체가 안 보인다).
 * 요소 id 로 페이지당 한 번만 넣고(콘텐츠 스크립트가 한 번 더 떠도 두 벌이 되지 않는다), 실패해도 호출한 쪽을 멈추지 않는다.
 * 파일은 manifest 의 web_accessible_resources 에 있어야 한다.
 * @param {string} id - 요소 id
 * @param {string} file - 확장 루트 기준 경로
 */
export function injectPageScript(id, file) {
  try {
    if (document.getElementById(id)) return;
    const script = document.createElement('script');
    script.id = id;
    script.src = chrome.runtime.getURL(file);
    script.onerror = () => console.warn(`${file} 을 불러오지 못했습니다.`);
    (document.head || document.documentElement).appendChild(script);
  } catch (error) {
    console.warn(`${file} 을 페이지에 넣지 못했습니다.`, error);
  }
}
