import { log, isNull, b64EncodeUnicode, toWellFormedText, encodePath } from './util.js';

export class GitHubApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

class TokenExpiredError extends GitHubApiError {
  constructor(message, status) {
    super(message, status);
    this.name = 'TokenExpiredError';
  }
}

export class GitHubTimeoutError extends GitHubApiError {
  constructor(message) {
    super(message, 0);
    this.name = 'GitHubTimeoutError';
  }
}

class GitHubRateLimitError extends GitHubApiError {
  constructor(message, status) {
    super(message, status);
    this.name = 'GitHubRateLimitError';
  }
}

/* GitHub API 요청 하나에 허용하는 최대 시간(ms).
   응답 없이 멈춘 요청이 업로드를 영원히 붙잡지 않도록 끊는다. 프로그래머스는 업로드를 한 줄로 세우므로
   멈춘 요청 하나가 그 탭의 이후 업로드를 모두 막는다. 트리 생성(전체 업로드는 수 MB 본문을 싣는다)과
   재귀 트리 조회(응답이 레포 크기에 비례)는 길게 둔다. */
const GITHUB_FETCH_TIMEOUT_MS = 30000;
const GITHUB_TREE_TIMEOUT_MS = 120000;
/* 부모 커밋의 tree 를 읽는 요청(빈 커밋을 막는 비교용, #418)은 짧게 끊는다. 업로드에 꼭 필요한 요청이 아니라, 늦으면 비교 없이 커밋한다. */
const GITHUB_PARENT_TREE_TIMEOUT_MS = 5000;
/* 트리 생성 요청 하나에 싣는 항목 수. GitHub 는 요청 하나를 10초 넘게 처리하면 끊고 422 "Sorry, your request timed out" 을 준다(#388).
   content 를 직접 실은 항목은 하나에 3~4ms 가 걸린다(2026-11-27 TIL2 실측: 600개 3초, 1,800개 7초, 3,600개는 시간 초과).
   shortcut: 항목 수로만 나눈다, 본문이 큰 묶음에서 다시 시간 초과가 보고되면 바이트 기준도 더한다. */
const GITHUB_TREE_CHUNK_ITEMS = 300;
/* ref 갱신이 fast-forward 가 아니라서 거절될 때(그 사이 다른 탭·기기가 커밋함) 최신 ref 위에 다시 커밋하는
   최대 시도 횟수와, 시도 사이 대기(ms, 시도 번호만큼 늘린다) */
const GITHUB_COMMIT_MAX_ATTEMPTS = 4;
const GITHUB_COMMIT_RETRY_DELAY_MS = 500;

/**
 * GitHub API 를 호출하고 응답 본문(JSON)을 반환합니다.
 * - timeoutMs 를 넘기면 요청을 끊고 GitHubTimeoutError 를 던진다. 본문을 읽는 시간까지 포함한다.
 * - GET 은 브라우저 HTTP 캐시를 쓰지 않고 서버에 재검증한다(cache: 'no-cache').
 *   GitHub API 응답은 `Cache-Control: private, max-age=60` 이고 브라우저 캐시는 최상위 사이트별로 나뉘어 있어,
 *   다른 사이트의 탭이 ref 를 옮겨도 이 탭은 최대 60초 동안 옛 ref 를 본다. 재검증은 ETag 로 304 를 받으므로
 *   rate limit 을 쓰지 않는다.
 * @param {string} url
 * @param {RequestInit} init
 * @param {{timeoutMs?: number, notFoundAsNull?: boolean}} options - notFoundAsNull: 404 면 null 을 반환
 * @returns {Promise<any>}
 */
async function githubRequest(url, init = {}, { timeoutMs = GITHUB_FETCH_TIMEOUT_MS, notFoundAsNull = false } = {}) {
  const method = (init.method || 'GET').toUpperCase();
  const { signal, clear } = createTimeoutSignal(timeoutMs);
  const options = { ...init, signal };
  if (method === 'GET' && init.cache === undefined) options.cache = 'no-cache';
  try {
    const res = await fetch(url, options);
    if (notFoundAsNull && res.status === 404) return null;
    return await handleGitHubResponse(res);
  } catch (error) {
    if (signal.aborted && (error?.name === 'TimeoutError' || error?.name === 'AbortError')) {
      throw new GitHubTimeoutError(`GitHub API 응답이 ${Math.round(timeoutMs / 1000)}초 안에 오지 않아 요청을 중단했습니다: ${method} ${url}`);
    }
    throw error;
  } finally {
    clear();
  }
}

/**
 * timeoutMs 뒤에 abort 되는 signal 을 만듭니다.
 * AbortSignal.timeout 은 Chrome 103 부터라, 그보다 오래된 브라우저(manifest 에 최소 버전이 없다)에서는
 * AbortController 와 타이머로 대신한다. 이때는 AbortError 로 끊기며 githubRequest 가 같은 타임아웃으로 처리한다.
 * @param {number} timeoutMs
 * @returns {{signal: AbortSignal, clear: function(): void}} clear: 응답을 다 읽은 뒤 타이머를 정리한다
 */
function createTimeoutSignal(timeoutMs) {
  if (typeof AbortSignal.timeout === 'function') return { signal: AbortSignal.timeout(timeoutMs), clear: () => {} };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * 요청 한도 초과 응답인가. GitHub 는 403 이나 429 로 답한다. 403 은 1차 한도면 x-ratelimit-remaining 이 0 이고, 2차 한도면
 * retry-after 가 있거나 헤더 없이 메시지로만 알린다 (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).
 * 재인증으로 풀리지 않으므로 토큰·권한 문제와 가른다.
 * @param {Response} res
 * @param {string} [message] - 응답 본문의 message
 * @returns {boolean}
 */
export function isRateLimited(res, message) {
  if (res.status === 429) return true;
  return res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after') !== null || /rate limit/i.test(message));
}

async function handleGitHubResponse(res) {
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    const message = errorBody.message || `GitHub API error: ${res.status}`;
    if (isRateLimited(res, message)) {
      throw new GitHubRateLimitError(`GitHub 요청 한도를 넘었습니다. 잠시 뒤 다시 시도해 주세요. (${message})`, res.status);
    }
    if (res.status === 401 || res.status === 403) {
      throw new TokenExpiredError(message, res.status);
    }
    throw new GitHubApiError(message, res.status);
  }
  return res.json();
}

export class GitHub {
  constructor(hook, token) {
    this.hook = hook;
    this.token = token;
  }

  /**
   * 이 저장소의 API(`/repos/<hook>` 아래의 path)를 부릅니다. body 는 JSON 으로 싣는다.
   * @param {string} path - '' 또는 '/git/…' 꼴
   * @param {{method?: string, body?: object, timeoutMs?: number, notFoundAsNull?: boolean}} [options] - timeoutMs·notFoundAsNull 은 githubRequest 의 것
   */
  request(path, { method = 'GET', body, ...options } = {}) {
    const init = { method, headers: { Authorization: `token ${this.token}`, Accept: 'application/vnd.github.v3+json' } };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return githubRequest(`https://api.github.com/repos/${this.hook}${path}`, init, options);
  }

  async getDefaultBranchOnRepo() {
    return (await this.request('')).default_branch;
  }

  /** @returns {Promise<{refSHA: string, ref: string}>} 브랜치 끝 커밋의 SHA 와 ref 이름('refs/heads/main') */
  async getReference(branch = 'main') {
    /* 단수 엔드포인트(git/ref)를 쓴다. 복수(git/refs/heads/<이름>)는 정확히 일치하는 브랜치가 없으면 404 가 아니라
       이름이 그것으로 시작하는 ref 들의 배열을 200 으로 돌려줘(예: main 삭제 후 main-v2 만 남음), 없는 브랜치가
       TypeError 로 끝나 "브랜치 없음(404)" 대응을 건너뛰었다. */
    const data = await this.request(`/git/ref/heads/${branch}`);
    if (Array.isArray(data) || isNull(data?.object?.sha)) throw new GitHubApiError(`브랜치를 찾을 수 없습니다: ${branch}`, 404);
    return { refSHA: data.object.sha, ref: data.ref };
  }

  /** 커밋이 가리키는 tree 의 SHA. commitSHA 는 전체 SHA 여야 한다(줄인 SHA 는 404 다) */
  async getCommitTreeSHA(commitSHA) {
    return (await this.request(`/git/commits/${commitSHA}`, { timeoutMs: GITHUB_PARENT_TREE_TIMEOUT_MS })).tree.sha;
  }

  /** blob 을 만들고 그것을 path 에 두는 tree 항목을 돌려준다 */
  async createBlob(content, path) {
    // b64EncodeUnicode 는 UTF-8 바이트(외톨이 서러게이트는 U+FFFD)를 싣는다 — calculateBlobSHA 가 해시하는 바이트와 같다.
    const data = await this.request('/git/blobs', { method: 'POST', body: { content: b64EncodeUnicode(content), encoding: 'base64' } });
    return { path, sha: data.sha, mode: '100644', type: 'blob' };
  }

  /** refSHA 의 tree 위에 항목을 얹은 새 tree 를 만든다 */
  createTree(refSHA, tree_items) {
    /* content 를 직접 싣는 항목은 외톨이 서러게이트를 U+FFFD 로 바꿔 보낸다. 그대로 보내면 GitHub 가 '?' 로 저장해
       로컬에서 계산한 blob SHA(calculateBlobSHA, U+FFFD 기준)와 달라지고, 같은 코드도 캐시 비교에서 매번 새 코드로 보인다. */
    const tree = tree_items.map((item) => (typeof item.content === 'string' ? { ...item, content: toWellFormedText(item.content) } : item));
    return this.request('/git/trees', { method: 'POST', body: { tree, base_tree: refSHA }, timeoutMs: GITHUB_TREE_TIMEOUT_MS });
  }

  async createCommit(message, treeSHA, refSHA) {
    return (await this.request('/git/commits', { method: 'POST', body: { message, tree: treeSHA, parents: [refSHA] } })).sha;
  }

  /** ref 를 fast-forward 로만 옮긴다. force 로 옮기면 그 사이 다른 탭·기기가 올린 커밋이 브랜치 이력에서 사라지므로, force 는 인자로도 받지 않는다. */
  async updateHead(ref, commitSHA) {
    return (await this.request(`/git/${ref}`, { method: 'PATCH', body: { sha: commitSHA, force: false } })).sha;
  }

  /**
   * 커밋 또는 ref 시점의 재귀 트리.
   * recursive 응답은 10만 항목/7MB 초과 시 truncated:true 와 함께 불완전한 배열이 오므로,
   * 트리 내용을 근거로 레포에 쓰는 쪽(마이그레이션)은 truncated 를 확인해야 한다.
   * @return {Promise<{tree: Array, truncated: boolean}>}
   */
  async getTreeWithTruncation(ref = 'HEAD') {
    // 재귀 트리 응답은 레포 크기에 비례해 수 MB 가 될 수 있어 트리 생성과 같은 제한 시간을 준다
    const data = await this.request(`/git/trees/${ref}?recursive=1`, { timeoutMs: GITHUB_TREE_TIMEOUT_MS });
    return { tree: data.tree, truncated: data.truncated === true };
  }

  /**
   * 커밋 또는 브랜치 시점의 디렉토리 안 파일 목록.
   * contents API 는 디렉토리당 1,000개까지만 돌려주므로 그 이상이면 목록이 잘렸을 수 있어 오류로 멈춘다
   * (번호를 잘못 매기느니 업로드하지 않는다).
   * @param {string} path - 디렉토리 경로
   * @param {string} ref - 커밋 SHA 또는 브랜치 이름
   * @param {boolean} [deep] - true 면 하위 폴더의 파일까지 읽는다. name 은 path 기준 상대 경로('sub/a.txt')이고, 하위 폴더마다 요청이 하나 더 든다
   * @return {Promise<Array<{name: string, sha: string}>>} sha 는 blob SHA. 디렉토리가 없으면 []
   */
  async listDirectory(path, ref, deep = false) {
    const data = await this.request(`/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, { notFoundAsNull: true });
    if (!Array.isArray(data)) return []; // 없는 경로(404) 이거나 디렉토리가 아닌 경로
    if (data.length >= 1000) throw new GitHubApiError(`디렉토리 ${path} 의 파일이 1,000개 이상이라 목록을 끝까지 읽을 수 없습니다.`, 0);
    const files = data.filter((item) => item.type === 'file').map(({ name, sha }) => ({ name, sha }));
    if (!deep) return files;
    for (const { name: dir } of data.filter((item) => item.type === 'dir')) {
      const nested = await this.listDirectory(`${path}/${dir}`, ref, true);
      files.push(...nested.map(({ name, sha }) => ({ name: `${dir}/${name}`, sha })));
    }
    return files;
  }

  /**
   * tree 항목을 브랜치 끝에 커밋합니다. ref 는 fast-forward 로만 옮긴다(force 금지).
   *
   * 업로드는 "ref 조회 → tree → commit → ref 갱신" 순서라, 그 사이 같은 브랜치에 다른 커밋이 올라가면
   * (다른 탭·다른 플랫폼·다른 기기의 업로드, 전체 업로드처럼 오래 걸리는 작업) 우리 커밋의 부모가 옛 커밋이 된다.
   * 예전처럼 force 로 옮기면 그 사이의 커밋이 브랜치 이력에서 사라졌다. 이제는 GitHub 가 갱신을 거절하므로
   * (422 Update is not a fast forward) 최신 ref 를 다시 읽어 그 위에 tree·commit 을 새로 만들고 다시 시도한다.
   * blob 은 ref 와 무관하므로 호출하는 쪽에서 한 번만 만든다.
   *
   * treeItems 에 함수를 넘기면 시도마다 "이번 커밋의 부모" 로 호출해 그 위에 올릴 항목을 받는다. 항목이 그 시점의 브랜치
   * 내용에 달려 있을 때 쓴다(풀이 번호는 부모에 있는 파일로 정한다). null 을 돌려주면 커밋하지 않고 {commitSHA: null} 을 반환한다.
   *
   * 새 tree 가 부모 커밋의 tree 와 같으면(바뀐 파일이 없다) 역시 커밋하지 않고 {commitSHA: null} 을 반환한다(#418).
   * 이미 올라간 제출을 다시 올리거나 두 탭이 같은 제출을 함께 올릴 때 빈 커밋이 생기지 않게 한다.
   * @param {string} branch - 브랜치 이름 (예: 'main')
   * @param {Array<{path: string, mode: string, type: string, sha?: string, content?: string}>|function(string): Promise<Array|null>} treeItems
   * @param {string} message - 커밋 메시지
   * @returns {Promise<{commitSHA: string|null, parentSHA: string}>}
   */
  async commitTreeItems(branch, treeItems, message) {
    for (let attempt = 1; ; attempt += 1) {
      const { refSHA, ref } = await this.getReference(branch);
      const items = typeof treeItems === 'function' ? await treeItems(refSHA) : treeItems;
      if (items === null) return { commitSHA: null, parentSHA: refSHA };
      // 부모의 tree 는 새 tree 를 만드는 동안 함께 읽는다(요청이 하나 는다). 읽지 못하거나 늦으면 비교 없이 커밋한다.
      const parentTreeSHA = this.getCommitTreeSHA(refSHA).catch(() => null);
      // 전체 업로드처럼 항목이 많으면 앞 묶음의 tree 를 base 로 삼아 나눠 쌓는다. 커밋은 마지막 tree 로 하나만 만든다.
      let treeSHA = refSHA;
      let sent = 0;
      do {
        treeSHA = (await this.createTree(treeSHA, items.slice(sent, sent + GITHUB_TREE_CHUNK_ITEMS))).sha;
        sent += GITHUB_TREE_CHUNK_ITEMS;
      } while (sent < items.length);
      if (treeSHA === (await parentTreeSHA)) return { commitSHA: null, parentSHA: refSHA };
      const commitSHA = await this.createCommit(message, treeSHA, refSHA);
      try {
        await this.updateHead(ref, commitSHA);
        return { commitSHA, parentSHA: refSHA };
      } catch (error) {
        // fast-forward 가 아니라서 거절된 것(그 사이 브랜치가 움직였다)만 최신 ref 위에 다시 커밋한다
        const moved = error instanceof GitHubApiError && error.status === 422 && /fast[\s-]?forward/i.test(error.message || '');
        if (!moved || attempt >= GITHUB_COMMIT_MAX_ATTEMPTS) throw error;
        log('GitHub commitTreeItems: 그 사이 브랜치가 움직여 최신 ref 위에 다시 커밋합니다.', { attempt, parent: refSHA });
        await new Promise((resolve) => setTimeout(resolve, GITHUB_COMMIT_RETRY_DELAY_MS * attempt));
      }
    }
  }
}

/** 저장소의 파일 하나(contents API 응답, sha 는 blob SHA). 없으면 null */
export async function getFile(hook, token, path) {
  return new GitHub(hook, token).request(`/contents/${encodePath(path)}`, { notFoundAsNull: true });
}
