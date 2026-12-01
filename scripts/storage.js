import { isNull, getVersion } from './util.js';

/* stats 가 없으면 기본값으로 만든다. 버전이 바뀌었으면 브랜치 기록을 비운다
   (업로드 기록 submission 은 다음 업로드 때 versionUpdate 가 레포 파일 목록으로 다시 만든다). */
getStats().then((stats) => {
  if (isNull(stats)) stats = {};
  if (isNull(stats.version)) stats.version = '0.0.0';
  if (isNull(stats.branches) || stats.version !== getVersion()) stats.branches = {};
  if (isNull(stats.submission)) stats.submission = {};
  saveStats(stats);
});

/* chrome.storage.local 의 콜백 API 를 Promise 로 감싼다. 컨텍스트가 무효가 되어 get·set 이 던지면 Promise 가 reject 된다. */
export function getObjectFromLocalStorage(key) {
  return new Promise((resolve) => chrome.storage.local.get(key, (value) => resolve(value[key])));
}

export function saveObjectInLocalStorage(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, () => resolve()));
}

export function getToken() {
  return getObjectFromLocalStorage('BaekjoonHub_token');
}

export function getStats() {
  return getObjectFromLocalStorage('stats');
}

export function getHook() {
  return getObjectFromLocalStorage('BaekjoonHub_hook');
}

/** 디렉토리 정리 방식(welcome.html 의 업로드 설정): 'language' 면 언어별, 그 밖에는 플랫폼별 */
export function getOrgOption() {
  return getObjectFromLocalStorage('BaekjoonHub_OrgOption');
}

export async function getSaveExamplesOption() {
  return (await getObjectFromLocalStorage('bjhSaveExamples')) === true;
}

/** 같은 문제를 다시 풀었을 때 서로 다른 풀이를 번호 붙은 파일로 모두 남길지 (기본 꺼짐). 규칙은 utils/solutionVersions.js */
export async function getKeepSolutionVersionsOption() {
  return (await getObjectFromLocalStorage('bjhKeepSolutionVersions')) === true;
}

export function saveStats(stats) {
  return saveObjectInLocalStorage({ stats });
}

/* stats 는 통째로 읽고 고쳐 쓰는 값이라, 한 탭 안의 두 저장이 겹치면 늦게 쓴 쪽이 앞의 변경을 지운다
   (업로드 기록과 백준의 문제·코드 캐시가 서로를 덮을 수 있었다). 고쳐 쓰는 일은 여기에 한 줄로 세운다. */
let statsUpdating = Promise.resolve();

/**
 * stats 를 새로 읽어 change 로 고친 뒤 저장합니다.
 * @param {function(object): (void|Promise<void>)} change
 * @returns {Promise<object>} 저장한 stats
 */
export function updateStats(change) {
  const run = statsUpdating.then(async () => {
    const stats = (await getStats()) || {};
    await change(stats);
    await saveStats(stats);
    return stats;
  });
  statsUpdating = run.catch(() => {});
  return run;
}
