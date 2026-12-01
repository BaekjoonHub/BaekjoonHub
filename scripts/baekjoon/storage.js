import { isNull } from '../util.js';
import { updateStats, getStats } from '../storage.js';

/* 받은 문제·제출 코드·solved.ac 응답은 stats 안의 캐시 셋에 일주일 동안 둔다. 전체 업로드가 오류나 탭 닫힘으로 멈춰도 받은 것을
   다시 요청하지 않도록, 항목이 계속 들어오는 중에도 3초마다 저장한다(예전에는 마지막 항목 뒤 1초가 지나야 저장해, 끝나기 전에
   멈추면 받은 것을 모두 잃었다). 캐시마다 stats 를 따로 읽고 쓰면 서로의 새 항목을 덮으므로 바뀐 캐시를 모아 한 번에 저장한다. */
const TTL_CACHE_SAVE_MS = 3000;
const DAY_MS = 86400000;
const ttlCachesUnsaved = new Set();
let ttlCacheSaveTimer = null;

function saveTTLCaches() {
  if (ttlCacheSaveTimer) return;
  ttlCacheSaveTimer = setTimeout(() => {
    ttlCacheSaveTimer = null;
    const caches = [...ttlCachesUnsaved];
    ttlCachesUnsaved.clear();
    updateStats((stats) => {
      for (const cache of caches) stats[cache.name] = cache.stats[cache.name];
    }).catch((error) => console.warn('[BaekjoonHub] 문제·코드 캐시를 저장하지 못했습니다.', error));
  }, TTL_CACHE_SAVE_MS);
}

class TTLCacheStats {
  constructor(name) {
    this.name = name;
    this.stats = null;
  }

  /** 이 캐시의 항목들(stats[name]: id → 항목, 그리고 last_check_date). stats 는 처음 쓸 때 한 번 읽는다 */
  async entries() {
    if (this.stats === null) this.stats = await getStats();
    if (isNull(this.stats[this.name])) this.stats[this.name] = {};
    return this.stats[this.name];
  }

  save() {
    ttlCachesUnsaved.add(this);
    saveTTLCaches();
  }

  /** 하루에 한 번, 저장한 지 일주일이 지난 항목과 저장일이 없는 항목을 지운다 */
  async expire() {
    const entries = await this.entries();
    const now = Date.now();
    if (entries.last_check_date) {
      if (now - DAY_MS < entries.last_check_date) return;
      for (const [key, value] of Object.entries(entries)) {
        if (!value || !value.save_date || now - 7 * DAY_MS > value.save_date) delete entries[key];
      }
    }
    entries.last_check_date = now;
    this.save();
  }

  async update(data) {
    await this.expire();
    (await this.entries())[data.id] = { ...data, save_date: Date.now() };
    this.save();
  }

  async get(id) {
    return (await this.entries())[id];
  }
}

/* 문제 캐시 항목의 형식. 바꾸면 이전 항목은 getProblemDescriptionById 가 한 번 다시 받는다(2: 원문 innerHTML, 그림·링크 절대 주소, 추가 영역, 제목). */
export const PROBLEM_CACHE_FORMAT = 2;

const problemCache = new TTLCacheStats('problem');
const submitCodeCache = new TTLCacheStats('scode');
const SolvedACCache = new TTLCacheStats('solvedac');

export function updateProblemsFromStats(problem) {
  return problemCache.update({
    id: problem.problemId,
    format: PROBLEM_CACHE_FORMAT,
    title: problem.title,
    problem_description: problem.problem_description,
    problem_input: problem.problem_input,
    problem_output: problem.problem_output,
    sections: problem.sections || [],
    samples: problem.samples || [],
  });
}

export function getProblemFromStats(problemId) {
  return problemCache.get(problemId);
}

export function updateSubmitCodeFromStats({ submissionId, code }) {
  return submitCodeCache.update({ id: submissionId, data: code });
}

export async function getSubmitCodeFromStats(submissionId) {
  return (await submitCodeCache.get(submissionId))?.data;
}

export function updateSolvedACFromStats({ problemId, jsonData }) {
  return SolvedACCache.update({ id: problemId, data: jsonData });
}

export async function getSolvedACFromStats(problemId) {
  return (await SolvedACCache.get(problemId))?.data;
}
