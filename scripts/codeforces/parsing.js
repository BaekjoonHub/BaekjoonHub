import { isNull, toPathSegment, getDateString } from '../util.js';
import { buildDirectory } from '../utils/directory.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { CODEFORCES_FRESH_MS, codeforcesLanguage } from './variables.js';

/*
  Codeforces 의 제출을 읽어 업로드할 데이터로 만드는 함수의 모음입니다.
  채점 결과·언어·시간·메모리와 문제의 제목·난이도·분류는 공개 API(user.status)에서 받습니다.
  코드는 API 가 주지 않아 제출 페이지에서 읽습니다 (codeforces.js uploadSubmission).
*/

/**
 * 올릴 수 있는 종류의 제출인지 봅니다: 대회가 끝난 뒤에 낸 것(연습·가상 참가)이다.
 * 대회 중에 낸 제출(CONTESTANT, OUT_OF_COMPETITION)은 올리지 않는다. 대회 규칙이 대회 중에 문제에 관한 것을 남과 나누지 못하게 하고
 * (https://codeforces.com/blog/entry/4088), 그때의 OK 는 프리테스트만 통과한 것일 수 있다.
 * shortcut: Gym(대회 번호 100000 이상)과 대회 번호가 없는 문제는 올리지 않는다. 제출 페이지의 주소가 달라서다(/gym/…). 올리려면 주소를 나눈다.
 * @param {object} submission - user.status 의 result 항목
 * @returns {boolean}
 */
export function isPractice(submission) {
  const contestId = submission.problem?.contestId;
  return ['PRACTICE', 'VIRTUAL'].includes(submission.author?.participantType) && Number.isInteger(contestId) && contestId < 100000;
}

/** 올릴 풀이인지 봅니다: 연습·가상 참가에서 최근에 낸 정답. */
function isUploadable(submission, now) {
  return submission.verdict === 'OK' && isPractice(submission) && isFresh(submission, now);
}

/** 최근(CODEFORCES_FRESH_MS 안)에 낸 제출인지 봅니다. */
export function isFresh(submission, now) {
  return now - submission.creationTimeSeconds * 1000 < CODEFORCES_FRESH_MS;
}

/** 아직 채점 중인 제출인지 봅니다. 대기 중이면 verdict 가 없고, 채점 중이면 'TESTING' 이다. */
export function isJudging(submission) {
  return isNull(submission.verdict) || submission.verdict === 'TESTING';
}

/**
 * 내 제출 목록에서 올릴 제출을 고릅니다.
 * 같은 문제를 같은 확장자의 언어로 맞은 제출이 여럿이면 가장 최근 것만 고른다. 차례로 다 올리면 예전 풀이가 최근 풀이를 덮을 수 있다.
 * @param {Array<object>} submissions - user.status 의 result
 * @param {number} now - 지금 시각 (ms)
 * @returns {Array<object>}
 */
export function pickUploads(submissions, now) {
  const newest = new Map(); // 문제 번호와 확장자 → 제출
  for (const submission of submissions) {
    if (!isUploadable(submission, now)) continue;
    /* 확장자가 다르면 다른 파일이 되므로 따로 고른다. 같은 언어의 다른 컴파일러(C++17, C++20)와 표에 없는 언어(.txt)끼리는 같은 파일이다 */
    const key = `${submission.problem.contestId}${submission.problem.index}/${codeforcesLanguage(submission.programmingLanguage)[1]}`;
    const picked = newest.get(key);
    if (isNull(picked) || submission.creationTimeSeconds > picked.creationTimeSeconds) newest.set(key, submission);
  }
  return [...newest.values()];
}

/**
 * 제출 하나를 업로드할 데이터로 만듭니다.
 * README 에 문제 본문은 싣지 않는다. 올리는 것은 회원이 낸 코드와 문제를 가리키는 정보(번호·제목·링크·난이도·분류)다.
 * @param {object} submission - user.status 의 result 항목
 * @param {string} code - 제출한 코드
 * @returns {Promise<{problemId, directory, message, fileName, readme, code}>}
 */
export async function makeData(submission, code) {
  const { contestId, index, name: title, rating, tags } = submission.problem;
  const problemId = `${contestId}${index}`;
  const safeTitle = toPathSegment(title);
  const [language, extension] = codeforcesLanguage(submission.programmingLanguage);
  /* 대회 직후의 문제는 난이도가 없다가 며칠 뒤에 붙는다. 그때 다시 올리면 폴더를 옮긴다 (pathNormalize.js removeCodeforcesRank) */
  const level = Number.isInteger(rating) ? `${rating}` : 'Unrated';
  const time = submission.timeConsumedMillis ?? 0;
  const memory = Math.round((submission.memoryConsumedBytes ?? 0) / 1024);
  const directory = await buildDirectory('codeforces', {
    platform: PLATFORM_FOLDERS.codeforces,
    level,
    id: problemId,
    title: safeTitle,
    language,
    _defaultDir: `${PLATFORM_FOLDERS.codeforces}/${level}/${problemId}. ${safeTitle}`,
  });
  const message = `[${level}] Title: ${title}, Time: ${time} ms, Memory: ${memory} KB -BaekjoonHub`;
  const fileName = `${safeTitle}.${extension}`;
  // prettier-ignore
  const readme =
    `# [${level}] ${title} - ${problemId} \n\n`
    + `[문제 링크](https://codeforces.com/contest/${contestId}/problem/${index}) \n\n`
    + `### 성능 요약\n\n메모리: ${memory} KB, 시간: ${time} ms, 언어: ${language}\n\n`
    + (tags?.length > 0 ? `### 분류\n\n${tags.join(', ')}\n\n` : '')
    + `### 제출 일자\n\n${getDateString(new Date(submission.creationTimeSeconds * 1000))}\n\n`
    + `> 출처: Codeforces, https://codeforces.com/`;
  return { problemId, directory, message, fileName, readme, code };
}
