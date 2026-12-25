import { normalizeLanguageName } from './pathNormalize.js';
import { PLATFORM_FOLDERS, DEFAULT_DIR_TEMPLATE, dirTemplateKey, expandTemplate } from './pathTemplate.js';
import { getOrgOption, getObjectFromLocalStorage } from '../storage.js';

/* 풀이를 올릴 폴더 경로. 플랫폼의 parsing.js 가 buildDirectory 로 만든다. */

/** 사용자가 정한 이 플랫폼의 경로 템플릿 (welcome.html 의 업로드 설정). 없으면 undefined */
export function getDirectoryTemplate(platform) {
  return getObjectFromLocalStorage(dirTemplateKey(platform));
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
 * 풀이를 올릴 폴더 경로. 사용자가 정한 템플릿이 있으면 그것을, 없으면 DEFAULT_DIR_TEMPLATE 을 값으로 채운다.
 * 언어별 정리 옵션은 템플릿이 없을 때만 앞에 언어 폴더를 둔다.
 * @param {string} platform - PLATFORM_FOLDERS 의 키
 * @param {{level: string, levelFull?: string, id: string, title: string, language: string}} variables - 템플릿 변수의 값. title 은 toPathSegment 를 거친 것이고, ${platform} 은 여기서 채운다
 * @returns {Promise<string>}
 */
export async function buildDirectory(platform, variables) {
  // 언어 폴더명 표준화(#346): 플랫폼별 원시 표기(Python3/PyPy3 등)를 'Python' 으로 통일. 템플릿과 언어별 정리 양쪽에 적용된다.
  const values = { ...variables, platform: PLATFORM_FOLDERS[platform], language: normalizeLanguageName(variables.language) };
  const template = await getDirectoryTemplate(platform);
  if (template) return expandTemplate(template, values);
  const directory = expandTemplate(DEFAULT_DIR_TEMPLATE, values);
  return (await getOrgOption()) === 'language' ? `${values.language}/${directory}` : directory;
}
