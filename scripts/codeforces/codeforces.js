import { isNull, log, isNotEmpty, uploadFailureReason } from '../util.js';
import { Toast, ToastType } from '../toast.js';
import { getToken, getHook } from '../storage.js';
import { uploadUnlessSame, uploadOrThrow } from '../upload.js';
import { checkEnable } from '../enable.js';
import { pickUploads, isFresh, isJudging, isPractice, makeData } from './parsing.js';

/*
  Codeforces 는 제출하면 내 제출 목록(/contest/<번호>/my, /problemset/status?my=on)으로 옮겨 간다(페이지를 새로 받는다).
  그때 공개 API(user.status)로 내 최근 제출을 받아, 방금 맞은 풀이를 GitHub 에 올린다. 코드는 API 가 주지 않아 제출 페이지에서 읽는다.
  정답인지는 화면의 글자가 아니라 API 가 준 데이터(verdict)로 정한다.

  Codeforces 서버에 요청할 때 지킬 것:
  - API 는 2초에 한 번까지만 부를 수 있다 (https://codeforces.com/apiHelp). 내 제출 목록을 열었을 때와, 채점 중이거나 호출이 실패해 다시 볼 때(RETRY_DELAYS)만 부른다.
  - 올릴 풀이 하나에 제출 페이지를 한 번만 받는다.
*/
const handled = new Set(); // 이미 올리려 한 제출 번호. 실패한 제출은 페이지를 새로 고치면 다시 올린다

/* 채점 중인 제출이 남아 있을 때 다시 보기까지 기다리는 시간(ms). API 호출 제한보다 길게 둔다. */
const RETRY_DELAYS = [3000, 5000, 8000, 13000, 21000, 34000];

startLoader();

function startLoader() {
  const { pathname, search } = location;
  const mine = /\/my\/?$/.test(pathname) || (/\/status\/?$/.test(pathname) && new URLSearchParams(search).get('my') === 'on');
  /* 로그인하면 머리글 오른쪽 위에 내 프로필로 가는 링크가 있다 */
  const handle = document.querySelector('.lang-chooser a[href^="/profile/"]')?.textContent.trim();
  if (mine && handle) checkSubmissions(handle, 0);
}

/**
 * 내 최근 제출을 받아, 방금 맞은 풀이 가운데 아직 올리지 않은 것을 올립니다. reject 되지 않는다.
 * @param {string} handle - 로그인한 계정
 * @param {number} retry - 채점 중이거나 API 가 실패해 다시 본 횟수
 */
async function checkSubmissions(handle, retry) {
  try {
    if (!(await checkEnable())) return;
    if (isNull(await getToken()) || isNull(await getHook())) {
      log('GitHub 저장소가 연결되어 있지 않아 올리지 않습니다');
      return;
    }
    /* shortcut: 최근 50개만 본다. 올릴 수 있는 시간(CODEFORCES_FRESH_MS, 1시간) 안의 제출을 덮을 만큼이다. 한 시간에 50개를 넘게 내는 사람이 보이면 페이지를 넘겨 받는다 */
    const response = await fetch(`/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=50`, { cache: 'no-store' });
    /* 실패하면 HTTP 상태와 함께 { status: 'FAILED', comment } 를 준다 */
    const body = await response.json().catch(() => null);
    if (body?.status !== 'OK') throw new Error(`내 제출 목록을 받지 못했습니다 (${body?.comment ?? response.status})`);
    const now = Date.now();
    for (const submission of pickUploads(body.result, now)) {
      if (handled.has(submission.id)) continue;
      handled.add(submission.id);
      await uploadSubmission(submission);
    }
    /* 올릴 수 있는 제출이 채점 중일 때만 다시 본다. 대회 중 제출은 대회 동안 API 를 더 부르지 않으려고 뺀다 */
    const judging = body.result.some((submission) => isJudging(submission) && isPractice(submission) && isFresh(submission, now));
    if (judging && retry < RETRY_DELAYS.length) setTimeout(() => checkSubmissions(handle, retry + 1), RETRY_DELAYS[retry]);
  } catch (error) {
    console.error('[BaekjoonHub] Codeforces 의 내 제출 목록을 확인하지 못했습니다.', error);
    /* 다른 탭이 2초 안에 API 를 부른 때('Call limit exceeded') 같은 일시적인 실패일 수 있어, 조금 뒤에 다시 본다. 이미 올린 제출은 handled 가 거른다 */
    if (retry < RETRY_DELAYS.length) setTimeout(() => checkSubmissions(handle, retry + 1), RETRY_DELAYS[retry]);
  }
}

/**
 * 맞은 제출 하나를 GitHub 에 올리고 토스트로 알립니다. reject 되지 않는다.
 * @param {object} submission - user.status 의 result 항목
 */
async function uploadSubmission(submission) {
  const { contestId, index } = submission.problem;
  const page = `/contest/${contestId}/submission/${submission.id}`;
  let link; // 보안 확인에 막혔을 때 토스트에 넣을 제출 페이지 링크
  try {
    const response = await fetch(page);
    /* Cloudflare 보안 확인 응답에는 이 헤더가 붙는다. 상태 코드로는 가리지 않는다 (https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/) */
    if (response.headers.get('cf-mitigated') === 'challenge') {
      link = { href: page, text: '제출 페이지 열기' };
      throw new Error('Cloudflare 보안 확인이 제출 페이지 요청을 막았습니다. 제출 페이지를 한 번 열어 확인을 마친 뒤 이 목록을 새로 고치면 다시 올립니다.');
    }
    if (!response.ok) throw new Error(`제출 페이지를 받지 못했습니다 (${response.status})`);
    const code = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('#program-source-text')?.textContent;
    if (!isNotEmpty(code)) throw new Error('제출한 코드를 읽지 못했습니다');

    const bojData = await makeData(submission, code);
    log('bojData', bojData);
    await uploadUnlessSame(bojData, (branches, directory, committed) => {
      if (committed) new Toast(`Codeforces ${bojData.problemId} 풀이를 GitHub 에 올렸습니다.`, ToastType.Succes, 5000);
    }, uploadOrThrow);
  } catch (error) {
    console.error('[BaekjoonHub] Codeforces 업로드 중 오류가 발생했습니다.', error);
    Toast.raiseToast(`Codeforces ${contestId}${index} 풀이를 GitHub 에 올리지 못했습니다: ${uploadFailureReason(error)}`, link ? 15000 : 5000, link);
  }
}
