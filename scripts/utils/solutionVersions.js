import { calculateBlobSHA } from '../util.js';
import { getKeepSolutionVersionsOption } from '../storage.js';
import { getMovedFromFolders } from '../stats.js';

/**
 * 같은 문제를 다시 풀었을 때 서로 다른 풀이를 번호 붙은 파일로 모두 남기는 옵션(bjhKeepSolutionVersions, 기본 꺼짐)의 규칙.
 * 단일 업로드(scripts/upload.js 의 upload 와 SWEA 의 uploadSWEA)가 함께 쓴다.
 *
 * 풀이 파일 이름이 `이름.확장자` 일 때 "버전" 은 같은 디렉토리의 `이름.확장자` 와 `이름_숫자.확장자` 다.
 * - 버전이 없으면 `이름.확장자` (지금과 같다)
 * - 코드가 어느 버전과 같으면(git blob SHA 비교, 지금의 스킵과 같다) 커밋하지 않는다
 * - 아니면 `이름_NNN.확장자`. NNN 은 가장 큰 번호 + 1 (번호 없는 파일은 1), 3자리 이상으로 0 을 채운다
 * 버전 목록은 로컬 캐시가 아니라 이번 커밋의 부모 커밋에 있는 파일에서 읽는다 — 다른 탭·기기가 그 사이 올린 파일과 번호가
 * 겹치지 않게 하려는 것이다. 커밋이 fast-forward 로 밀려 다시 시도되면(GitHub.commitTreeItems) 새 부모로 다시 정한다.
 */

/**
 * 파일 목록과 올릴 코드로 풀이를 어느 이름으로 저장할지 정합니다.
 * @param {Array<{name: string, sha: string}>} files - 풀이 디렉토리의 파일 (listDirectory)
 * @param {string} fileName - 이번 풀이 파일 이름 (예: '문제.py')
 * @param {string} code - 올릴 코드
 * @returns {{skip: true}|{fileName: string}} skip: 같은 코드가 이미 있다
 */
function planSolutionVersion(files, fileName, code) {
  const dot = fileName.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, ''];
  const codeSHA = calculateBlobSHA(code);
  let highest = -1n; // -1: 버전 없음
  for (const { name, sha } of files) {
    if (name.length < stem.length + ext.length || !name.startsWith(stem) || !name.endsWith(ext)) continue;
    const middle = name.slice(stem.length, name.length - ext.length);
    if (middle !== '' && !/^_\d+$/.test(middle)) continue;
    if (sha === codeSHA) return { skip: true };
    const number = middle === '' ? 1n : BigInt(middle.slice(1));
    if (number > highest) highest = number;
  }
  if (highest < 0n) return { fileName };
  return { fileName: `${stem}_${(highest + 1n).toString().padStart(3, '0')}${ext}` };
}

/**
 * 같은 문제의 옛 폴더 파일을 새 폴더로 옮기는 tree 항목을 만듭니다(#415). languageMigration 처럼 새 경로에 같은 blob 을 더하고
 * 옛 경로는 sha null 로 지운다. 새 폴더에 같은 이름의 파일이 있거나 이번에 올리면 그 파일이 남고 옛 파일은 지우기만 한다.
 * @param {Array<{name: string, sha: string}>} oldFiles - 옛 폴더의 파일, 하위 폴더 포함 (listDirectory deep)
 * @param {Array<{name: string, sha: string}>} newFiles - 새 폴더의 파일, 하위 폴더 포함
 * @param {string} oldDir
 * @param {string} newDir
 * @param {Set<string>} uploadPaths - 이번 커밋이 새 폴더에 쓰는 파일 경로
 * @returns {{items: Array<object>, moved: Array<{name: string, sha: string}>, kept: Array<object>}}
 *   moved: 새 폴더로 옮겨 오는 파일. kept: 이름이 겹쳐 새 폴더에 그대로 남는 파일의 항목(커밋하지 않고 캐시에만 기록한다)
 */
export function planFolderMove(oldFiles, newFiles, oldDir, newDir, uploadPaths) {
  const taken = new Map(newFiles.map(({ name, sha }) => [name, sha]));
  const items = [];
  const moved = [];
  const kept = [];
  for (const { name, sha } of oldFiles) {
    const path = `${newDir}/${name}`;
    if (taken.has(name) && !uploadPaths.has(path)) {
      kept.push({ path, mode: '100644', type: 'blob', sha: taken.get(name) });
    } else if (!taken.has(name) && !uploadPaths.has(path)) {
      items.push({ path, mode: '100644', type: 'blob', sha });
      moved.push({ name, sha });
    }
    items.push({ path: `${oldDir}/${name}`, mode: '100644', type: 'blob', sha: null });
  }
  return { items, moved, kept };
}

/**
 * 경로의 어느 조각에 이 문제의 번호가 낱말로 들어 있는가(앞뒤가 영문자·숫자가 아니다). 기본 경로의 문제 폴더는 `번호. 제목` 이다.
 * 옛 폴더를 옮기는 것은 새 폴더와 옛 폴더가 둘 다 그럴 때뿐이다. 캐시 키만 보고 옮기면 다른 문제의 파일을 옮길 수 있다:
 * `${platform}/${level}/${language}` 처럼 번호가 없는 템플릿은 여러 문제가 한 폴더를 쓰고(백준/Silver/Python 과 백준/Gold/Python 은 같은 키),
 * 번호가 한 자리인 문제의 폴더(DOJ/1, DOJ/2)는 레벨 폴더처럼 접혀 같은 키가 되며, 제목만 쓰는 템플릿은 제목이 같은 다른 문제와 겹친다.
 * @param {string} path - 폴더 경로
 * @param {string|number} [problemId]
 * @returns {boolean}
 */
function hasProblemNumber(path, problemId) {
  return Boolean(problemId) && path.split(/[^0-9A-Za-z]+/).includes(`${problemId}`);
}

/**
 * 업로드할 tree 항목을 옵션에 맞게 준비합니다. git.commitTreeItems 의 두 번째 인자로 `.items` 를 넘기고,
 * 커밋한 뒤 `.committed` 를 recordUploadInStats 에 넘기면 된다.
 * - 옵션이 꺼져 있고 옮길 폴더도 없으면 items 도 committed 도 넘긴 treeItems 그대로다(예전 동작).
 * - 켜져 있으면 items 는 함수다: 커밋의 부모에서 디렉토리를 읽어 풀이 파일의 경로를 바꾸거나(null 이면 커밋하지 않는다),
 *   committed 에는 마지막으로 정한 항목이 담긴다(커밋하지 않았으면 []).
 *   같은 코드가 이미 있으면 README·예제 파일도 올리지 않는다.
 * - 캐시에 기록된 이 문제의 폴더가 directory 와 다르면(레벨·티어 폴더가 바뀜) items 는 함수이고, 옛 폴더의 파일을 새 폴더로
 *   옮기는 항목을 같은 커밋에 더한다(planFolderMove). 옛 폴더를 읽는 API 호출이 이때만 더 든다. 기록이 없으면 옮기지 않는다.
 *   기록된 폴더가 여럿이면(예전 버전이 둘로 만든 폴더, #419) 모두 옮긴다. 경로에 이 문제의 번호가 없는 폴더는 옮기지 않는다(hasProblemNumber).
 *   옮길 때는 두 폴더를 하위 폴더까지 읽고(하위 폴더마다 호출 하나), committed 에 옮긴 파일과 새 폴더에 남은 파일도 담는다.
 *   두 폴더는 캐시에서 같은 키라, 지운 옛 파일의 sha 가 캐시에 남으면 다음 업로드가 다른 코드를 같은 코드로 보고 건너뛴다.
 * @param {GitHub} git
 * @param {string} directory - 풀이 디렉토리
 * @param {string} fileName - 풀이 파일 이름
 * @param {string} code - 올릴 코드
 * @param {Array<{path: string}>} treeItems - 풀이 파일(`${directory}/${fileName}`)을 포함한 올릴 항목
 * @param {string|number} [problemId] - 문제 번호. 없으면 옛 폴더를 옮기지 않는다
 * @returns {Promise<{items: Array|function, committed: Array}>}
 */
export async function prepareSolutionItems(git, directory, fileName, code, treeItems, problemId) {
  const keep = await getKeepSolutionVersionsOption();
  const oldDirs = hasProblemNumber(directory, problemId)
    ? (await getMovedFromFolders(git.hook, directory)).filter((oldDir) => hasProblemNumber(oldDir, problemId))
    : [];
  const prepared = { items: treeItems, committed: treeItems };
  if (!keep && oldDirs.length === 0) return prepared;
  if (keep) prepared.committed = [];
  const solutionPath = `${directory}/${fileName}`;
  // 풀이 파일 이름은 옮겨 온 파일까지 본 뒤에 정하므로, 켜져 있으면 풀이 경로는 옮길 파일을 막지 않는다
  const uploadPaths = new Set(treeItems.map((item) => item.path).filter((path) => !keep || path !== solutionPath));
  prepared.items = async (headSHA) => {
    const newFiles = await git.listDirectory(directory, headSHA, oldDirs.length > 0);
    const move = { items: [], moved: [], kept: [] };
    for (const oldDir of oldDirs) {
      // 앞의 옛 폴더에서 옮겨 온 파일도 새 폴더에 있는 것으로 본다(이름이 겹치면 먼저 옮긴 파일이 남는다)
      const part = planFolderMove(await git.listDirectory(oldDir, headSHA, true), [...newFiles, ...move.moved], oldDir, directory, uploadPaths);
      for (const list of ['items', 'moved', 'kept']) move[list].push(...part[list]);
    }
    const plan = keep ? planSolutionVersion([...newFiles, ...move.moved], fileName, code) : { fileName };
    if (plan.skip) {
      prepared.committed = [];
      return null;
    }
    const items = treeItems.map((item) => (item.path === solutionPath ? { ...item, path: `${directory}/${plan.fileName}` } : item));
    prepared.committed = [...items, ...move.items, ...move.kept];
    return [...items, ...move.items];
  };
  return prepared;
}

/**
 * 파일 하나의 tree 항목을 만듭니다. 옵션이 꺼져 있으면 예전처럼 blob 을 먼저 만들고, 켜져 있으면 같은 코드라서 커밋하지
 * 않을 수도 있으므로 blob 을 미리 만들지 않고 content 를 tree 에 직접 싣는다(전체 업로드와 같은 방식).
 * @param {GitHub} git
 * @param {string} content
 * @param {string} path
 * @returns {Promise<{path: string, mode: string, type: string, sha?: string, content?: string}>}
 */
export async function createSolutionItem(git, content, path) {
  if (await getKeepSolutionVersionsOption()) return { path, mode: '100644', type: 'blob', content };
  return git.createBlob(content, path);
}
