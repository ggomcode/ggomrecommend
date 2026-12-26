// 화면 가운데 뜨는 질문·안내 창 (그리는 곳: PopupLayer.vue)
//
//   if (await popup.ask({ title, message, yes: '지우기', tone: 'destructive' })) { ... }
//   await popup.tell({ title, message, tone: 'fail' })
//
// ask  tone: 'plain'(파란 버튼) | 'caution'(빨간 테두리) | 'destructive'(두 번 묻기)
//      destructive 는 두 번째에 consequence(무슨 일이 생기는지)와 lastYes(마지막 버튼 글자)를 보여 줌
// tell tone: 'plain' | 'fail'(빨간 제목)
//
// 한 번에 하나만 뜸: 새 창이 열리면 앞 창은 '아니오'로 끝남
import { shallowRef } from 'vue'

/** 지금 떠 있는 창 설명 (없으면 null) */
export const shownPopup = shallowRef(null)

function open(mode, opts) {
  const o = typeof opts === 'string' ? { message: opts } : (opts ?? {})
  let finish
  const result = new Promise((done) => { finish = done })
  shownPopup.value?.finish(false)
  shownPopup.value = {
    mode,
    tone: o.tone ?? 'plain',
    title: o.title ?? '',
    message: o.message ?? '',
    yes: o.yes || '확인',
    no: o.no || '취소',
    consequence: o.consequence ?? '',
    lastYes: o.lastYes || o.yes || '확인',
    finish,
  }
  return result
}

/** 떠 있는 창을 닫고 답을 돌려줌 */
export function answerPopup(value) {
  const now = shownPopup.value
  if (!now) return
  shownPopup.value = null
  now.finish(value)
}

export const popup = {
  /** 예 → true, 아니오·ESC → false */
  ask: (opts) => open('ask', opts),
  /** 버튼 하나. 닫히면 true */
  tell: (opts) => open('tell', opts),
}
