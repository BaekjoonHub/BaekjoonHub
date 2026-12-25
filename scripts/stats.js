import { isNull, calculateBlobSHA, log } from './util.js';
import { GitHub, GitHubApiError, GitHubTimeoutError } from './Github.js';
import { normalizePath } from './utils/pathNormalize.js';
import { runLanguageFolderMigrationIfNeeded } from './utils/languageMigration.js';
import { getStats, getHook, getToken, updateStats } from './storage.js';

/* 업로드 기록 캐시(stats.submission): 레포에 올라간 파일의 경로별 blob sha.
   저장소 읽기·쓰기와 stats 를 고쳐 쓰는 줄 세우기(updateStats)는 storage.js 에 있다. */

/**
 * 캐시 키입니다. normalizePath 의 난이도·티어 필터는 경로의 어느 폴더든 지우므로, 저장소 이름이 난이도 폴더와 같으면(me/Easy, me/1)
 * 저장소 이름까지 지운다. 그때만 저장소 이름을 떼어 두고 나머지를 정규화한다. 다른 저장소의 키는 normalizePath 의 결과 그대로다.
 * @param {string} path - 'owner/repo' 또는 'owner/repo/파일 경로'
 * @returns {string}
 */
function cacheKey(path) {
  const key = normalizePath(path);
  const [, hook, rest] = /^([^/]+\/[^/]+)(\/[\s\S]*)$/.exec(path) || [];
  if (hook === undefined || key.startsWith(`${hook}/`)) return key;
  // normalizePath 의 언어 필터가 앞의 두 폴더를 owner/repo 로 보고 건너뛰므로, 필터에 걸리지 않는 이름을 대신 붙인다
  return hook + normalizePath(`owner/repo${rest}`).slice('owner/repo'.length);
}

/**
 * 경로를 따라 중첩 객체에 값을 넣습니다. (경로는 cacheKey 로 정규화한다)
 * ex) updateObjectDatafromPath(submission, '_owner/_repo/백준/1000.테스트/테스트.cpp', 'sha') -> {_owner: {_repo: {백준: {'1000.테스트': {'테스트.cpp': 'sha'}}}}}
 * @param {object} obj - stats.submission
 * @param {string} path - 'owner/repo/파일 경로'
 * @param {string} data - 파일의 blob sha
 */
function updateObjectDatafromPath(obj, path, data) {
  let current = obj;
  // split path into array and filter out empty strings
  const pathArray = cacheKey(path)
    .split('/')
    .filter((p) => p !== '');
  for (const path of pathArray.slice(0, -1)) {
    // 정규화 수렴으로 파일 sha(문자열)와 하위 경로가 같은 키를 공유할 수 있다
    // (예: 루트에 'Python' 이름의 파일 + Python3/ 폴더 키 수렴 — #346).
    // 비객체 중간 노드는 디렉토리로 대체해 재구축이 중단되지 않게 한다.
    if (isNull(current[path]) || typeof current[path] !== 'object') {
      current[path] = {};
    }
    current = current[path];
  }
  current[pathArray.pop()] = data;
}

/**
 * 문제 폴더의 캐시 키입니다. 파일 경로와 같은 정규화를 거치므로 레벨·티어·공백 표기가 달라도 같은 문제의 폴더는 같은 키가 된다.
 * @param {string} hook - 'owner/repo'
 * @param {string} directory - 레포 안의 폴더 경로
 * @returns {string}
 */
function folderKey(hook, directory) {
  return cacheKey(`${hook}/${directory}/_`).slice(0, -2);
}

/**
 * 파일이 있는 실제 폴더를 folders(정규화한 폴더 키 → 실제 폴더 경로, 여럿이면 배열)에 더한다. 다시 올릴 때 폴더가 바뀌었는지 알아내는 근거다(#415).
 * 같은 키의 폴더는 모두 적는다. 예전 버전이 같은 문제의 폴더를 둘로 만든 저장소에서 파일 목록의 뒤쪽 폴더만 적으면,
 * 그것이 지금 쓰는 폴더일 때 옛 폴더를 알 수 없어 다시 올려도 합쳐지지 않는다(#419).
 * @param {boolean} [remove] - 참이면 그 폴더를 뺀다 (옮기면서 지운 옛 폴더)
 */
function recordFolder(folders, hook, path, remove = false) {
  const slash = path.lastIndexOf('/');
  if (slash <= 0) return;
  const folder = path.slice(0, slash);
  const key = folderKey(hook, folder);
  const list = [].concat(folders[key] ?? []).filter((recorded) => recorded !== folder);
  if (!remove) list.push(folder);
  if (list.length === 0) delete folders[key];
  else folders[key] = list.length === 1 ? list[0] : list;
}

/**
 * 캐시에 기록된 이 문제의 실제 폴더 가운데 이번에 올릴 폴더가 아닌 것들입니다. 기록이 없으면(옛 캐시) [].
 * @param {string} hook - 'owner/repo'
 * @param {string} directory - 이번에 올릴 폴더
 * @returns {Promise<string[]>}
 */
export async function getMovedFromFolders(hook, directory) {
  const recorded = (await getStats())?.folders?.[folderKey(hook, directory)];
  return [].concat(recorded ?? []).filter((folder) => typeof folder === 'string' && folder !== directory);
}

/**
 * createTree 에 넘긴 tree 항목으로 submission 캐시를 갱신합니다.
 *
 * createTree 응답의 `tree` 는 base_tree 와 합쳐진 새 트리의 "루트 한 단계" 목록이다
 * (README.md, 백준, 프로그래머스 …). 그것으로 캐시를 갱신하면 최상위 폴더 노드가 tree SHA 문자열로
 * 덮여 해당 레포의 캐시가 통째로 무너진다(e686e20 회귀). 그래서 우리가 올린 항목만 기록한다.
 * - createBlob 으로 만든 항목은 GitHub 가 돌려준 sha 를 그대로 쓰고,
 * - content 를 직접 넣은 항목(전체 업로드)은 git blob SHA 를 로컬에서 계산한다(GitHub 의 blob SHA 와 같다).
 * - 파일(blob)이 아닌 항목(type 'tree' 등)은 캐시 대상이 아니므로 건너뛴다.
 * - 지우는 항목(sha: null, 옮기면서 지운 옛 폴더의 파일)은 folders 에서 그 폴더를 뺀다.
 * @param {object} submission - stats.submission
 * @param {string} hook - 'owner/repo'
 * @param {Array<{path: string, type?: string, sha?: string, content?: string}>} treeItems - createTree 에 넘긴 항목
 * @param {object} [folders] - stats.folders. 주면 올린 파일의 실제 폴더도 기록한다
 */
function recordTreeItemsInStats(submission, hook, treeItems, folders) {
  treeItems.forEach((item) => {
    if (!isNull(item.type) && item.type !== 'blob') return;
    if (item.sha === null && folders) recordFolder(folders, hook, item.path, true);
    let sha = item.sha;
    if (isNull(sha) && typeof item.content === 'string') sha = calculateBlobSHA(item.content);
    if (isNull(sha)) return;
    updateObjectDatafromPath(submission, `${hook}/${item.path}`, sha);
    if (folders) recordFolder(folders, hook, item.path);
  });
}

/**
 * 커밋이 끝난 뒤 이번 업로드 항목을 submission 캐시에 기록하고 저장합니다.
 * 업로드를 시작할 때 읽어 둔 stats 를 그대로 저장하면, 업로드가 진행되는 동안 다른 탭(다른 플랫폼 포함)이
 * 저장한 기록을 덮어쓴다(전체 업로드는 수 분이 걸린다). 그래서 저장 직전에 다시 읽고 그 위에 이번 항목만 더한다.
 * @param {string} hook - 'owner/repo'
 * @param {string} branch - 커밋한 브랜치 (stats.branches 갱신용, 없으면 그대로 둔다)
 * @param {Array<{path: string, type?: string, sha?: string, content?: string}>} treeItems - 커밋한 tree 항목
 * @returns {Promise<object>} 저장한 stats
 */
export async function recordUploadInStats(hook, branch, treeItems) {
  return updateStats((stats) => {
    if (isNull(stats.submission)) stats.submission = {};
    if (isNull(stats.branches)) stats.branches = {};
    if (!isNull(branch)) stats.branches[hook] = branch;
    if (isNull(stats.folders)) stats.folders = {};
    recordTreeItemsInStats(stats.submission, hook, treeItems, stats.folders);
  });
}

/**
 * get stats from path recursively
 * @param {string} path - path to file
 * @returns {Promise<string>} - sha of file
 */
export async function getStatsSHAfromPath(path) {
  const stats = await getStats();
  return getObjectDatafromPath(stats.submission, path);
}

function getObjectDatafromPath(obj, path) {
  // path/obj가 비어 있으면(예: hook 미설정) 경로 필터에서 예외가 발생하므로 안전하게 null 반환
  if (isNull(obj) || isNull(path)) return null;
  let current = obj;
  const pathArray = cacheKey(path)
    .split('/')
    .filter((p) => p !== '');
  for (const path of pathArray.slice(0, -1)) {
    // 폴더 자리에 문자열(sha)이 있으면 그 아래 경로는 캐시에 없는 것이다.
    // (e686e20 회귀로 무너진 캐시에서 '0' 같은 세그먼트가 sha 문자열의 글자를 집어오지 않게 한다)
    if (isNull(current[path]) || typeof current[path] !== 'object') {
      return null;
    }
    current = current[path];
  }
  return current[pathArray.pop()];
}

/**
 * github repo에 있는 모든 파일 목록을 가져와서 stats 갱신
 *
 * - 트리를 읽지 못하면(타임아웃·네트워크·5xx) 기존 submission 캐시를 그대로 둔다. 예전에는 모든 실패를 빈 레포로
 *   보고 캐시를 비워 저장해, 전체 업로드가 이미 올린 문제를 전부 다시 파싱·커밋했다. 빈 레포(409)와 레포 없음(404)만
 *   빈 트리로 본다.
 * - 네트워크 작업이 끝난 뒤 stats 를 다시 읽고, 그 사이 다른 탭이 기록한 항목(recordUploadInStats)은 살린다.
 *   트리는 조회 시점의 상태라, 조회 뒤에 다른 탭이 올린 파일의 SHA 를 옛 값으로 되돌리면 안 된다.
 * @param {{version?: string}} [options] - version: 재구축에 성공했을 때 같은 저장에 함께 기록할 버전
 *   (실패하면 기록하지 않아 다음 업로드에서 다시 재구축한다)
 * @returns {Promise<object>} 저장한 stats
 */
export async function updateLocalStorageStats({ version = null } = {}) {
  const hook = await getHook();
  const token = await getToken();
  // 연결된 레포나 토큰이 없으면 읽을 것이 없다. 요청을 보내지 않고, 버전도 기록하지 않아 연결한 뒤 재구축한다.
  if (isNull(hook) || isNull(token)) {
    const current = (await getStats()) || {};
    if (isNull(current.submission)) current.submission = {};
    if (isNull(current.branches)) current.branches = {};
    return current;
  }
  const git = new GitHub(hook, token);
  // 언어 폴더 마이그레이션(#346, #423): 언어별 정리 모드나 `${language}` 템플릿의 옛 언어 폴더(Python3/, C++17/ 등)를 표준 이름(Python/, C++/)으로 통합.
  // 재구축 전에 수행해 이후 트리 조회가 통합된 경로를 읽게 한다. 실패(보호 브랜치·경합 등)해도 재구축은
  // 계속하며, 완료 플래그는 표준 상태가 확인된 재구축에서만 기록되므로 그때까지 재구축마다 재검사한다.
  try {
    await runLanguageFolderMigrationIfNeeded(git, hook);
  } catch (e) {
    log('language folder migration failed (will retry on next stats rebuild)', e);
  }
  // 트리 조회 직전의 캐시. 조회 뒤 달라진 항목이 다른 탭의 기록이다.
  const beforeStats = await getStats();
  const before = flattenSubmission(beforeStats?.submission);
  const beforeFolders = beforeStats?.folders || {};
  let tree_items = null; // null: 트리를 읽지 못함
  try {
    const { tree } = await git.getTreeWithTruncation();
    tree_items = Array.isArray(tree) ? tree.filter((item) => item.type === 'blob') : [];
  } catch (e) {
    if (isEmptyRepoError(e)) {
      tree_items = [];
    } else {
      console.error('[BaekjoonHub] 레포 파일 목록을 가져오지 못해 업로드 기록 캐시를 그대로 둡니다. 다음 업로드에서 다시 시도합니다.', e);
    }
  }
  let default_branch = null;
  try {
    default_branch = await git.getDefaultBranchOnRepo();
  } catch (e) {
    log('getDefaultBranchOnRepo failed', e);
  }

  const stats = await updateStats((stats) => {
    if (isNull(stats.submission)) stats.submission = {};
    if (isNull(stats.branches)) stats.branches = {};
    if (!isNull(tree_items)) {
      // GitHub tree 기반으로 submission 캐시를 재구축 (삭제된 파일 정리)
      const rebuilt = {};
      const rebuiltFolders = {};
      tree_items.forEach((item) => {
        updateObjectDatafromPath(rebuilt, `${hook}/${item.path}`, item.sha);
        recordFolder(rebuiltFolders, hook, item.path);
      });
      flattenSubmission(stats.submission).forEach((sha, path) => {
        if (before.get(path) !== sha) updateObjectDatafromPath(rebuilt, path, sha);
      });
      Object.entries(stats.folders || {}).forEach(([key, folder]) => {
        if (JSON.stringify(beforeFolders[key]) !== JSON.stringify(folder)) rebuiltFolders[key] = folder;
      });
      stats.submission = rebuilt;
      stats.folders = rebuiltFolders;
      if (!isNull(version)) stats.version = version;
    }
    if (!isNull(default_branch)) stats.branches[hook] = default_branch;
  });
  log('update stats', stats);
  return stats;
}

/** 트리 조회 실패가 "레포에 커밋이 없음/레포 없음" 이라 빈 트리로 봐도 되는지 */
function isEmptyRepoError(error) {
  return error instanceof GitHubApiError && !(error instanceof GitHubTimeoutError) && (error.status === 409 || error.status === 404);
}

/**
 * 중첩된 submission 캐시를 '경로 → sha' 목록으로 폅니다.
 * @param {object} submission
 * @returns {Map<string, string>}
 */
function flattenSubmission(submission) {
  const out = new Map();
  const walk = (node, prefix) => {
    if (isNull(node) || typeof node !== 'object') return;
    Object.entries(node).forEach(([key, value]) => {
      const path = prefix === '' ? key : `${prefix}/${key}`;
      if (typeof value === 'string') out.set(path, value);
      else walk(value, path);
    });
  };
  walk(submission, '');
  return out;
}
