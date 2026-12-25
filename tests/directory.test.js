'use strict';

// #408 #410 경로가 언어에 달려 있는지 판정하는 함수와 템플릿의 ${language} 조각 위치.
// 스토리지 읽기는 전역 스텁으로 대신한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('./helpers/source.js');

const { languageSegmentIndex, languagePrefix, languageNext, isLanguageInPath } = evaluate(['scripts/utils/pathTemplate.js', 'scripts/utils/directory.js'], ['languageSegmentIndex', 'languagePrefix', 'languageNext', 'isLanguageInPath']);

function stub(template, orgOption) {
  globalThis.getObjectFromLocalStorage = async () => template;
  globalThis.getOrgOption = async () => orgOption;
}

test('isLanguageInPath: ${language} 템플릿과 언어별 정리 옵션이면 참', async () => {
  stub('${platform}/${language}/${level}/${id}.${title}', 'platform');
  assert.equal(await isLanguageInPath('baekjoon'), true);
  stub(undefined, 'language');
  assert.equal(await isLanguageInPath('baekjoon'), true);
});

test('isLanguageInPath: 기본 템플릿이거나 템플릿 없이 옵션이 꺼져 있으면 거짓, 템플릿이 옵션보다 앞선다', async () => {
  stub('${platform}/${level}/${id}.${title}', 'platform');
  assert.equal(await isLanguageInPath('baekjoon'), false);
  stub(undefined, 'platform');
  assert.equal(await isLanguageInPath('baekjoon'), false);
  stub('${platform}/${id}', 'language'); // 템플릿이 있으면 buildDirectory 는 옵션을 보지 않는다
  assert.equal(await isLanguageInPath('baekjoon'), false);
});

test('languageSegmentIndex: 정확히 ${language} 인 조각의 위치, 혼합 조각·없음은 -1', () => {
  assert.equal(languageSegmentIndex('${language}/${platform}'), 0);
  assert.equal(languageSegmentIndex('${platform}/${language}/${level}/${id}.${title}'), 1);
  assert.equal(languageSegmentIndex('${platform}/${language}-solutions/${id}'), -1);
  assert.equal(languageSegmentIndex('${platform}/${id}'), -1);
  assert.equal(languageSegmentIndex(undefined), -1);
  assert.equal(languageSegmentIndex(''), -1);
});

test('languagePrefix: 리터럴은 그대로, ${platform} 은 플랫폼 폴더, 변수가 섞인 조각은 null', () => {
  assert.deepEqual(languagePrefix('${platform}/${language}/${level}/${id}.${title}', '백준'), ['백준']);
  assert.deepEqual(languagePrefix('solutions/${platform}-${level}/${language}/${id}', 'SWEA'), ['solutions', null]);
  assert.deepEqual(languagePrefix('${language}/${platform}', '백준'), []);
});

test('languageNext: ${language} 다음 조각이 리터럴이면 그 값, ${platform} 이면 플랫폼 폴더, 변수가 섞였거나 마지막 조각이면 null', () => {
  assert.deepEqual(languageNext('${language}/${platform}/${level}/${id}', '백준'), ['백준']);
  assert.deepEqual(languageNext('${language}/solutions/${id}', '백준'), ['solutions']);
  assert.equal(languageNext('${platform}/${language}/${level}/${id}.${title}', '백준'), null);
  assert.equal(languageNext('${platform}/${language}', '백준'), null);
});
