import { isNull, log, uploadFailureReason } from '../util.js';
import { Toast, ToastType } from '../toast.js';
import { getToken, getHook } from '../storage.js';
import { uploadUnlessSame } from '../upload.js';
import { checkEnable } from '../enable.js';
import { SUBMISSION_QUERY, isJudged, isUploadable, makeData } from './parsing.js';
import { uploadOneSolveProblemOnGit } from './uploadfunctions.js';

/*
  LeetCode 는 제출하면 새로 고침 없이 /problems/<문제>/submissions/<제출 번호>/ 로 옮겨 간다. 주소가 바뀌는 것을 MutationObserver 로 알아채고,
  그 제출의 상세(GraphQL submissionDetails)를 받아 정답이면 GitHub 에 올린다. (LeetHub-2.0 이 제출을 읽는 것과 같은 API 다)
  - 정답인지는 화면의 글자가 아니라 받은 데이터(statusCode)로 정한다.
  - 예전 제출의 상세 화면을 열어도 같은 주소가 된다. 그래서 방금 낸 제출만 올린다 (LEETCODE_FRESH_MS).
  - 대회 화면(/contest/…)의 제출은 보지 않는다. 대회 중에는 풀이를 공개할 수 없다.

  LeetCode 서버에 요청할 때 지킬 것:
  - 스스로 주기적으로 받지 않는다. 제출 상세 화면으로 옮겨 간 때와, 채점 중이거나 받기가 실패해 다시 볼 때(RETRY_DELAYS)만 제출 상세를 받는다.
*/
let observer;
let lastPath = null;
let queue = Promise.resolve(); // 한 번에 하나씩 처리한다
const handled = new Set(); // 이미 본 제출 번호. 올리지 못한 제출은 페이지를 새로 고치면 다시 본다

/* 채점이 끝나지 않았을 때 다시 보기까지 기다리는 시간(ms) */
const RETRY_DELAYS = [1000, 2000, 3000, 5000, 8000, 13000];

startLoader();

function startLoader() {
  observer = new MutationObserver(onPageChange);
  observer.observe(document.body, { childList: true, subtree: true });
  onPageChange();
}

function onPageChange() {
  if (location.pathname === lastPath) return;
  lastPath = location.pathname;
  const id = /^\/problems\/[^/]+\/submissions\/(\d+)\/?$/.exec(lastPath)?.[1];
  if (isNull(id) || handled.has(id)) return;
  /* 확장이 갱신되어 컨텍스트가 무효가 되면 storage 접근이 계속 reject 된다 */
  if (!chrome.runtime?.id) {
    observer.disconnect();
    return;
  }
  handled.add(id);
  queue = queue.then(() => checkSubmission(Number(id)));
}

/**
 * 제출 상세를 받습니다. 같은 출처라 로그인 쿠키가 함께 가고, CSRF 토큰은 사이트의 화면이 하는 대로 헤더에 싣는다.
 * @param {number} id - 제출 번호
 * @returns {Promise<(object|null)>} submissionDetails. 로그인하지 않았거나 내 제출이 아니면 null
 */
async function fetchSubmission(id) {
  const csrf = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie)?.[1] ?? '';
  const response = await fetch('/graphql/', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrftoken': csrf },
    body: JSON.stringify({ query: SUBMISSION_QUERY, variables: { submissionId: id }, operationName: 'submissionDetails' }),
  });
  if (!response.ok) throw new Error(`제출 상세를 받지 못했습니다 (${response.status})`);
  return (await response.json()).data?.submissionDetails ?? null;
}

/**
 * 채점이 끝난 제출 상세를 받습니다. 채점 중이거나 받기가 실패하면(429·5xx 같은 일시적인 실패일 수 있다) RETRY_DELAYS 만큼 기다렸다가 다시 받는다.
 * 볼 수 없는 제출(null)은 다시 받아도 같아 바로 돌려준다.
 * @param {number} id - 제출 번호
 * @returns {Promise<(object|null)>} submissionDetails. 다시 받기를 다 써도 받지 못하면 마지막 오류를 던진다
 */
async function fetchJudged(id) {
  let details;
  let failure;
  for (const delay of [0, ...RETRY_DELAYS]) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      details = await fetchSubmission(id);
      failure = null;
    } catch (error) {
      failure = error;
      continue;
    }
    if (isNull(details) || isJudged(details)) return details;
  }
  if (failure) throw failure;
  return details;
}

/**
 * 제출 하나를 보고, 방금 맞은 풀이면 GitHub 에 올리고 토스트로 알립니다. reject 되지 않는다.
 * @param {number} id - 제출 번호
 */
async function checkSubmission(id) {
  let details;
  try {
    if (!(await checkEnable())) return;
    if (isNull(await getToken()) || isNull(await getHook())) {
      log('GitHub 저장소가 연결되어 있지 않아 올리지 않습니다');
      return;
    }
    details = await fetchJudged(id);
  } catch (error) {
    /* 올릴 제출인지 알기 전의 실패라 토스트는 띄우지 않는다. 예전 제출이나 남의 제출을 열었을 때도 생긴다 */
    console.error('[BaekjoonHub] LeetCode 의 제출 상세를 받지 못했습니다.', error);
    return;
  }
  if (!isUploadable(details, Date.now())) return;
  try {
    const bojData = await makeData(details);
    log('bojData', bojData);
    await uploadUnlessSame(bojData, (branches, directory, committed) => {
      if (committed) new Toast(`LeetCode ${bojData.problemId}번 풀이를 GitHub 에 올렸습니다.`, ToastType.Succes, 5000);
    }, uploadOneSolveProblemOnGit);
  } catch (error) {
    console.error('[BaekjoonHub] LeetCode 업로드 중 오류가 발생했습니다.', error);
    Toast.raiseToast(`LeetCode 풀이를 GitHub 에 올리지 못했습니다: ${uploadFailureReason(error)}`);
  }
}
