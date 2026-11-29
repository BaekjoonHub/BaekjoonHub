/* 프로그래머스 번들이 함께 쓰는 상태입니다. */

/* 업로드 진행 상태.
   queue: 마지막으로 줄 세운 업로드의 Promise. 한 탭의 업로드는 감지 순서대로 한 번에 하나씩 실행한다
   (enqueueUpload 참고). */
export const uploadState = { queue: Promise.resolve() };
