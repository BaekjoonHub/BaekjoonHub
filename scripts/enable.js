import { isNull, log } from './util.js';
import { getObjectFromLocalStorage, getToken, getHook } from './storage.js';

/* 팝업의 스위치(bjhEnable)가 꺼져 있으면 업로드하지 않는다 */
export async function checkEnable() {
  /* 확장이 갱신·재설치되어 컨텍스트가 무효가 되면 storage 접근이 reject 된다. 로더가 주기마다 reject 되지 않고 멈추도록 꺼진 것으로 본다. */
  if (!chrome.runtime?.id) return false;
  const enable = await getObjectFromLocalStorage('bjhEnable');
  if (!enable) console.log('확장이 활성화되지 않았습니다. 확장을 활성화하고 시도해주세요');
  return enable;
}

/**
 * 올릴 수 있는가: 확장이 켜져 있고(checkEnable) GitHub 저장소가 연결되어 있다.
 * DOJ·LeetCode·Codeforces 가 사이트에 요청하기 전에 본다. 정올은 연결이 없다는 것을 채점 결과 대화상자에 알리므로 checkEnable 만 본다.
 */
export async function checkReady() {
  if (!(await checkEnable())) return false;
  if (isNull(await getToken()) || isNull(await getHook())) {
    log('GitHub 저장소가 연결되어 있지 않아 올리지 않습니다');
    return false;
  }
  return true;
}
