import { isNull, log, isEmpty } from '../util.js';
import { getObjectFromLocalStorage, saveObjectInLocalStorage } from '../storage.js';

/*
    로컬스토리지에 swea 객체가 없는 경우 생성
*/
getObjectFromLocalStorage('swea').then((data) => {
  if (!chrome.runtime?.id) return;
  if (isNull(data)) {
    saveObjectInLocalStorage({ swea: {} });
  }
});

/**
 * 문제 내 데이터를 갱신하며, 오래된 문제가 있는 경우 이를 삭제합니다.
 * @param {string} problemId 문제 번호
 * @param {object} obj 저장할 추가 내용
 */
export async function updateProblemData(problemId, obj) {
  return getObjectFromLocalStorage('swea').then(async (data) => {
    if (isNull(data)) data = {};
    log('updateProblemData', data);
    log('obj', obj);
    if (isNull(data[problemId])) data[problemId] = {};
    data[problemId] = { ...data[problemId], ...obj, save_date: Date.now() };

    // 기존에 저장한 문제 중 일주일이 경과한 문제 내용들은 모두 삭제합니다.
    const date_week_ago = Date.now() - 7 * 86400000;
    log('data before deletion', data);
    log('date a week ago', date_week_ago);
    for (const [key, value] of Object.entries(data)) {
      // 무한 방치를 막기 위해 저장일자가 null이면 삭제
      if (isNull(value) || isNull(value.save_date)) {
        delete data[key];
      }
      const save_date = new Date(value.save_date);
      // 1주가 지난 문제는 삭제
      if (date_week_ago > save_date) {
        delete data[key];
      }
    }
    // parseCode() 직후 parseData()가 다시 읽으므로 저장 완료를 기다린다.
    await saveObjectInLocalStorage({ swea: data });
    return data;
  });
}

/**
 * 문제 내 데이터를 가져옵니다.
 * @param {string} problemId 문제 번호
 * @returns {object} 문제 내 데이터
 */
export async function getProblemData(problemId) {
  return getObjectFromLocalStorage('swea').then((data) => data?.[problemId]);
}

/**
 * contestProbId로 저장된 문제 데이터를 조회합니다.
 * problemId selector가 변동되어 키 조회에 실패하는 경우의 fallback으로 사용합니다.
 * @param {string} contestProbId 문제 콘테스트 인덱스
 * @returns {object|undefined} 문제 내 데이터
 */
export async function getProblemDataByContestProbId(contestProbId) {
  if (isEmpty(contestProbId)) return undefined;
  return getObjectFromLocalStorage('swea').then((data) => {
    if (isNull(data)) return undefined;
    for (const key of Object.keys(data)) {
      const value = data[key];
      if (!isNull(value) && String(value.contestProbId) === String(contestProbId)) return value;
    }
    return undefined;
  });
}
