import { normalizeLanguageName } from './pathNormalize.js';
import { getOrgOption, getObjectFromLocalStorage } from '../storage.js';

/* 풀이를 올릴 폴더 경로. 플랫폼의 parsing.js 가 buildDirectory 로 만든다. */

/**
 * 해당 메서드는 프로그래밍 언어별 정리 옵션을 사용할 경우 언어별로 분류 하기 위함입니다.
 * 스토리지에 저장된 {@link getOrgOption}값에 따라 분기 처리됩니다.
 *
 * @param {string} dirName - 기존에 사용되던 분류 방식의 디렉토리 이름입니다.
 * @param {string} language - 'BaekjoonHub_disOption'이 True일 경우에 분리에 사용될 언어 입니다.
 * */
async function getDirNameByOrgOption(dirName, language) {
  if (await getOrgOption() === "language") dirName = `${language}/${dirName}`;
  return dirName;
}

// CSP-safe 템플릿 치환 (eval/new Function 미사용)
function applyDirectoryTemplate(template, variables) {
  return template.replace(/\$\{(\w+)\}/g, (match, key) => {
    return variables.hasOwnProperty(key) ? variables[key] : '';
  });
}

// 플랫폼별 템플릿 저장/조회
async function getDirectoryTemplate(platform) {
  const key = `BaekjoonHub_dirTemplate_${platform}`;
  return await getObjectFromLocalStorage(key);
}

export async function buildDirectory(platform, variables) {
  // 언어 폴더명 표준화(#346): 플랫폼별 원시 표기(Python3/PyPy3 등)를 'Python' 으로 통일.
  // 템플릿의 ${language} 와 언어별 정리(getDirNameByOrgOption) 두 분기 모두에 적용된다.
  if (typeof variables.language === 'string') {
    variables = { ...variables, language: normalizeLanguageName(variables.language) };
  }
  const template = await getDirectoryTemplate(platform);
  if (template) {
    return applyDirectoryTemplate(template, variables);
  }
  return getDirNameByOrgOption(variables._defaultDir, variables.language);
}
