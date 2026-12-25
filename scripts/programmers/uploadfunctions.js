import { uploadWithSavedAuth, upload } from '../upload.js';
import { uploadAllSolved } from '../uploadAll.js';
import { PLATFORM_FOLDERS } from '../utils/pathTemplate.js';
import { findAllSolvedProblems, fetchProblemCodeAndData } from './parsing.js';

/**
 * 맞은 풀이 하나를 GitHub 에 올립니다. (uploadWithSavedAuth · upload: scripts/upload.js)
 * 토큰이 만료됐으면 콘솔에만 남긴다.
 * @param {object} bojData - 파싱 결과 { code, readme, directory, fileName, message }
 * @param {function} cb - 업로드 뒤 완료 표시 콜백 (branches, directory)
 */
export async function uploadOneSolveProblemOnGit(bojData, cb) {
  return uploadWithSavedAuth(upload, bojData, cb);
}

/**
 * 프로그래머스에서 맞은 문제 전체를 GitHub에 일괄 업로드합니다. (uploadAllSolved: scripts/uploadAll.js)
 */
export function uploadAllSolvedProblem() {
  return uploadAllSolved({
    folder: PLATFORM_FOLDERS.programmers,
    zipName: 'programmers',
    poolLimit: 2,
    listSolved: findAllSolvedProblems,
    fetchOne: fetchProblemCodeAndData,
  });
}
