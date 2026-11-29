import { isNull, uploadedTreeUrl } from '../util.js';
import { uploadAllIcon, confirmUploadAll } from '../uploadAll.js';
import { uploadState } from './variables.js';

/**
 * 로딩 버튼 추가
 */
export function startUpload() {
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
  if (!isNull(target)) {
    target.prepend(elem);
  } else {
    /* 결과 페이지 DOM이 없는 화면(제자리 업로드: solvingProblem.do 등)에서는
       우하단 고정 배지로 진행 상태를 표시한다. */
    elem.classList.add('BJH_fixed_badge');
    document.body.appendChild(elem);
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
  if (isNull(elem)) return;
  elem.className = 'markuploaded';
  const uploadedUrl = uploadedTreeUrl(branches, directory);
  /* 고정 배지(제자리 업로드)에서는 내부 글리프(~13x24px)가 아니라 48px 원 전체가
     클릭 타깃이 되도록 anchor 에 리스너를 건다. 새 탭으로 열어 현재 화면을 유지한다. */
  const anchor = document.getElementById('BaekjoonHub_progress_anchor_element');
  const isFixedBadge = !isNull(anchor) && anchor.classList.contains('BJH_fixed_badge');
  const clickTarget = isFixedBadge ? anchor : elem;
  clickTarget.addEventListener("click", function() {
    if (isFixedBadge) window.open(uploadedUrl, '_blank');
    else window.location.href = uploadedUrl;
  });
  clickTarget.style.cursor = "pointer";
  scheduleFixedBadgeRemoval();
}

/**
 * 업로드 실패 아이콘 표시
 */
export function markUploadFailedCSS() {
  uploadState.uploading = false;
  const elem = document.getElementById('BaekjoonHub_progress_elem');
  if (isNull(elem)) return;
  elem.className = 'markuploadfailed';
  scheduleFixedBadgeRemoval();
}

/**
 * 제자리 업로드의 우하단 고정 배지가 화면을 계속 가리지 않도록,
 * 최종 상태(✓/✗) 표시 후 일정 시간이 지나면 제거합니다.
 * (결과 페이지의 인라인 아이콘에는 영향 없음. 새 제출로 업로드가 다시
 * 진행 중인 경우에는 제거하지 않는다.)
 */
function scheduleFixedBadgeRemoval(delayMs = 20000) {
  const anchor = document.getElementById('BaekjoonHub_progress_anchor_element');
  if (isNull(anchor) || !anchor.classList.contains('BJH_fixed_badge')) return;
  setTimeout(() => {
    const cur = document.getElementById('BaekjoonHub_progress_anchor_element');
    if (!isNull(cur) && cur.classList.contains('BJH_fixed_badge') && uploadState.uploading !== true) {
      cur.remove();
    }
  }, delayMs);
}

/**
 * 총 실행시간이 20초를 초과한다면 실패로 간주합니다.
 * (느린 네트워크에서 업로드가 실제로는 성공하는데 실패 아이콘이 표시되던 오탐을 줄이기 위해 10초 → 20초)
 */
function startUploadCountDown() {
  uploadState.uploading = true;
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

