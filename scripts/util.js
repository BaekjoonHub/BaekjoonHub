import { sha1 } from 'js-sha1';

/**
 *현재 익스텐션의 버전정보를 반환합니다.
 * @returns {string} - 현재 익스텐션의 버전정보
 */
export function getVersion() {
  return chrome.runtime.getManifest().version;
}

/**
 * 해당 값이 null 또는 undefined인지 체크합니다.
 * @param {any} value - 체크할 값
 * @returns {boolean} - null이면 true, null이 아니면 false
 */
export function isNull(value) {
  return value === null || value === undefined;
}

/**
 * 해당 값이 비어있거나 빈 문자열인지 체크합니다.
 * @param {any} value - 체크할 값
 * @returns {boolean} - 비어있으면 true, 비어있지 않으면 false
 */
export function isEmpty(value) {
  return isNull(value) || (value.hasOwnProperty('length') && value.length === 0);
}

/**
 * UTF-8문자열의 길이를 한글을 3byte로 계산하며 반환합니다.
 * \r\n escape문자는 \n으로 변환됩니다.
 * @param {string} str - 계산할 문자열
 * @returns {number} - 계산된 길이
 */
function utf8Length(str) {
  const normalizedStr = str.replace(/\r\n/g, '\n');
  return (new TextEncoder().encode(normalizedStr)).length;
}

/**
 * 'codeLength' 값이 비어있다면 'code'의 길이로 계산해서 채웁니다.
 * 'problem_tags' 값이 비어있다면 '분류 없음'으로 채웁니다.
 * @param {Object} obj - 체크하여 길이를 계산할 객체
 * @returns {Object} - 반환할 객체
 */
export function preProcessEmptyObj(obj) {
  if (isEmpty(obj['codeLength']) && !isEmpty(obj['code'])) {
    const code = obj['code'];
    obj['codeLength'] = utf8Length(code);
  }
  if (isEmpty(obj['problem_tags']) && !isEmpty(obj['code'])) {
    obj['problem_tags'] = ['분류 없음'];
  }
  return obj;
}
/** 객체 또는 배열의 모든 요소를 재귀적으로 순회하여 값이 비어있지 않은지 체크합니다.
 * 자기 자신의 null값이거나 빈 문자열, 빈 배열, 빈 객체인 경우이거나, 요소 중 하나라도 값이 비어있으면 false를 반환합니다.
 * @param {any} obj - 체크할 객체 또는 배열
 * @returns {boolean} - 비어있지 않으면 true, 비어있으면 false
 */
export function isNotEmpty(obj) {
  if (isEmpty(obj)) return false;
  if (typeof obj !== 'object') return true;
  if (obj.length === 0) return false;
  for (const key in obj) {
    if (obj.hasOwnProperty(key)) {
      if (!isNotEmpty(obj[key])) return false;
    }
  }
  return true;
}
/**
 * escape된 문자열을 unescape하여 반환합니다.
 * @param {string} text - unescape할 문자열
 * @returns {string} - unescape된 문자열
 */
export function unescapeHtml(text) {
  const unescaped = {
    '&amp;': '&',
    '&#38;': '&',
    '&lt;': '<',
    '&#60;': '<',
    '&gt;': '>',
    '&#62;': '>',
    '&apos;': "'",
    '&#39;': "'",
    '&quot;': '"',
    '&#34;': '"',
    '&nbsp;': ' ',
    '&#160;': ' ',
  };
  return text.replace(/&(?:amp|#38|lt|#60|gt|#62|apos|#39|quot|#34|nbsp|#160);/g, function (m) {
    return unescaped[m];
  });
}

/** 일반 특수문자를 전각문자로 변환하는 함수
 * @param {string} text - 변환할 문자열
 * @returns {string} - 전각문자로 변환된 문자열
 */
export function convertSingleCharToDoubleChar(text) {
  // singleChar to doubleChar mapping
  const map = {
    '!': '！',
    '%': '％',
    '&': '＆',
    '(': '（',
    ')': '）',
    '*': '＊',
    '+': '＋',
    ',': '，',
    '-': '－',
    '.': '．',
    '/': '／',
    ':': '：',
    ';': '；',
    '<': '＜',
    '=': '＝',
    '>': '＞',
    '?': '？',
    '@': '＠',
    '[': '［',
    '\\': '＼',
    ']': '］',
    '^': '＾',
    _: '＿',
    '`': '｀',
    '{': '｛',
    '|': '｜',
    '}': '｝',
    '~': '～',
    ' ': ' ', // 공백만 전각문자가 아닌 FOUR-PER-EM SPACE로 변환
  };
  return text.replace(/[!%&()*+,\-./:;<=>?@\[\\\]^_`{|}~ ]/g, function (m) {
    return map[m];
  });
}

/**
 * 제목을 폴더·파일 이름 조각으로 바꿉니다. 전각 변환 뒤 UTF-8 200바이트를 넘으면 코드 포인트 경계에서 자른다.
 * 번호 접두·확장자·풀이별 접미를 더해도 파일 시스템의 255바이트 제한 아래이고, 200바이트 이하는 변환 결과 그대로다.
 * @param {string} title
 * @returns {string}
 */
export function toPathSegment(title) {
  let bytes = 0;
  let result = '';
  for (const char of convertSingleCharToDoubleChar(title)) {
    const code = char.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (bytes > 200) break;
    result += char;
  }
  return result;
}

/**
 * 경로를 URL 에 넣을 수 있게 조각마다 encodeURIComponent 합니다(`#`·`?`·`+`·공백이 든 이름이 URL 을 자르지 않도록).
 * @param {string} path - 'a/b/c' 꼴 경로. 빈 조각은 버린다
 * @returns {string}
 */
export function encodePath(path) {
  return path.split('/').filter((part) => part !== '').map(encodeURIComponent).join('/');
}

/**
 * 문자열의 UTF-8 바이트를 base64로 인코딩하여 반환합니다.
 * TextEncoder 는 외톨이 서러게이트를 U+FFFD 로 인코딩한다(calculateBlobSHA 와 같은 바이트).
 * 예전 구현(encodeURIComponent)은 외톨이 서러게이트에서 URIError 를 던져 업로드 전체가 실패했다.
 * @param {string} str - base64로 인코딩할 문자열
 * @returns {string} - base64로 인코딩된 문자열
 */
export function b64EncodeUnicode(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  // String.fromCharCode 인자 개수 제한을 넘지 않도록 나눠서 변환한다
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * 짝이 맞지 않는 UTF-16 서러게이트(외톨이 서러게이트)를 U+FFFD 로 바꾼 문자열을 반환합니다.
 * (String.prototype.toWellFormed 와 같다.) GitHub 는 JSON 문자열 속 외톨이 서러게이트를 '?' 로 저장하므로,
 * 업로드하는 문자열과 calculateBlobSHA 가 해시하는 바이트(TextEncoder, U+FFFD)를 맞추려면 먼저 정규화해야 한다.
 * @param {string} str
 * @returns {string}
 */
export function toWellFormedText(str) {
  if (typeof str.toWellFormed === 'function') return str.toWellFormed();
  return str.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}

export function parseNumberFromString(str) {
  const numbers = str.match(/\d+/g);
  if (isNotEmpty(numbers) && numbers.length > 0) {
    return Number(numbers[0]);
  }
  return NaN;
}

/** key 값을 기준으로 array를 그룹핑하여 map으로 반환합니다.
 * @param {object} array - array to be sorted
 * @param {string} key - key to sort
 * @returns {object} - key 기준으로 그룹핑된 객체들 배열을 value로 갖는 map
 */
function groupBy(array, key) {
  return array.reduce(function (rv, x) {
    (rv[x[key]] = rv[x[key]] || []).push(x);
    return rv;
  }, {});
}

/**
 * arr에서 같은 key 그룹 내의 요소 중 최고의 값을 리스트화하여 반환합니다.
 * @param arr: 비교할 요소가 있는 배열
 * @param key: 같은 그룹으로 묶을 키 값
 * @param compare: 비교할 함수
 * @returns {array<object>} : 같은 key 그룹 내의 요소 중 최고의 값을 반환합니다.
 * */
export function maxValuesGroupBykey(arr, key, compare) {
  const map = groupBy(arr, key);
  const result = [];
  for (const [key, value] of Object.entries(map)) {
    const maxValue = value.reduce((max, current) => {
      return compare(max, current) > 0 ? max : current;
    });
    result.push(maxValue);
  }
  return result;
}

/** 배열 내의 key에 val 값을 포함하고 있는 요소만을 반환합니다.
 * @param {array} arr - array to be filtered
 * @param {object} conditions - object of key, values to be used in filter
 * @returns {array} - filtered array
 */
export function filter(arr, conditions) {
  return arr.filter((item) => {
    for (const [key, value] of Object.entries(conditions)) if (!item[key].includes(value)) return false;
    return true;
  });
}

/** calculate github blob file SHA
 * git 은 `blob <바이트 수>\0<바이트>` 의 SHA-1 을 쓴다. 헤더의 크기와 해시하는 바이트가 모두 UTF-8(TextEncoder)
 * 기준이어야 한다. 예전에는 크기(Blob)와 해시(js-sha1 의 문자열 인코딩)가 서로 다른 방식으로 인코딩해,
 * 외톨이 서러게이트가 섞이면 크기와 본문이 어긋난 SHA 가 나왔다.
 * @param {string} content - file content
 * @returns {string} - SHA hash
 */
export function calculateBlobSHA(content) {
  const encoder = new TextEncoder();
  const body = encoder.encode(content);
  const header = encoder.encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header, 0);
  bytes.set(body, header.length);
  return sha1(bytes);
}

/**
 * asyncPool https://github.com/rxaviers/async-pool/blob/master/lib/es7.js
 * @param {number} poolLimit - pool limit
 * @param {array} array - array to be processed
 * @param {function} iteratorFn - iterator function
 * @returns {array} - processed array
 */
export async function asyncPool(poolLimit, array, iteratorFn) {
  const ret = [];
  const executing = [];
  for (const item of array) {
    const p = Promise.resolve().then(() => iteratorFn(item, array));
    ret.push(p);

    if (poolLimit <= array.length) {
      const e = p.then(() => executing.splice(executing.indexOf(e), 1));
      executing.push(e);
      if (executing.length >= poolLimit) {
        await Promise.race(executing);
      }
    }
  }
  return Promise.all(ret);
}

/**
 * 백준의 날짜 형식과 같게 포맷된 스트링을 반환하는 함수
 * @example 2023년 09월 23일 16:26:26
 * @param {Date} date
 * @return {string} 포맷된 스트링
 */
export function getDateString(date) {
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');

  return `${year}년 ${month}월 ${day}일 ${hours}:${minutes}:${seconds}`;
}

/**
 * solved.ac 와 같은 번호를 쓰는 티어의 이름입니다 (1 = Bronze V … 30 = Ruby I). 정올과 DOJ 가 이 번호를 쓴다.
 * @param {number} tier
 * @returns {string} 'Gold V' 같은 이름. 1~30 이 아니면 'Unrated'
 */
export function tierName(tier) {
  if (!(tier >= 1 && tier <= 30)) return 'Unrated';
  return `${['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby'][Math.floor((tier - 1) / 5)]} ${['V', 'IV', 'III', 'II', 'I'][(tier - 1) % 5]}`;
}

/** tierName 에 31 = Master 를 더한 이름. solved.ac(백준)와 정올이 31 을 Master 로 쓴다. */
export function solvedTierName(tier) {
  return tier === 31 ? 'Master' : tierName(tier);
}

/**
 * 올린 풀이 폴더의 GitHub 주소입니다. 완료 아이콘을 누르면 여기로 간다.
 * @param {object} branches - 브랜치 정보 ('userName/repositoryName': 'branchName')
 * @param {string} directory - 디렉토리 정보 ('백준/Gold/1. 문제이름')
 */
export function uploadedTreeUrl(branches, directory) {
  const [hook, branch] = Object.entries(branches)[0];
  return `https://github.com/${hook}/tree/${branch}/${encodePath(directory)}`;
}

/**
 * 업로드 실패를 알릴 때 보여 줄 이유입니다(정올·DOJ). 토큰 만료는 고치는 방법으로 알린다.
 * @param {any} error
 * @returns {string}
 */
export function uploadFailureReason(error) {
  return error?.name === 'TokenExpiredError' ? 'GitHub 토큰이 만료되었습니다. BaekjoonHub 설정에서 다시 로그인해 주세요.' : error?.message || `${error}`;
}

// true 로 바꾸면 log() 가 콘솔에 남긴다
const debug = false;

export function log(...args) {
  if (debug) console.log(...args)
}
