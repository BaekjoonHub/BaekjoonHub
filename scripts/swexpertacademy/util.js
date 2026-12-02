import { isNull, uploadedTreeUrl } from '../util.js';
import { Toast, ToastType } from '../toast.js';
import { uploadAllIcon, confirmUploadAll } from '../uploadAll.js';
import { uploadState } from './variables.js';

/**
 * 결과 페이지(problemSolver.do)의 버튼 옆에 로딩 아이콘을 넣고 20초 워치독을 켭니다.
 * 풀이 화면(solvingProblem.do)에는 넣을 곳이 없어 아이콘 없이 올리고, 끝나면 문제 번호를 넣은 토스트로 알린다(#431).
 * @param {string} problemId - 토스트에 쓸 문제 번호
 */
export function startUpload(problemId) {
  uploadState.problemId = problemId;
  // getElementById는 미존재 시 null을 반환하므로 isNull로 체크해야 한다.
  let elem = document.getElementById('BaekjoonHub_progress_anchor_element');
  if (isNull(elem)) {
    elem = document.createElement('span');
    elem.id = 'BaekjoonHub_progress_anchor_element';
  }
  elem.innerHTML = `<div id="BaekjoonHub_progress_elem" class="BaekjoonHub_progress"></div>`;
  const target = document.querySelector('div.box-list > div.box-list-inner > div.right_answer > span.btn_right')
    || document.querySelector('div.box-list div.right_answer span.btn_right')
    || document.querySelector('div.right_answer span.btn_right')
    || document.querySelector('div.box-list-inner');
  if (!isNull(target)) target.prepend(elem);
  startUploadCountDown();
}
/**
 * 업로드 완료를 알립니다. 결과 페이지에서는 완료 아이콘을 표시하고, 아이콘을 누르면 업로드된 GitHub 폴더로 이동한다.
 * 아이콘이 없는 풀이 화면에서는 토스트로 알린다.
 * @param {object} branches - 브랜치 정보 ('userName/repositoryName': 'branchName')
 * @param {string} directory - 디렉토리 정보 ('백준/Gold/1. 문제이름')
 * @param {boolean} [committed] - 새로 커밋했는가. 같은 코드라 건너뛰었거나 바뀐 파일이 없으면 참이 아니다
 */
export function markUploadedCSS(branches, directory, committed) {
  uploadState.uploading = false;
  const elem = document.getElementById('BaekjoonHub_progress_elem');
  if (isNull(elem)) {
    const id = uploadState.problemId;
    new Toast(committed ? `SWEA ${id}번 풀이를 GitHub 에 올렸습니다.` : `SWEA ${id}번: 같은 코드가 이미 GitHub 에 올라가 있습니다.`, ToastType.Succes, 5000);
    return;
  }
  elem.className = 'markuploaded';
  const uploadedUrl = uploadedTreeUrl(branches, directory);
  elem.addEventListener("click", function() {
    window.location.href = uploadedUrl;
  });
  elem.style.cursor = "pointer";
}

/**
 * 업로드 실패를 알립니다. 결과 페이지에서는 실패 아이콘을, 아이콘이 없는 풀이 화면에서는 토스트를 띄운다.
 */
export function markUploadFailedCSS() {
  uploadState.uploading = false;
  const elem = document.getElementById('BaekjoonHub_progress_elem');
  if (!isNull(elem)) elem.className = 'markuploadfailed';
  // startUpload 전의 실패(결과 페이지의 파싱 오류)는 지금처럼 알리지 않는다
  else if (!isNull(uploadState.problemId)) Toast.raiseToast(`SWEA ${uploadState.problemId}번 풀이를 GitHub 에 올리지 못했습니다.`);
}

/**
 * 총 실행시간이 20초를 초과한다면 실패로 간주합니다.
 * (느린 네트워크에서 업로드가 실제로는 성공하는데 실패 아이콘이 표시되던 오탐을 줄이기 위해 10초 → 20초)
 */
function startUploadCountDown() {
  uploadState.uploading = true;
  // 풀이 화면에서 다시 Pass 하면 앞 업로드의 워치독이 새 업로드를 실패로 알리지 않게 지운다
  clearTimeout(uploadState.countdown);
  uploadState.countdown = setTimeout(() => {
    if (uploadState.uploading === true) {
      markUploadFailedCSS();
    }
  }, 20000);
}

/**
 * 로그인한 유저의 닉네임을 가져옵니다.
 * @returns {string} 유저 닉네임이며 없을 시에 null을 반환
 */
export function getNickname() {
  const el = document.querySelector('#Beginner')
    || document.querySelector('header > div > span.name')
    || document.querySelector('header span.name')
    || document.querySelector('header .name')
    || document.querySelector('.user_info .name');
  return (el?.innerText || '').trim();
}

/**
 * 유저 코드 목록 페이지에 "전체제출 업로드" 버튼을 삽입합니다.
 * @param {function(): void} uploadAll - 사용자가 확인했을 때 부를 함수 (uploadfunctions.js 의 uploadAllSolvedProblem)
 */
export function insertUploadAllButton(uploadAll) {
  const header = document.querySelector('h4.club_box_tit');
  if (isNull(header)) return;
  const btn = document.createElement('button');
  // 이 버튼은 SWEA의 searchForm 안에 들어간다. 기본 submit 동작으로 페이지가 새로고침되지 않게 한다.
  btn.type = 'button';
  btn.innerHTML = `${uploadAllIcon(14, 'vertical-align:middle;margin-right:3px;')}전체제출 업로드`;
  btn.className = 'BJH_uploadall_btn';
  btn.style.cssText = 'cursor:pointer;margin-left:10px;padding:2px 8px;background:transparent;color:#2e2e2e;border:1px solid #ccc;border-radius:3px;font-size:13px;font-weight:400;vertical-align:middle;line-height:22px;';
  btn.addEventListener('click', async (event) => {
    event.preventDefault();
    if (await confirmUploadAll()) uploadAll();
  });
  header.appendChild(btn);
}

