import { isEmpty, isNull, solvedTierName } from '../util.js';
import { GitHub } from '../Github.js';
import { Toast } from '../toast.js';
import { getToken, getHook } from '../storage.js';
import { recordUploadInStats } from '../stats.js';
import { uploadWithSavedAuth, upload, samplesToFileEntries } from '../upload.js';
import { uploadAllSolved } from '../uploadAll.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { findUsername, findUniqueResultTableListByUsername, findDataOfSubmission, isContestProblem, parseProblemDescription, getSolvedACById, buildBojDirectory, pickProblemTitle } from './parsing.js';

/**
 * 맞은 풀이 하나를 GitHub 에 올립니다. (uploadWithSavedAuth · upload: scripts/upload.js)
 * 토큰 만료와 GitHub 요청 한도 초과는 토스트로 알린다.
 * @param {object} bojData - 파싱 결과 { code, readme, directory, fileName, message, samples }
 * @param {function} cb - 업로드 뒤 완료 표시 콜백 (branches, directory)
 */
export async function uploadOneSolveProblemOnGit(bojData, cb) {
  try {
    return await uploadWithSavedAuth(upload, bojData, cb, () => {
      Toast.raiseToast('GitHub 토큰이 만료되었습니다. BaekjoonHub 설정에서 토큰을 새로고침해주세요.');
    });
  } catch (e) {
    if (e.name === 'GitHubRateLimitError') Toast.raiseToast(e.message);
    throw e;
  }
}

/**
 * 프로필 페이지에서 맞은 문제 전체를 GitHub에 일괄 업로드합니다. (uploadAllSolved: scripts/uploadAll.js)
 * 받은 문제 설명·제출 코드는 캐시(scripts/baekjoon/storage.js)에 남아, 멈추거나 실패한 뒤 다시 해도 새로 요청하지 않는다.
 */
export function uploadAllSolvedProblem() {
  return uploadAllSolved({
    folder: PLATFORM_FOLDERS.baekjoon,
    zipName: 'baekjoon',
    poolLimit: 2,
    note: '받은 문제는 일주일 동안 저장되어, 멈추거나 이 탭을 닫아도 다시 요청하지 않습니다.',
    listSolved: async () => {
      const username = findUsername();
      if (isEmpty(username)) throw new Error('로그인 정보를 확인할 수 없습니다. 로그인 상태를 확인한 뒤 다시 시도해 주세요.');
      const list = await findUniqueResultTableListByUsername(username);
      if (list.length === 0) throw new Error('맞은 제출 내역을 찾지 못했습니다. 백준 페이지 상태를 확인해 주세요.');
      // 대회 문제를 남겨 두면 findDataOfSubmission 이 거절해, 실행할 때마다 가져오지 못한 문제로 나온다
      return list.filter((item) => !isContestProblem(item.problemId));
    },
    fetchOne: findDataOfSubmission,
  });
}

/** 문제 페이지의 예제 입출력만 올립니다. 연결이 없을 때를 포함해 실패는 던지고, 버튼(baekjoon.js)이 실패로 표시한다. */
export async function uploadExamplesFromProblemPage(samples) {
  const token = await getToken();
  const hook = await getHook();
  if (isNull(token) || isNull(hook)) throw new Error('GitHub 저장소가 연결되어 있지 않습니다. BaekjoonHub 설정을 확인해 주세요.');
  const { problemId, title: pageTitle } = parseProblemDescription();
  if (!problemId) throw new Error('문제 번호를 파싱할 수 없습니다.');
  const solvedJson = await getSolvedACById(problemId);
  const title = pickProblemTitle(problemId, solvedJson?.titleKo, pageTitle);
  const level = solvedTierName(solvedJson?.level);
  const directory = await buildBojDirectory(problemId, title, level, '');
  const commitMessage = `[${level}] Title: ${title} - 예제 입출력 -BaekjoonHub`;

  const git = new GitHub(hook, token);
  const default_branch = await git.getDefaultBranchOnRepo();

  const tree_items = [];
  for (const entry of samplesToFileEntries(samples)) tree_items.push(await git.createBlob(entry.content, `${directory}/${entry.filename}`));
  await git.commitTreeItems(default_branch, tree_items, commitMessage);
  await recordUploadInStats(hook, default_branch, tree_items);
}