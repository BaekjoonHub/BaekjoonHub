'use strict';

// 정올·DOJ·LeetCode·Codeforces 의 흐름 테스트가 함께 쓰는 업로드·토스트 스텁.
// 공용 업로드(uploadUnlessSame)만 가짜로 바꿔, 진입점이 업로드 결과마다 무엇을 알리는지(토스트의 글자) 본다.

/**
 * @param {('committed'|'same'|Error)} [outcome] - 새로 커밋했다 / 같은 코드라 커밋하지 않았다 / 이 오류로 실패했다
 * @param {Array} [toasts] - 토스트를 쌓을 배열. 성공 토스트는 [글자, 색, 시간], 실패 토스트(raiseToast)는 글자다
 * @returns {{uploaded: object[], toasts: Array, stubs: object}} stubs 는 scripts/upload.js 를 올린 뒤에 전역에 둔다 (upload.js 가 uploadUnlessSame 을 선언한다)
 */
function uploadStubs(outcome = 'committed', toasts = []) {
  const uploaded = [];
  const stubs = {
    uploadUnlessSame: async (bojData, markUploaded) => {
      uploaded.push(bojData);
      if (outcome instanceof Error) throw outcome;
      // 실제 흐름과 같다: 커밋했으면 (branches, directory, true), 같은 코드라 건너뛰면 앞의 둘로만 부른다
      markUploaded({ 'owner/repo': 'main' }, bojData.directory, ...(outcome === 'committed' ? [true] : []));
    },
    Toast: class {
      constructor(message, color, time) {
        toasts.push([message, color, time]);
      }

      static raiseToast(message) {
        toasts.push(message);
      }
    },
    ToastType: { Succes: 'Succes' },
  };
  return { uploaded, toasts, stubs };
}

module.exports = { uploadStubs };
