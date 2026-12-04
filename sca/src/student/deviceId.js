// 학생 휴대폰 기기 ID (브라우저에 저장되는 무작위 값, 개인정보 아님)
// http(같은 와이파이 시험) 환경에서도 동작하도록 crypto.randomUUID 대신 getRandomValues 사용
const LS_DEVICE = 'pcm_sca_device_id'

export function getDeviceId() {
  let id = ''
  try { id = localStorage.getItem(LS_DEVICE) || '' } catch (e) { /* ignore */ }
  if (id.length >= 32) return id
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  try { localStorage.setItem(LS_DEVICE, id) } catch (e) { /* ignore */ }
  return id
}
