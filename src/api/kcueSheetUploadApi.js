// 대교협 '수시진학관리' xlsx 업로드 (학년도별 수시 지원 자료)
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'

import { SUSI_CANON_COLUMNS, SUSI_ALIASES, SUSI_REQUIRED, SUSI_VALUE_RULES } from './kcueSusiColumns'

const CHUNK_ROWS = 200

export const REQUIRED_COLUMNS = SUSI_REQUIRED

async function rpc(name, params) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw new Error(error.message || '서버 오류가 발생했습니다.')
  return data
}

const p2 = n => String(n).padStart(2, '0')

/** 파일명 '(2026년12월16일)' → { year: 대입 학년도 } (3월 이후면 다음 해 대입)
 *  ※ 기준 시각은 파일명으로 정하지 않음 (파일 안의 생성 시각을 씀: parseSusiXlsx 의 createdAt) */
export function guessFromFileName(name) {
  const m = String(name || '').match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/)
  if (!m) return { year: '' }
  const y = +m[1], mo = +m[2]
  return { year: String(mo >= 3 ? y + 1 : y) }
}

/** Date → <input type="datetime-local" step="1"> 값 (내 컴퓨터 시각, 초까지) */
export function toLocalInput(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
}

function normCell(v, header) {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`
  if (typeof v === 'number') return isFinite(v) ? v : ''
  if (typeof v === 'string') {
    // 텍스트 접두 따옴표 ("'-") 제거 + 앞뒤 공백 제거 ('경영학부 ' 같은 대교협 원본의 끝 공백 → 기존 시트 값과 같게)
    const s = v.replace(/^'/, '').trim()
    // 숫자로 보이는 글자는 숫자로 (구글시트가 숫자로 읽던 값과 같게: '917.60' → 917.6). '(56)' 같은 묶음 표기는 그대로 둠
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s.trim())) return Number(s.trim())
    return s
  }
  return v
}

const squash = s => String(s ?? '').replace(/[\s()（）]/g, '')

function bigrams(s) {
  const out = new Map()
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1) }
  return out
}
function dice(a, b) {
  if (!a || !b) return 0
  if (a === b) return 1
  const x = bigrams(a), y = bigrams(b)
  let inter = 0, total = 0
  x.forEach((n, g) => { inter += Math.min(n, y.get(g) || 0); total += n })
  y.forEach(n => { total += n })
  return total ? (2 * inter) / total : 0
}

/** 표준 열 이름 목록에서 '아직 안 쓴' 것들을 글자 기준(공백·괄호 무시)으로 꺼내 쓰는 대응기 */
function makeMatcher() {
  const queue = new Map()                      // squash → [표준 이름...] (같은 이름이 둘이면 순서대로)
  SUSI_CANON_COLUMNS.forEach(n => {
    const k = squash(n)
    if (!k) return                              // 제목이 없는 열(후보 번호 칸 등)은 위치로만 다룸
    if (!queue.has(k)) queue.set(k, [])
    queue.get(k).push(n)
  })
  const take = k => {
    const q = queue.get(k)
    return q && q.length ? q.shift() : null
  }
  const aliasOf = k => {
    const t = SUSI_ALIASES[k]
    return t ? squash(t) : null
  }
  return {
    exact(k) { return take(k) },
    alias(k) { const a = aliasOf(k); return a ? take(a) : null },
    fuzzy(k) {
      if (k.length < 3) return null
      let best = null, bestS = 0
      queue.forEach((q, ck) => {
        if (!q.length) return
        let s = dice(k, ck)
        // '최저학력기준(수능)' 처럼 표준 이름 앞뒤에 글자가 붙은 경우
        if (ck.length >= 4 && (k.includes(ck) || ck.includes(k)) && Math.min(k.length, ck.length) / Math.max(k.length, ck.length) >= 0.5) s = Math.max(s, 0.9)
        if (s > bestS) { bestS = s; best = ck }
      })
      return bestS >= 0.86 ? { name: take(best), score: bestS } : null
    },
    missing() {
      const out = []
      queue.forEach(q => q.forEach(n => out.push(n)))
      return out
    }
  }
}

/** 시트의 머리글 행 찾기: '이름'과 '대학명'(또는 같은 뜻의 이름)이 함께 있는 첫 행 */
function findHeaderRow(values) {
  const hasName = new Set(['이름', ...Object.keys(SUSI_ALIASES).filter(k => SUSI_ALIASES[k] === '이름')])
  const hasUniv = new Set(['대학명', ...Object.keys(SUSI_ALIASES).filter(k => SUSI_ALIASES[k] === '대학명')])
  for (let i = 0; i < Math.min(values.length, 30); i++) {
    const ks = (values[i] || []).map(squash)
    if (ks.some(k => hasName.has(k)) && ks.some(k => hasUniv.has(k))) return i
  }
  return -1
}

/**
 * xlsx → 서버로 보낼 행.  매년 조금씩 바뀌는 대교협 파일에 자동으로 맞춤:
 *  · 머리글 행 위치를 스스로 찾고, 머리글이 2줄(위 줄+아래 줄)이면 합쳐서 한 줄로 만듦
 *  · 열 이름의 공백·줄바꿈·괄호 차이는 무시하고 표준 이름(kcueSusiColumns.js)으로 바꿔 저장
 *    → 열 순서가 바뀌거나 중간에 열이 끼어들어도 이름으로 찾으므로 영향 없음
 *  · 이름이 조금 바뀐 열은 비슷한 표준 이름에 짝짓고(보고서에 표시), 모르는 새 열은 그대로 보관
 *  · 꼭 필요한 열이 없거나 값이 이상하면(열이 밀린 경우 등) 업로드를 막고 이유를 알림
 */
export async function parseSusiXlsx(file) {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  let picked = null
  for (const n of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true, range: 0 })
    const h = findHeaderRow(rows)
    if (h >= 0) { picked = { name: n, rows, h }; break }
  }
  if (!picked) throw new Error("'이름'·'대학명' 열이 있는 시트를 찾지 못했습니다. 대교협 '수시진학관리' 파일이 맞는지 확인하세요.")

  const values = picked.rows
  const hIdx = picked.h
  const top = (values[hIdx] || []).map(v => String(v ?? '').replace(/\r\n?/g, '\n').trim())
  const width = top.length

  // 머리글 2줄 판별: 바로 아래 줄에 이름·대학명이 없고 글자가 3칸 이상이면 아래 줄도 머리글
  const nameCol = top.findIndex(t => squash(t) === '이름' || SUSI_ALIASES[squash(t)] === '이름')
  const univCol = top.findIndex(t => squash(t) === '대학명' || SUSI_ALIASES[squash(t)] === '대학명')
  const next = values[hIdx + 1] || []
  const nextFilled = next.filter(v => String(v ?? '').trim() !== '').length
  const hasSub = nameCol >= 0 && univCol >= 0 &&
    String(next[nameCol] ?? '').trim() === '' && String(next[univCol] ?? '').trim() === '' && nextFilled >= 3
  const sub = hasSub ? next.map(v => String(v ?? '').replace(/\r\n?/g, '\n').trim()) : []
  const dataStart = hIdx + (hasSub ? 2 : 1)

  // 열 이름 대응
  const matcher = makeMatcher()
  const header = []
  const renamed = []      // { from, to, how }
  const unknown = []      // 표준 목록에 없는 새 열
  let carry = ''
  for (let j = 0; j < width; j++) {
    const t = top[j] || ''
    const s = hasSub ? (sub[j] || '') : ''
    if (t) carry = t
    const cands = []
    if (hasSub && s) cands.push((t || carry) + s, t || carry)   // 위 줄(병합 칸은 앞 칸 것)+아래 줄, 없으면 위 줄만
    else if (t) cands.push(t)
    if (!cands.length) { header.push(''); continue }

    let name = null, how = ''
    for (const c of cands) { name = matcher.exact(squash(c)); if (name) { how = 'exact'; break } }
    if (!name) for (const c of cands) { name = matcher.alias(squash(c)); if (name) { how = '이름 변경'; break } }
    if (!name) for (const c of cands) { const f = matcher.fuzzy(squash(c)); if (f && f.name) { name = f.name; how = '비슷한 이름'; break } }
    if (name) {
      header.push(name)
      const shown = cands[0].replace(/\n/g, ' ').trim()
      if (how !== 'exact' || (hasSub && s)) { if (squash(shown) !== squash(name)) renamed.push({ from: shown, to: name.replace(/\s+/g, ' ').trim(), how: how === 'exact' ? '두 줄 합침' : how }) }
    } else {
      const raw = (hasSub && s ? `${t || carry}\n ${s}` : t).trim()
      header.push(raw)
      unknown.push(raw.replace(/\n\s*/g, ' '))
    }
  }

  const keys = header.map((h, j) => h || `col_${j}`)
  const rows = []
  for (let i = dataStart; i < values.length; i++) {
    const raw = values[i] || []
    const c = []
    const o = {}
    let has = false
    for (let j = 0; j < width; j++) {
      const val = normCell(raw[j], header[j])
      c.push(val)
      if (val !== '') { has = true; o[keys[j]] = val }
    }
    if (has) rows.push({ r: i + 1, c, o })
  }

  // 점검
  const errors = []
  const warnings = []
  const missing = SUSI_REQUIRED.filter(h => !header.includes(h))
  if (missing.length) errors.push(`꼭 필요한 열을 찾지 못했습니다: ${missing.join(', ')}`)
  const data = rows.filter(r => String(r.o['이름'] || '').trim() !== '')
  if (!data.length) errors.push('지원 행(이름이 있는 행)이 없습니다.')
  const bad = (col, ok) => data.filter(r => { const v = String(r.o[col] ?? '').trim(); return v !== '' && !ok(v) })
  for (const col of ['반', '번호']) {
    if (header.includes(col)) {
      const b = bad(col, v => /^\d+$/.test(v))
      if (b.length > data.length * 0.05) errors.push(`'${col}' 열 값이 숫자가 아닌 행이 ${b.length}건입니다. 열이 밀렸거나 이름이 바뀌었을 수 있습니다. (예: ${b.slice(0, 3).map(r => r.o[col]).join(', ')})`)
    }
  }
  for (const [col, allowed] of Object.entries(SUSI_VALUE_RULES)) {
    if (!header.includes(col)) continue
    const b = bad(col, v => allowed.includes(v))
    if (b.length) {
      const sample = [...new Set(b.map(r => String(r.o[col]).trim()))].slice(0, 4).join(', ')
      const msg = `'${col}' 열에 예상하지 못한 값 ${b.length}건 (${sample}) — 허용: ${allowed.join(' / ')}`
      if (b.length > data.length * 0.3) errors.push(msg + '. 열이 밀렸거나 용어가 바뀌었는지 확인하세요.')
      else warnings.push(msg)
    }
  }
  const lost = matcher.missing().filter(n => !SUSI_REQUIRED.includes(n.replace(/\s+/g, '')) && !SUSI_REQUIRED.includes(n))
  if (lost.length) warnings.push(`표준 열 ${lost.length}개가 이 파일에 없습니다: ${lost.slice(0, 10).map(n => n.replace(/\s+/g, ' ').trim()).join(', ')}${lost.length > 10 ? ' …' : ''} (해당 통계 항목이 비어 보일 수 있음)`)

  // 파일 안에 기록된 생성 시각 (docProps/core.xml 의 created) = 대교협 서버가 파일을 만든 때 = 내려받은 때
  //  · '수정 시각'은 엑셀로 열어 저장하면 바뀌므로 쓰지 않음. 윈도우 파일 날짜도 복사하면 바뀌므로 쓰지 않음
  const cd = wb.Props?.CreatedDate
  const createdAt = cd instanceof Date && !isNaN(cd.getTime()) ? cd : null

  return {
    sheetName: picked.name, header, rows, missing, errors, warnings, createdAt,
    dataRows: data.length,
    report: { headerRow: hIdx + 1, twoRowHeader: hasSub, renamed, unknown, absent: lost.map(n => n.replace(/\s+/g, ' ').trim()) }
  }
}

export const listSheets = () => rpc('kcue_staff_sheet_list', {})

export async function uploadAndPreview({ year, header, rows, fileName, asOf }, onProgress) {
  const batchId = await rpc('kcue_staff_sheet_upload_begin', {
    p_year: year,
    p_header: header,
    p_expected_rows: rows.length,
    p_file_name: fileName,
    p_as_of: new Date(asOf).toISOString()
  })
  try {
    for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
      await rpc('kcue_staff_sheet_upload_push', { p_batch_id: batchId, p_rows: rows.slice(i, i + CHUNK_ROWS) })
      onProgress?.(Math.min(i + CHUNK_ROWS, rows.length), rows.length)
    }
    const preview = await rpc('kcue_staff_sheet_upload_preview', { p_batch_id: batchId })
    // 학생·교사 입력과 충돌하는 건 (서버 함수가 없으면 목록 없이 진행)
    let conflicts = []
    try { conflicts = (await rpc('kcue_staff_sheet_upload_conflicts', { p_batch_id: batchId })) || [] } catch (e) { conflicts = null }
    // 앱 값이 그대로 남는 건 (파일이 못 바꿈 → 대입 통계 '*' 유지). 서버 함수가 없으면 목록 없이
    let kept = []
    try { kept = (await rpc('kcue_staff_sheet_upload_kept', { p_batch_id: batchId })) || [] } catch (e) { kept = null }
    // 후보 번호를 덮지 않고 이력으로 합치는 건 (예: 468→422). 서버 함수가 없으면 null
    let rankMerges = []
    try { rankMerges = (await rpc('kcue_staff_sheet_upload_rank_merges', { p_batch_id: batchId })) || [] } catch (e) { rankMerges = null }
    return { batchId, preview, conflicts, kept, rankMerges }
  } catch (e) {
    await cancelUpload(batchId).catch(() => {})
    throw e
  }
}

export const commitUpload = (batchId, exclude = []) =>
  rpc('kcue_staff_sheet_upload_commit', { p_batch_id: batchId, p_exclude: exclude })
export const cancelUpload = batchId => rpc('kcue_staff_sheet_upload_cancel', { p_batch_id: batchId })
export const rollbackUpload = year => rpc('kcue_staff_sheet_upload_rollback', { p_year: year })
export const rebuildNow = () => rpc('kcue_staff_rebuild', {})
