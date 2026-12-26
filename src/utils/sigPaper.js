// 서명 칸 '흰 종이' 바탕
//   휴대폰·브라우저가 화면을 강제로 어둡게 바꾸면(삼성 인터넷·카카오톡 화면·크롬 자동 다크 모드 등)
//   서명 칸 바탕이 어두워져 검은 서명이 보이지 않음 → 서명 캔버스 아래에 흰색을 칠한 캔버스를 깔아 둠
//   (캔버스 그림은 강제 다크 모드에서도 바뀌지 않음). 서명 캔버스는 투명 그대로라 저장되는 서명 그림은 같음
//   사용: <div class="relative"><canvas :ref="paintSigPaper" aria-hidden="true" class="absolute inset-0 w-full h-full pointer-events-none" /> <canvas 서명 … class="relative block …" /></div>
export function paintSigPaper(el) {
  if (!el || el.dataset.sigPaper) return
  const ctx = el.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, el.width, el.height)
  el.dataset.sigPaper = '1'
}
