import { normalizeLanguageName } from './pathNormalize.js';
import { getOrgOption, getObjectFromLocalStorage } from '../storage.js';

/* 풀이를 올릴 폴더 경로. 플랫폼의 parsing.js 가 solutionDirectory(utils/solutionPath.js)를 거쳐 buildDirectory 로 만든다. */

// 경로 템플릿을 저장하는 플랫폼(welcome.js 의 TEMPLATE_PLATFORMS 와 같은 키)과, solutionDirectory 가 `${platform}` 으로 넘기는 폴더 이름
export const PLATFORM_FOLDERS = { baekjoon: '백준', programmers: '프로그래머스', swea: 'SWEA', jungol: '정올', doj: 'DOJ', leetcode: 'LeetCode', codeforces: 'Codeforces' };

/** 사용자가 정한 이 플랫폼의 경로 템플릿 (welcome.html 의 업로드 설정). 없으면 undefined */
export function getDirectoryTemplate(platform) {
  return getObjectFromLocalStorage(`BaekjoonHub_dirTemplate_${platform}`);
}

// 조각이 정확히 `${language}` 인 자리(0부터), 없으면 -1. `${language}-solutions` 같은 혼합 조각은 폴더 이름만 바꿔 옮길 수 없어 뺀다
export function languageSegmentIndex(template) {
  return typeof template === 'string' ? template.split('/').indexOf('${language}') : -1;
}

// `${language}` 앞 조각들이 저장소 경로에서 가질 값: 리터럴은 그대로, `${platform}` 은 플랫폼 폴더, 변수가 섞인 조각은 null(아무 값)
export function languagePrefix(template, platformFolder) {
  return template.split('/').slice(0, languageSegmentIndex(template)).map((segment) => {
    if (segment === '${platform}') return platformFolder;
    return segment.includes('${') ? null : segment;
  });
}

// `${language}` 바로 다음 조각이 저장소 경로에서 가질 수 있는 값: 리터럴은 그대로, `${platform}` 은 플랫폼 폴더. 변수가 섞였거나 마지막 조각이면 null(아무 값)
export function languageNext(template, platformFolder) {
  const segment = template.split('/')[languageSegmentIndex(template) + 1];
  if (segment === '${platform}') return [platformFolder];
  return segment === undefined || segment.includes('${') ? null : [segment];
}

/** 이 플랫폼의 풀이 경로에 언어가 들어가는가: 템플릿이 있으면 `${language}` 포함 여부, 없으면 언어별 정리 옵션 */
export async function isLanguageInPath(platform) {
  const template = await getDirectoryTemplate(platform);
  if (template) return template.includes('${language}');
  return (await getOrgOption()) === 'language';
}

/**
 * 풀이를 올릴 폴더 경로. 템플릿이 있으면 ${이름} 을 variables 의 값으로 바꾸고(없는 이름은 빈 문자열),
 * 없으면 variables._defaultDir 을 쓰되 언어별 정리 옵션이 켜져 있으면 앞에 언어 폴더를 둔다.
 */
export async function buildDirectory(platform, variables) {
  // 언어 폴더명 표준화(#346): 플랫폼별 원시 표기(Python3/PyPy3 등)를 'Python' 으로 통일. 템플릿과 언어별 정리 양쪽에 적용된다.
  if (typeof variables.language === 'string') variables = { ...variables, language: normalizeLanguageName(variables.language) };
  const template = await getDirectoryTemplate(platform);
  if (template) return template.replace(/\$\{(\w+)\}/g, (match, key) => (variables.hasOwnProperty(key) ? variables[key] : ''));
  return (await getOrgOption()) === 'language' ? `${variables.language}/${variables._defaultDir}` : variables._defaultDir;
}
