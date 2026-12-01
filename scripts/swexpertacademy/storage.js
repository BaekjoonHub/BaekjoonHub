import { isNull, isEmpty } from '../util.js';
import { getObjectFromLocalStorage, saveObjectInLocalStorage } from '../storage.js';

/* 제출한 코드는 결과 페이지를 파싱할 때까지 chrome.storage 의 swea(문제 번호 → { code, contestProbId, save_date })에 둔다 */

/**
 * 문제의 데이터를 고쳐 저장하고, 저장한 지 일주일이 지난 문제와 저장일이 없는 항목을 지웁니다.
 * @param {string} problemId 문제 번호
 * @param {object} obj 저장할 추가 내용
 */
export async function updateProblemData(problemId, obj) {
  const data = (await getObjectFromLocalStorage('swea')) || {};
  data[problemId] = { ...data[problemId], ...obj, save_date: Date.now() };
  const weekAgo = Date.now() - 7 * 86400000;
  for (const [key, value] of Object.entries(data)) {
    if (isNull(value?.save_date) || weekAgo > value.save_date) delete data[key];
  }
  // parseCode() 직후 parseData()가 다시 읽으므로 저장 완료를 기다린다.
  await saveObjectInLocalStorage({ swea: data });
  return data;
}

export async function getProblemData(problemId) {
  return (await getObjectFromLocalStorage('swea'))?.[problemId];
}

/** contestProbId 로 저장된 문제 데이터를 찾습니다. 문제 번호 selector 가 바뀌어 번호로 찾지 못할 때 쓴다. */
export async function getProblemDataByContestProbId(contestProbId) {
  if (isEmpty(contestProbId)) return undefined;
  const data = (await getObjectFromLocalStorage('swea')) || {};
  return Object.values(data).find((value) => !isNull(value) && String(value.contestProbId) === String(contestProbId));
}
