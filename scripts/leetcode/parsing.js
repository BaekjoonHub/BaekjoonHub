import { isNull, toPathSegment, getDateString } from '../util.js';
import { buildDirectory } from '../utils/directory.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { LEETCODE_ACCEPTED, LEETCODE_JUDGING, LEETCODE_FRESH_MS, leetcodeLanguage } from './variables.js';

/*
  LeetCode 의 제출 상세(GraphQL submissionDetails)를 읽어 업로드할 데이터로 만드는 함수의 모음입니다.
  채점 결과·코드·언어·실행 시간과 문제의 번호·제목·난이도를 그 응답 하나에서 읽습니다.
*/

/* 제출 상세 질의. LeetCode 의 GraphQL 이 이 필드들을 오류 없이 받는 것을 2026-12-01 에 확인했다. */
export const SUBMISSION_QUERY = 'query submissionDetails($submissionId: Int!) { submissionDetails(submissionId: $submissionId) { runtimeDisplay runtimePercentile memoryDisplay memoryPercentile code timestamp statusCode lang { name verboseName } question { questionFrontendId title titleSlug difficulty topicTags { name } } } }';

/** 채점이 끝난 제출인지 봅니다. 채점 중이거나(LEETCODE_JUDGING) 볼 수 없는 제출(null)이면 false 다. */
export function isJudged(details) {
  return details?.statusCode >= LEETCODE_ACCEPTED && details.statusCode !== LEETCODE_JUDGING;
}

/**
 * 올릴 제출인지 봅니다: 정답이고, 방금 낸 것이고, 코드와 문제 정보가 있다.
 * @param {object} details - submissionDetails
 * @param {number} now - 지금 시각 (ms)
 * @returns {boolean}
 */
export function isUploadable(details, now) {
  return details?.statusCode === LEETCODE_ACCEPTED && typeof details.code === 'string' && !isNull(details.question) && now - details.timestamp * 1000 < LEETCODE_FRESH_MS;
}

/**
 * 제출 상세를 업로드할 데이터로 만듭니다.
 * README 에 문제 본문은 싣지 않는다. 지문은 LeetCode 의 콘텐츠이고, 올리는 것은 회원이 낸 코드와 문제를 가리키는 정보(번호·제목·링크·난이도·분류)다.
 * @param {object} details - submissionDetails
 * @returns {Promise<{problemId, directory, message, fileName, readme, code}>}
 */
export async function makeData(details) {
  const { question } = details;
  const problemId = `${question.questionFrontendId}`;
  const { title, difficulty: level } = question;
  const safeTitle = toPathSegment(title);
  const [language, extension] = leetcodeLanguage(details.lang);
  const directory = await buildDirectory('leetcode', {
    platform: PLATFORM_FOLDERS.leetcode,
    level,
    id: problemId,
    title: safeTitle,
    language,
    _defaultDir: `${PLATFORM_FOLDERS.leetcode}/${level}/${problemId}. ${safeTitle}`,
  });
  /* 같은 언어의 다른 제출 가운데 몇 % 보다 나은가 (LeetCode 화면의 'Beats') */
  const beats = (percentile) => (typeof percentile === 'number' ? ` (Beats ${percentile.toFixed(2)}%)` : '');
  const tags = (question.topicTags || []).map((tag) => tag.name).join(', ');
  const message = `[${level}] Title: ${title}, Time: ${details.runtimeDisplay}, Memory: ${details.memoryDisplay} -BaekjoonHub`;
  const fileName = `${safeTitle}.${extension}`;
  // prettier-ignore
  const readme =
    `# [${level}] ${title} - ${problemId} \n\n`
    + `[문제 링크](https://leetcode.com/problems/${question.titleSlug}/) \n\n`
    + `### 성능 요약\n\n메모리: ${details.memoryDisplay}${beats(details.memoryPercentile)}, 시간: ${details.runtimeDisplay}${beats(details.runtimePercentile)}, 언어: ${language}\n\n`
    + (tags ? `### 분류\n\n${tags}\n\n` : '')
    + `### 제출 일자\n\n${getDateString(new Date(details.timestamp * 1000))}\n\n`
    + `> 출처: LeetCode, https://leetcode.com/`;
  return { problemId, directory, message, fileName, readme, code: details.code };
}
