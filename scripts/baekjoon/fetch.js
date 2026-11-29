import { multiloader, updateMultiLoader } from '../uploadAll.js';

/* 백준은 요청이 짧은 시간에 몰리면 한동안 403 을 준다(2026-11-26 전체 업로드에서 간격 없이 보냈을 때 80초 동안 900번째 요청쯤부터,
   20초 안에 풀렸다). 그 응답은 문제 페이지도 제출 코드도 아니다. 한도는 공개되어 있지 않아, 요청의 시작 시각을 띄워 보내다가
   막히면 간격을 두 배로 늘리고 모든 요청을 쉬었다가 다시 보낸다. 끝내 막혀 있으면 전체 업로드는 멈춰서 이어하기를 기다리고
   (남은 문제마다 다시 기다리다 실패하지 않게), 그 밖의 업로드는 오류로 알린다. */
const BOJ_BLOCKED_WAITS_MS = [5000, 10000, 20000, 40000];
const BOJ_MAX_GAP_MS = 1000;
let bojGapMs = 200;
let bojNextAt = 0;
let bojBlockedUntil = 0;

async function sleepUntil(time) {
  while (Date.now() < time) await new Promise((resolve) => setTimeout(resolve, time - Date.now()));
}

export async function fetchBoj(url) {
  for (let attempt = 0; ; attempt += 1) {
    await multiloader.modal?.running(); // 전체 업로드가 멈춰 있으면 이어하기를 기다린다
    await sleepUntil(bojBlockedUntil); // 다른 요청이 막혀서 미룬 시각까지 함께 기다린다
    const startAt = Math.max(Date.now(), bojNextAt);
    bojNextAt = startAt + bojGapMs;
    await sleepUntil(startAt);
    const res = await fetch(url, { method: 'GET' });
    if (res.status !== 403 && res.status !== 429) return res;
    if (attempt >= BOJ_BLOCKED_WAITS_MS.length) {
      if (!multiloader.modal) throw new Error(`백준이 요청을 막고 있습니다 (${res.status}). 잠시 후 다시 시도해 주세요.`);
      multiloader.modal.pause('백준이 요청을 계속 막고 있어 멈췄습니다. 몇 분 뒤 이어하기를 눌러 주세요.');
      attempt = -1; // 이어하면 처음부터 다시 센다
      continue;
    }
    // 막힌 줄 모르고 보낸 요청이 막혔을 때만 늦춘다 (같은 차단에 걸린 다른 요청과 다시 보낸 요청은 세지 않는다)
    if (attempt === 0 && Date.now() >= bojBlockedUntil) bojGapMs = Math.min(bojGapMs * 2, BOJ_MAX_GAP_MS);
    bojBlockedUntil = Math.max(bojBlockedUntil, Date.now() + BOJ_BLOCKED_WAITS_MS[attempt]);
    updateMultiLoader({ note: '백준이 요청을 잠시 막아 기다리는 중입니다. 풀리면 이어서 진행합니다.' });
  }
}
