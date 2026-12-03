/**
 * 인쇄 영역(portal)이 화면에 붙고, 그 안의 이미지(서명 등)가 모두 도착할 때까지 기다립니다.
 * 원본은 고정 시간(0.5~1.5초)만 기다려서, 이미지가 늦게 오면 서명이 빈칸으로 인쇄되는 문제가 있었습니다.
 *
 * @param {string} containerId 인쇄 영역 요소의 id (예: 'print-root')
 * @param {number} maxWaitMs   최대 대기 시간 (네트워크가 매우 느려도 이 시간이 지나면 인쇄 진행)
 */
export async function waitForPrintImages(containerId, maxWaitMs = 8000) {
  const started = Date.now()

  // 1) React 가 인쇄 영역을 그릴 때까지 대기
  let container = null
  while (!container && Date.now() - started < 2000) {
    await new Promise(r => requestAnimationFrame(r))
    container = document.getElementById(containerId)
  }
  if (!container) return

  // 2) 아직 다 받지 못한 이미지가 모두 로드(또는 실패)될 때까지 대기
  const pending = Array.from(container.querySelectorAll('img'))
    .filter(img => !img.complete)
    .map(img => new Promise(resolve => {
      img.addEventListener('load', resolve, { once: true })
      img.addEventListener('error', resolve, { once: true })
    }))

  const remaining = Math.max(0, maxWaitMs - (Date.now() - started))
  await Promise.race([
    Promise.all(pending),
    new Promise(r => setTimeout(r, remaining)),
  ])

  // 3) 이미지가 화면에 그려질 약간의 여유
  await new Promise(r => setTimeout(r, 150))
}
