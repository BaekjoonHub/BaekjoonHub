'use strict';

// 제목을 폴더·파일 이름 조각으로 바꾸는 toPathSegment(255바이트 제한)와, 경로를 URL 에 넣는 encodePath·uploadedTreeUrl 을 확인한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('./helpers/source.js');

const { toPathSegment, convertSingleCharToDoubleChar, encodePath, uploadedTreeUrl } = evaluate(['scripts/util.js'], ['toPathSegment', 'convertSingleCharToDoubleChar', 'encodePath', 'uploadedTreeUrl']);

const bytes = (text) => Buffer.byteLength(text, 'utf8');
// 폴더는 '번호.' 뒤에 U+2005, 파일은 확장자와 풀이별 보관의 '_002' 접미가 붙는다
const names = (title) => {
  const segment = toPathSegment(title);
  return [`15641. ${segment}`, `${segment}.txt`, `${segment}_002.cpp`];
};

test('15641번처럼 긴 제목(192자)의 폴더·파일 이름 조각은 모두 255바이트 이하다', () => {
  const title = 'SUPER SUPER BINARY SEARCH DELUXE 2.5: THE LEGEND OF THE LONGEST, MOST UNREASONABLE, TITLE '.repeat(3).slice(0, 192);
  assert.equal(title.length, 192);
  assert.ok(bytes(convertSingleCharToDoubleChar(title)) > 255, '자르지 않으면 255바이트를 넘는 제목');
  for (const name of names(title)) assert.ok(bytes(name) <= 255, `${bytes(name)} 바이트`);
});

test('200바이트 이하인 제목은 전각 변환 결과 그대로다 (이미 올라간 폴더와 경로가 같다)', () => {
  for (const title of ['A+B', '#15164번_제보', '가'.repeat(66), 'a'.repeat(200), '두 수 더하기: (1) 2.5']) {
    assert.equal(toPathSegment(title), convertSingleCharToDoubleChar(title), title);
  }
  assert.equal(bytes(toPathSegment('가'.repeat(66))), 198);
});

test('코드 포인트 중간에서 자르지 않는다: 3바이트 한글과 4바이트 이모지', () => {
  const hangul = toPathSegment('가'.repeat(100));
  assert.equal(hangul, '가'.repeat(66)); // 66 * 3 = 198, 67번째는 201바이트라 넘는다
  const emoji = toPathSegment('😀'.repeat(60));
  assert.equal(emoji, '😀'.repeat(50)); // 50 * 4 = 200 바이트에 딱 맞는다
  const mixed = toPathSegment('a' + '😀'.repeat(60)); // 1 + 49 * 4 = 197, 다음 이모지는 201
  assert.equal(mixed, 'a' + '😀'.repeat(49));
  for (const text of [hangul, emoji, mixed]) {
    assert.ok(!text.includes('�'));
    assert.equal(Buffer.from(text, 'utf8').toString('utf8'), text, 'UTF-8 로 왕복해도 같다');
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text), '외톨이 서러게이트 없음');
  }
});

test('uploadedTreeUrl 은 # 이 든 폴더 이름도 fragment 로 자르지 않는다', () => {
  const url = uploadedTreeUrl({ 'owner/repo': 'main' }, '백준/Platinum/16163. #15164번＿제보');
  assert.equal(new URL(url).hash, '');
  assert.ok(url.includes('%23'));
  assert.equal(decodeURIComponent(new URL(url).pathname), '/owner/repo/tree/main/백준/Platinum/16163. #15164번＿제보');
});

test('encodePath 는 조각마다 인코딩하고 / 는 남기며 빈 조각을 버린다', () => {
  assert.equal(encodePath('/a b/c#d/e?f+g/'), 'a%20b/c%23d/e%3Ff%2Bg');
});
