// 브라우저에서 만든 파일(Blob)을 사용자 컴퓨터에 내려받게 함

/** 오늘 날짜 'YYYY-MM-DD' (UTC 기준, 파일 이름용) */
export const todayStamp = () => new Date().toISOString().slice(0, 10)

/**
 * blob 을 fileName 으로 내려받기
 * @param {Blob|ArrayBuffer|string} content Blob 이 아니면 Blob 으로 감싼다
 * @param {string} fileName
 * @param {string} [type] 감쌀 때의 MIME 형식
 */
export function saveFile(content, fileName, type) {
  const blob = content instanceof Blob ? content : new Blob([content], type ? { type } : undefined)
  const href = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href, download: fileName })
  link.click()
  URL.revokeObjectURL(href)
}
