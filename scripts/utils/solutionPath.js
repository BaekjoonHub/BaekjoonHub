import { toPathSegment } from '../util.js';
import { buildDirectory, PLATFORM_FOLDERS } from './directory.js';

/* 풀이 하나의 업로드 데이터에서 일곱 플랫폼이 같은 부분: 폴더·파일 이름과, 커밋 메시지·README 의 틀.
   일곱 플랫폼의 parsing.js 는 buildSolution 으로, 백준의 예제 업로드는 solutionDirectory 로 만든다.
   기본 폴더의 모양(플랫폼 폴더/레벨/번호. 제목)과 플랫폼 폴더 이름(PLATFORM_FOLDERS)을 플랫폼마다 다시 적지 않는다. */

/**
 * 풀이 폴더 경로 (buildDirectory: 사용자 템플릿이 있으면 그 템플릿, 없으면 기본 폴더).
 * @param {string} key - 플랫폼 키 (PLATFORM_FOLDERS 의 키)
 * @param {object} solution
 * @param {string|number} solution.id - 문제 번호
 * @param {string} solution.title - 문제 제목. 폴더 이름에 쓸 수 있는 글자로는 여기에서 바꾼다
 * @param {string} [solution.levelFull] - 'Gold V' 같은 등급 이름. 등급 이름이 있는 플랫폼(백준·정올·DOJ)만 준다
 * @param {string|number} [solution.level] - 레벨 폴더 이름. 주지 않으면 levelFull 의 첫 단어(티어)다
 * @param {string} solution.language - 언어별 정리와 템플릿의 language 에 쓴다. 백준의 예제 업로드는 언어를 몰라 ''
 * @returns {Promise<string>}
 */
export function solutionDirectory(key, { id, title, levelFull, level = levelFull.split(' ')[0], language }) {
  const platform = PLATFORM_FOLDERS[key];
  const safeTitle = toPathSegment(title);
  // 번호 뒤는 U+2005 다 (toPathSegment 가 제목의 공백을 바꾸는 문자와 같다)
  const variables = { platform, level, id, title: safeTitle, language, _defaultDir: `${platform}/${level}/${id}.\u2005${safeTitle}` };
  // 템플릿은 변수에 있는 이름만 바꾼다: 등급 이름이 없는 플랫폼에 levelFull 을 넣으면 그 자리에 'undefined' 가 올라간다
  if (levelFull !== undefined) variables.levelFull = levelFull;
  return buildDirectory(key, variables);
}

/**
 * 풀이 하나의 업로드 데이터. 커밋 메시지와 README 는 틀만 여기에 있다:
 * README 의 절(성능 요약·분류·제출 일자 …)은 플랫폼마다 있는 것과 차례가 달라 각 parsing.js 가 body 로 적는다.
 * @param {string} key - 플랫폼 키 (PLATFORM_FOLDERS 의 키)
 * @param {object} solution - id · title · levelFull · level · language 는 solutionDirectory 와 같다
 * @param {string} solution.code - 제출한 코드
 * @param {string} solution.extension - 풀이 파일의 확장자. 파일 이름은 폴더 이름과 같은 방법으로 바꾼 제목에 이것을 붙인다
 * @param {string} [solution.label] - 커밋 메시지와 README 제목의 대괄호 안에 쓸 글자. 주지 않으면 등급 이름, 그것도 없으면 레벨이다
 * @param {string} solution.link - 문제 주소
 * @param {string} [solution.performance] - 커밋 메시지에서 제목 뒤에 올 글자 ('Time: 4 ms, Memory: 4344 KB'). 측정값이 없으면 주지 않는다
 * @param {string} solution.body - README 에서 문제 링크 아래에 올 절들
 * @param {string} [solution.source] - README 맨 끝 출처 줄의 글자. 백준은 출처 줄이 없다
 * @returns {Promise<{problemId, directory, message, fileName, readme, code}>}
 */
export async function buildSolution(key, { id, title, code, extension, levelFull, level, label = levelFull ?? level, language, link, performance, body, source }) {
  return {
    problemId: id,
    directory: await solutionDirectory(key, { id, title, levelFull, level, language }),
    message: `[${label}] Title: ${title}${performance ? `, ${performance}` : ''} -BaekjoonHub`,
    fileName: `${toPathSegment(title)}.${extension}`,
    readme: `# [${label}] ${title} - ${id} \n\n[문제 링크](${link}) \n\n${body}${source ? `> 출처: ${source}` : ''}`,
    code,
  };
}
