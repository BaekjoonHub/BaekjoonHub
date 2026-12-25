import { log, getVersion, isNull, calculateBlobSHA } from './util.js';
import { getFile, GitHub } from './Github.js';
import { createSolutionItem, prepareSolutionItems } from './utils/solutionVersions.js';
import { getStats, getHook, getToken, getKeepSolutionVersionsOption, getSaveExamplesOption } from './storage.js';
import { updateLocalStorageStats, getStatsSHAfromPath, recordUploadInStats } from './stats.js';

/* 모든 플랫폼이 함께 쓰는 업로드 흐름.
   플랫폼 모듈을 import 하지 않고 플랫폼 함수를 인자로 받는다. 풀이 하나를 올리는 함수(uploadUnlessSame 의 uploadOne)는
   백준·프로그래머스·SWEA 는 자기 uploadfunctions.js 에 두고(실패했을 때 할 일이 플랫폼마다 다르다) 같은 부분을 uploadWithSavedAuth 에 맡긴다.
   정올·DOJ·LeetCode·Codeforces 는 uploadOrThrow 를 그대로 넘긴다. */

/* 버전은 재구축과 같은 저장에 기록한다(레포 파일 목록을 읽지 못했으면 기록하지 않아 다음에 다시 재구축한다).
   재구축 결과를 받아 버전을 붙여 다시 저장하면, 그 사이 다른 탭이 남긴 업로드 기록을 덮는다. */
export async function versionUpdate() {
  log('start versionUpdate');
  const stats = await updateLocalStorageStats({ version: getVersion() });
  log('stats updated.', stats);
}

/**
 * 파싱한 풀이를 올립니다. 같은 코드가 이미 올라가 있으면 커밋 없이 완료 표시만 합니다.
 * @param {{code: string, directory: string, fileName: string}} bojData - 플랫폼의 파싱 결과
 * @param {function(object, string): void} markUploaded - 완료 표시 (branches, directory)
 * @param {function(object, function): Promise} uploadOne - 풀이 하나를 올리는 함수 (bojData, markUploaded). 백준·프로그래머스·SWEA 의 uploadOneSolveProblemOnGit 이나 uploadOrThrow
 */
export async function uploadUnlessSame(bojData, markUploaded, uploadOne) {
  const stats = await getStats();
  const hook = await getHook();
  const token = await getToken();

  /* 버전이 바뀌었거나 이 hook 의 캐시가 없으면 레포 파일 목록으로 캐시를 다시 만든다 */
  if (isNull(stats.version) || stats.version !== getVersion() || isNull(await getStatsSHAfromPath(hook))) {
    await versionUpdate();
  }

  /* 캐시 키는 레벨·티어 폴더를 접으므로, 풀이별 파일 보관 옵션이 켜져 있어도 폴더가 바뀐 같은 코드를 다시 올리지 않는다(#409).
     옵션이 켜져 있으면 캐시에 없는 코드는 GitHub 의 파일 목록으로 정한다(utils/solutionVersions.js: 같은 코드면 upload 가 커밋 없이 끝난다). */
  const path = `${bojData.directory}/${bojData.fileName}`;
  const cachedSHA = await getStatsSHAfromPath(`${hook}/${path}`);
  const calcSHA = calculateBlobSHA(bojData.code);
  log('cachedSHA', cachedSHA, 'calcSHA', calcSHA);
  // 캐시에 없으면(레포에서 지운 파일일 수도 있다) 원격 파일과 비교한다
  const uploadedSHA = isNull(cachedSHA) && !(await getKeepSolutionVersionsOption()) ? (await getFile(hook, token, path))?.sha : cachedSHA;
  if (uploadedSHA === calcSHA) {
    // 위에서 읽은 stats 는 재구축 전의 값이라 브랜치가 비어 있을 수 있다. 브랜치를 끝내 모르면 HEAD(기본 브랜치)로 링크한다.
    const branch = (await getStats())?.branches?.[hook] ?? 'HEAD';
    markUploaded({ [hook]: branch }, bojData.directory);
    console.log('같은 코드가 이미 올라가 있어 업로드를 건너뜁니다.');
    return;
  }
  await uploadOne(bojData, markUploaded);
}

/** 토큰이나 저장소가 없을 때 사용자에게 보여 줄 문구 */
export const NOT_CONNECTED_MESSAGE = 'GitHub 저장소가 연결되어 있지 않습니다. BaekjoonHub 설정을 확인해 주세요.';

/** 저장된 토큰과 저장소. 하나라도 없으면 던진다. */
export async function requireConnection() {
  const token = await getToken();
  const hook = await getHook();
  if (isNull(token) || isNull(hook)) throw new Error(NOT_CONNECTED_MESSAGE);
  return { token, hook };
}

/**
 * 저장된 토큰과 저장소로 풀이 하나를 올립니다. 백준·프로그래머스·SWEA 의 uploadOneSolveProblemOnGit 이 함께 쓴다.
 * 연결이 없거나 토큰이 만료됐으면 콘솔에만 남기고 조용히 끝난다. 그 밖의 실패는 던진다.
 * @param {function(string, string, object, function): Promise} commit - 커밋하는 함수 (token, hook, bojData, cb). upload 나 SWEA 의 uploadSWEA
 * @param {object} bojData - 플랫폼의 파싱 결과
 * @param {function} cb - 업로드 뒤 완료 표시 콜백
 * @param {function(Error): void} [onTokenExpired] - 토큰이 만료됐을 때 플랫폼이 더 할 일 (토스트, 실패 아이콘)
 */
export async function uploadWithSavedAuth(commit, bojData, cb, onTokenExpired) {
  const token = await getToken();
  const hook = await getHook();
  if (isNull(token) || isNull(hook)) {
    // 토큰은 값이 아니라 있는지만 남긴다
    console.error('GitHub 저장소가 연결되어 있지 않아 올리지 않습니다.', { hasToken: !isNull(token), hasHook: !isNull(hook) });
    return;
  }
  try {
    return await commit(token, hook, bojData, cb);
  } catch (e) {
    if (e.name !== 'TokenExpiredError') throw e;
    console.error('GitHub 토큰이 만료되었거나 유효하지 않습니다.', e);
    if (onTokenExpired) onTokenExpired(e);
  }
}

/**
 * 저장된 토큰과 저장소로 풀이 하나를 올립니다(정올·DOJ·LeetCode·Codeforces). 연결이 없을 때를 포함해 실패는 던지고,
 * 부른 쪽이 채점 결과 대화상자나 토스트로 알린다.
 * @param {object} bojData - 플랫폼의 파싱 결과
 * @param {function} cb - 업로드 뒤 완료 표시 콜백 (branches, directory, committed)
 */
export async function uploadOrThrow(bojData, cb) {
  const { token, hook } = await requireConnection();
  return upload(token, hook, bojData, cb);
}

/** 백준의 예제 입출력(samples)을 올릴 파일 목록으로 바꿉니다. 예제가 하나면 파일 이름에 번호를 붙이지 않는다. */
export function samplesToFileEntries(samples) {
  if (samples.length === 0) return [];
  const entries = [];
  const useNumber = samples.length > 1;
  samples.forEach((sample, idx) => {
    const suffix = useNumber ? (idx + 1) : '';
    entries.push({ filename: `input${suffix}.txt`, content: sample.input });
    entries.push({ filename: `output${suffix}.txt`, content: sample.output });
  });
  return entries;
}

/**
 * 풀이 하나(소스·README·예제 입출력)를 한 커밋으로 올리고 캐시에 기록합니다.
 * (SWEA 는 캐시한 브랜치를 쓰는 자체 구현 uploadSWEA 를 쓴다)
 * @param {string} token - GitHub 토큰
 * @param {string} hook - 'owner/repo'
 * @param {{code: string, readme: string, directory: string, fileName: string, message: string, problemId?: string|number, samples?: Array<{input: string, output: string}>}} bojData - 플랫폼의 파싱 결과 (samples 는 백준의 예제 입출력)
 * @param {function(object, string, boolean): void} cb - 업로드 뒤 완료 표시 (branches, directory, 커밋했는가). 바뀐 파일이 없어 커밋하지 않았으면 false 다. 같은 코드라 건너뛸 때는 uploadUnlessSame 이 앞의 두 인자로만 부른다.
 */
export async function upload(token, hook, { code, readme, directory, fileName, message, samples, problemId }, cb) {
  const git = new GitHub(hook, token);
  const default_branch = await git.getDefaultBranchOnRepo();
  const tree_items = [
    await createSolutionItem(git, code, `${directory}/${fileName}`),
    await createSolutionItem(git, readme, `${directory}/README.md`),
  ];
  if (samples?.length > 0 && (await getSaveExamplesOption())) {
    for (const entry of samplesToFileEntries(samples)) {
      tree_items.push(await createSolutionItem(git, entry.content, `${directory}/${entry.filename}`));
    }
  }

  /* 풀이별 파일 보관 옵션이 켜져 있으면 풀이 파일의 경로(이름_002.py …)를 커밋의 부모에서 정한다(utils/solutionVersions.js) */
  const commit = await prepareSolutionItems(git, directory, fileName, code, tree_items, problemId);
  // 브랜치는 fast-forward 로만 옮긴다 — 다른 탭이 그 사이 커밋했으면 그 위에 다시 커밋한다 (commitTreeItems 참고)
  const { commitSHA } = await git.commitTreeItems(default_branch, commit.items, message);

  /* 올린 항목만 기록하고(createTree 응답의 tree 는 루트 목록이라 쓰면 캐시가 무너진다),
     저장 직전에 다시 읽어 다른 탭의 기록을 덮지 않는다. */
  const stats = await recordUploadInStats(hook, default_branch, commit.committed);
  if (typeof cb === 'function') cb(stats.branches, directory, commitSHA !== null);
}
