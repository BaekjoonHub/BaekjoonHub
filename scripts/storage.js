import { isNull, getVersion } from './util.js';

/* 예전 버전이 chrome.storage.sync 에 둔 값을 local 로 한 번 옮긴다 (옮겼으면 isSync 가 true) */
chrome.storage.local.get('isSync', (data) => {
  const keys = ['BaekjoonHub_token', 'BaekjoonHub_username', 'pipe_baekjoonhub', 'stats', 'BaekjoonHub_hook', 'mode_type'];
  if (!data || !data.isSync) {
    keys.forEach((key) => {
      chrome.storage.sync.get(key, (data) => {
        chrome.storage.local.set({ [key]: data[key] });
      });
    });
    chrome.storage.local.set({ isSync: true });
  }
});

/* stats 초기값이 없는 경우, 기본값을 생성하고 stats를 업데이트한다.
   만약 새로운 버전이 업데이트되었을 경우, 기존 submission은 업데이트를 위해 초기화 한다.
   (확인하기 어려운 다양한 케이스가 발생하는 것을 확인하여서 if 조건문을 복잡하게 하였다.)
*/
getStats().then((stats) => {
  if (isNull(stats)) stats = {};
  if (isNull(stats.version)) stats.version = '0.0.0';
  if (isNull(stats.branches) || stats.version !== getVersion()) stats.branches = {};
  if (isNull(stats.submission)) stats.submission = {};
  if (isNull(stats.problems) || stats.version !== getVersion()) stats.problems = {};
  saveStats(stats);
});

/**
 * @author https://gist.github.com/sumitpore/47439fcd86696a71bf083ede8bbd5466
 * Chrome의 Local StorageArea에서 개체 가져오기
 * @param {string} key
 */
export async function getObjectFromLocalStorage(key) {
  return new Promise((resolve, reject) => {
    try {
      chrome.storage.local.get(key, function(value) {
        resolve(value[key]);
      });
    } catch (ex) {
      reject(ex);
    }
  });
}

/**
 * @author https://gist.github.com/sumitpore/47439fcd86696a71bf083ede8bbd5466
 * Chrome의 Local StorageArea에 개체 저장
 * @param {*} obj
 */
export async function saveObjectInLocalStorage(obj) {
  return new Promise((resolve, reject) => {
    try {
      chrome.storage.local.set(obj, function() {
        resolve();
      });
    } catch (ex) {
      reject(ex);
    }
  });
}

export async function getToken() {
  return await getObjectFromLocalStorage('BaekjoonHub_token');
}

export async function getStats() {
  return await getObjectFromLocalStorage('stats');
}

export async function getHook() {
  return await getObjectFromLocalStorage('BaekjoonHub_hook');
}

/** 디렉토리 정리 방식(welcome.html 의 업로드 설정): 'language' 면 언어별, 그 밖에는 플랫폼별 */
export async function getOrgOption() {
  return getObjectFromLocalStorage('BaekjoonHub_OrgOption');
}

export async function getSaveExamplesOption() {
  return (await getObjectFromLocalStorage('bjhSaveExamples')) === true;
}

/** 같은 문제를 다시 풀었을 때 서로 다른 풀이를 번호 붙은 파일로 모두 남길지 (기본 꺼짐). 규칙은 utils/solutionVersions.js */
export async function getKeepSolutionVersionsOption() {
  return (await getObjectFromLocalStorage('bjhKeepSolutionVersions')) === true;
}

export async function saveStats(stats) {
  return await saveObjectInLocalStorage({ stats });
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
