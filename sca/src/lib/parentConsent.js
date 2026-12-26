import { supabase } from './supabase'
import { getScaBasePath } from '../kiosk/kioskDevice'

// ────────────────────────────────────────────────────────────────
// 학부모 동의(서명) 공통 도우미
//  · 서명 그림 올리기 (sca-student-signatures / sca-parent-signatures)
//  · 학부모 서명 링크 주소와, 학생이 학부모님께 보낼 안내문
//  · 휴대폰 공유 창(카카오톡 등) / 복사
// ────────────────────────────────────────────────────────────────

/** 서명 칸(canvas) → 저장소에 PNG 로 올리고 공개 주소를 돌려줌 */
export function uploadSignature(canvas, bucket, prefix) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) { reject(new Error('서명을 이미지로 바꿀 수 없습니다.')); return }
      const fileName = `${prefix}_${Date.now()}.png`
      const { error } = await supabase.storage.from(bucket).upload(fileName, blob, { contentType: 'image/png' })
      if (error) { reject(error); return }
      const { data } = supabase.storage.from(bucket).getPublicUrl(fileName)
      resolve(data.publicUrl)
    }, 'image/png')
  })
}

/** 학부모 서명 화면 주소 (전체 URL) */
export function parentSignUrl(token) {
  return `${window.location.origin}${getScaBasePath()}?ps=${encodeURIComponent(token)}`
}

/** 사전 신청 화면 주소 (전체 URL) */
export function applyUrl(token) {
  return `${window.location.origin}${getScaBasePath()}?apply=${encodeURIComponent(token)}`
}

/** 'YYYY-MM-DD' 또는 날짜 → 'M월 D일' (한국 시각) */
export function mdKo(v) {
  if (!v) return ''
  const s = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : kstDate(v)
  return `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일`
}

/** 날짜 → 한국 시각 기준 'YYYY-MM-DD' */
export function kstDate(v) {
  const d = new Date(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00+09:00` : v)
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10)
}

/** 다음 날 'YYYY-MM-DD' */
export function nextDay(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * 학생이 학부모님께 보낼 안내문
 *   kind = 'apply' 면 사전 신청(이용 기간 시작 전)에 대한 서명 요청
 * @param {{ schoolName, cafeName, studentName, studentCode, token, expiresAt, graceDate, kind, termName, termStart }} p
 */
export function buildParentMessage({ schoolName, cafeName, studentName, studentCode, token, expiresAt, graceDate, kind, termName, termStart }) {
  const cafe = cafeName || '스터디카페'
  const startDay = graceDate ? mdKo(nextDay(String(graceDate).slice(0, 10))) : '내일'
  const apply = kind === 'apply'
  const term = `${termName || '다음 이용 기간'}${termStart ? `(${mdKo(termStart)}부터)` : ''}`
  const lines = [
    `[${schoolName ? `${schoolName} ` : ''}${cafe} 학부모 서명 요청]`,
    '',
    apply
      ? `안녕하세요. ${studentCode} ${studentName} 학생이 ${cafe} ${term} 이용을 사전 신청했습니다.`
      : `안녕하세요. ${studentCode} ${studentName} 학생이 ${cafe} 이용 등록을 했습니다.`,
    '이용 서약서에 학부모님 서명이 필요합니다.',
    '',
    '아래 링크를 눌러 서약 내용을 확인하신 뒤 서명해 주세요. (1분 정도 걸립니다)',
    `👉 ${parentSignUrl(token)}`,
    '',
    apply
      ? '· 학부모님 서명이 없으면 이용 기간 첫 이용일 하루만 이용할 수 있고, 그다음 날부터는 이용할 수 없습니다.'
      : `· 학부모님 서명이 도착해야 ${startDay}부터 이용할 수 있습니다.`,
    `· 링크는 ${mdKo(expiresAt)}까지 쓸 수 있습니다.`,
    '· 이 링크는 이 학생 전용입니다. 다른 사람에게 보내지 마세요.',
    '· 서명 때 학부모님 휴대폰 번호를 확인합니다.',
    '· 궁금한 점은 담당 선생님께 문의해 주세요.',
  ]
  return lines.join('\n')
}

/** 휴대폰 공유 창(카카오톡 등). 공유 창이 없으면 false */
export async function shareText(text, title) {
  if (!navigator.share) return false
  try {
    await navigator.share({ title, text })
    return true
  } catch (e) {
    if (e && e.name === 'AbortError') return true   // 사용자가 닫음
    return false
  }
}

/** 복사. 실패하면 직접 복사할 수 있게 창을 띄움 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch (e) {
    window.prompt('아래 내용을 길게 눌러 복사하세요', text)
    return false
  }
}
