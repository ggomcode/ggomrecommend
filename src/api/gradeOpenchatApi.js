/**
 * 학년별 오픈 카톡방 운영 (모듈 grade_openchat)
 *  서버 함수: ggom_scratch/kcue_supabase_phase31_grade_openchat.sql
 *  · 학생: goc_check → (처음) goc_enroll / (다음부터) goc_login → 본인 학년 방 { url, join_code, qr_data }
 *  · 관리자: goc_admin_rooms / goc_admin_room_save / goc_admin_auth_list / goc_admin_auth_reset
 */
import { supabase } from '../utils/supabaseClient'

const SQL_MISSING_MSG = '서버에 학년 카톡방 기능이 아직 설치되지 않았습니다. 관리자에게 SQL 실행을 요청하세요.'

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    const m = error.message || String(error)
    if (/Could not find the function|does not exist/i.test(m) && /goc_/.test(m)) throw new Error(SQL_MISSING_MSG)
    throw new Error(m)
  }
  return data
}

const digits = v => String(v || '').replace(/\D/g, '')

// ── 학생 ─────────────────────────────────────────────────────────────
export function gocCheck(code, name, phone) {
  return rpc('goc_check', { p_code: String(code || '').trim(), p_name: String(name || '').trim(), p_phone: digits(phone) })
}
export function gocEnroll(code, name, phone, pattern) {
  return rpc('goc_enroll', { p_code: String(code || '').trim(), p_name: String(name || '').trim(), p_phone: digits(phone), p_pattern: String(pattern || '') })
}
export function gocLogin(code, name, phone, pattern) {
  return rpc('goc_login', { p_code: String(code || '').trim(), p_name: String(name || '').trim(), p_phone: digits(phone), p_pattern: String(pattern || '') })
}

// ── 관리자 ───────────────────────────────────────────────────────────
export async function gocAdminRooms() {
  return (await rpc('goc_admin_rooms', {})) || []
}
export function gocAdminRoomSave(grade, { url, join_code, qr_data }) {
  return rpc('goc_admin_room_save', { p_grade: grade, p_url: url || '', p_join_code: join_code || '', p_qr_data: qr_data || '' })
}
export async function gocAdminAuthList(q = '') {
  return (await rpc('goc_admin_auth_list', { p_q: String(q || '').trim() })) || []
}
export function gocAdminAuthReset(studentId) {
  return rpc('goc_admin_auth_reset', { p_student_id: studentId })
}

/** QR 그림 파일 → 가로세로 최대 600px PNG data URL (DB에 저장) */
export function qrFileToDataUrl(file, max = 600) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('그림 파일(PNG·JPG)을 골라 주세요.')); return }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('그림을 열지 못했습니다.'))
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        resolve(c.toDataURL('image/png'))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

/** 스마트폰(태블릿 포함)인가 — 화면용 안내 (서버 보안 장치는 아님) */
export function isSmartphone() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/Android|iPhone|iPod|iPad|Mobile|Windows Phone|SamsungBrowser/i.test(ua)) return true
  // iPadOS 13+ 는 맥처럼 보임
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1
}

/** 4자리 숫자 참여 코드 제안 */
export function randomJoinCode() {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return String(1000 + (a[0] % 9000))
}
