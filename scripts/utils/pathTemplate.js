/* 업로드 경로를 만드는 쪽(directory.js)과 설정 화면(welcome.js)이 함께 쓰는 경로 템플릿 규칙.
   설정 화면이 import 하므로 storage.js 를 import 하지 않는다 (import 하면 stats 를 저장한다). */

// 경로 템플릿을 저장하는 플랫폼과 레포의 플랫폼 폴더 이름. 이미 올린 풀이의 폴더 이름이므로 값을 바꾸지 않는다.
// 플랫폼을 더할 때는 welcome.html 의 입력 칸, welcome.js 의 TEMPLATE_PREVIEW_VARS, i18n.js 의 SITES 와 'welcome.platform.*' 도 더한다. pathNormalize.js 의 removeCodeforcesRank 는 'Codeforces' 를 정규식에 따로 적는다
export const PLATFORM_FOLDERS = { baekjoon: '백준', programmers: '프로그래머스', swea: 'SWEA', jungol: '정올', doj: 'DOJ', leetcode: 'LeetCode', codeforces: 'Codeforces' };

/** 사용자가 템플릿을 정하지 않은 플랫폼의 경로. 번호 뒤의 공백은 U+2005 다(toPathSegment 가 제목의 공백을 바꾸는 문자와 같다). 이미 올린 풀이의 폴더 이름이므로 바꾸지 않는다. */
export const DEFAULT_DIR_TEMPLATE = '${platform}/${level}/${id}.\u2005${title}';

/** 이 플랫폼의 경로 템플릿을 담는 chrome.storage 키 */
export function dirTemplateKey(platform) {
  return `BaekjoonHub_dirTemplate_${platform}`;
}

/** 템플릿의 ${이름} 을 variables 의 값으로 바꿉니다. 없는 이름은 빈 문자열이 된다. */
export function expandTemplate(template, variables) {
  return template.replace(/\$\{(\w+)\}/g, (match, key) => (variables.hasOwnProperty(key) ? variables[key] : ''));
}
