import { getObjectFromLocalStorage } from './storage.js';

/* 팝업의 스위치(bjhEnable)가 꺼져 있으면 업로드하지 않는다. 값이 없으면 켜진 것으로 본다 */
export async function checkEnable() {
  /* 확장이 갱신·재설치되어 컨텍스트가 무효가 되면 storage 접근이 reject 된다. 로더가 주기마다 reject 되지 않고 멈추도록 꺼진 것으로 본다. */
  if (!chrome.runtime?.id) return false;
  const enable = (await getObjectFromLocalStorage('bjhEnable')) !== false;
  if (!enable) console.log('확장이 활성화되지 않았습니다. 확장을 활성화하고 시도해주세요');
  return enable;
}
