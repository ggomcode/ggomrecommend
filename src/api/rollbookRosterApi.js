// 출석부 명단·개인별 시간표·출결특기사항(개인별) (구글 시트 '시간표'·'출결사항' 탭 대신 Supabase)
//  서버: ggom_scratch/rollbook_roster_supabase.sql
//  · rollbook_timetables     : 학교가 배포한 개인별 시간표 xlsx(B:H 블록)를 학생당 한 줄로 펼쳐 저장 (학년도별)
//  · rollbook_student_notes  : 학적변동·특수·순회·위탁·파스·현체·학교행사·정기 결석/조퇴 등 기간별 특기사항
//  · 명단은 재학생 명단(enrolled_students)이 기준, 없거나 아직 진급 전이면 시간표 파일 기준
//  · 출석부는 이 자료로 '출결사항' 표 모양의 행을 만들어 판정 로직에 넣음
import * as XLSX from 'xlsx'
import { supabase } from '../utils/supabaseClient'
import { decryptText } from '../utils/cryptoUtils'

export const DAYS = ['월', '화', '수', '목', '금']
export const MAX_PERIOD = 7

export const NOTE_KINDS = [
  { kind: '학적변동', label: '학적변동', subTypes: ['자퇴', '전출', '유예', '면제', '제적', '전입', '재입학', '편입'], needsSub: true, dates: 'one', help: '변동일: 나가는 경우(자퇴·전출·유예 등) 그날까지 재적, 들어오는 경우(전입·재입학) 그날부터 재적' },
  { kind: '특수', label: '특수교육대상', dates: 'range', help: '기간을 비우면 학년도 전체' },
  { kind: '순회', label: '순회학급', dates: 'range', help: '기간을 비우면 학년도 전체. 급식 제외' },
  { kind: '위탁', label: '직업위탁', dates: 'range', help: '기간 동안 출석부에서 제외(어둡게), 급식 제외' },
  { kind: '파스', label: '파스(파이널스텝)', dates: 'range', help: '참여 기간에만 \'파\' 표시' },
  { kind: '현체', label: '교외체험학습(현체)', dates: 'range', help: '출결기록이 없는 날은 \'체\' 예정으로 표시, 체험학습 일수·잔여일수에 포함 (NEIS 기록이 있으면 그 기록 우선)' },
  { kind: '학교행사', label: '학교행사·대회 참여', dates: 'range', help: '출결기록이 없는 날은 \'인\'(출석인정) 예정으로 표시' },
  { kind: '가정학습', label: '가정학습(징계·분리)', subTypes: ['미인정', '출석인정'], needsSub: true, defaultSub: '미인정', approval: true, dates: 'range', help: "징계·선도·학교폭력 분리 등으로 학교가 정한 가정학습 (보통 미인정). 학생이 신청한 가정학습(교외체험학습 유형)은 '교외체험학습(현체)'로 넣으세요. 기간 중 출결기록이 없는 날은 예정으로 표시" },
  { kind: '출석정지', label: '출석정지(징계·학교폭력 조치)', subTypes: ['미인정', '출석인정'], needsSub: true, defaultSub: '미인정', approval: true, dates: 'range', help: "징계·학교폭력 조치에 따른 출석정지 (미인정). 기간 중 출결기록이 없는 날은 '미' 예정으로 표시" },
  { kind: '숙려제', label: '학업중단숙려제', subTypes: ['출석인정', '미인정'], needsSub: true, defaultSub: '출석인정', approval: true, dates: 'range', help: "학교가 승인한 숙려제 참여 기간 (출석인정). 프로그램에 빠진 날은 출석부에서 그날만 미인정으로 고치세요" },
  { kind: '정기출결', label: '정기 결석·지각·조퇴', subTypes: ['미인정', '질병', '기타', '인정(체험)', '인정(공결)', '생리'], needsSub: true, dates: 'range', weekly: true, help: '학원·병원 등 정해진 요일마다 반복. 시간: 결석 / 5교시 조퇴(5교시부터 없음) / 2교시 지각(2교시 전까지 없음)' },
  { kind: '메모', label: '기타 메모', dates: 'range', help: '출석부 판정에는 쓰지 않음' },
]
export const noteKindInfo = (k) => NOTE_KINDS.find((x) => x.kind === k) || { kind: k, label: k, dates: 'range' }

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 관리 계정만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error('서버에 이 기능이 아직 없습니다. ggom_scratch/rollbook_roster_supabase.sql 을 먼저 실행하세요.')
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

const str = (v) => String(v ?? '').trim()
const norm = (v) => String(v ?? '').replace(/\s+/g, '')

// ── 개인별 시간표 xlsx (학교 배포 B:H 블록) ───────────────────────
/**
 * 블록 하나: '30101 고윤' 칸 → 아래 몇 줄 안에 월·화·수·목·금 머리 줄(왼쪽 칸 = 반 코드 '301')
 *  → 교시 번호 줄(과목) + 다음 줄(교사, '정홍명(3-5)'처럼 괄호 = 이동 교실, 괄호 없으면 원적학급)
 * @returns {{ students:[{student_id, ban, num, name, slots:{'월1':{s,t,r}}}], warnings:string[], sheetName }}
 */
export function parseTimetableWorkbook(wb) {
  const warnings = []
  const W = (m) => { if (warnings.length < 200) warnings.push(m) }
  const sn = wb.SheetNames.find((n) => n.includes('시간표')) || wb.SheetNames[0]
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' })
  const students = []
  const seen = new Set()
  const idRe = /^(\d{5})\s*([^\d\s].*)$/

  for (let r = 0; r < aoa.length; r++) {
    const row = aoa[r] || []
    let hit = null
    for (let c = 0; c < row.length && c < 12; c++) {
      const m = str(row[c]).match(idRe)
      if (m) { hit = { c, id: m[1], name: m[2].trim() }; break }
    }
    if (!hit) continue
    // 요일 머리 줄 찾기 (다음 1~4줄)
    let hr = -1
    let dayCols = null
    for (let k = r + 1; k <= r + 4 && k < aoa.length; k++) {
      const cols = {}
      ;(aoa[k] || []).forEach((v, ci) => { const d = str(v).replace('요일', ''); if (DAYS.includes(d) && cols[d] === undefined) cols[d] = ci })
      if (Object.keys(cols).length >= 5) { hr = k; dayCols = cols; break }
    }
    if (hr === -1) { W(`${r + 1}행 ${hit.id} ${hit.name}: 요일 머리 줄(월~금)을 찾지 못해 뺌`); continue }
    const labelCol = Math.min(...Object.values(dayCols)) - 1
    const classCode = labelCol >= 0 ? str(aoa[hr][labelCol]) : ''
    const grade = Number(hit.id.slice(0, 1))
    const ban = Number(hit.id.slice(1, 3))
    const num = Number(hit.id.slice(3, 5))
    const homeroom = `${grade}-${ban}`
    if (classCode && /^\d{3}$/.test(classCode) && Number(classCode.slice(1)) !== ban) {
      W(`${hit.id} ${hit.name}: 반 코드 '${classCode}'가 학번의 반(${ban})과 다름`)
    }
    const slots = {}
    let lastPeriodRow = hr
    for (let k = hr + 1; k < aoa.length && k <= hr + 2 * MAX_PERIOD + 2; k++) {
      const label = str((aoa[k] || [])[labelCol])
      if (!/^[1-7]$/.test(label)) continue
      const p = Number(label)
      const subjRow = aoa[k] || []
      const tRow = aoa[k + 1] || []
      for (const d of DAYS) {
        const s = str(subjRow[dayCols[d]])
        const tRaw = str(tRow[dayCols[d]])
        const m = tRaw.match(/^(.*?)\s*\(\s*([^)]+)\s*\)\s*$/)
        let t = m ? m[1].trim() : tRaw
        let room = m ? m[2].trim() : (s ? homeroom : '')
        if (s && !t) { t = '-'; room = '-' } // 교사 없는 칸(창체 등)은 '-'
        if (s || t) slots[`${d}${p}`] = { s, t, r: room }
      }
      lastPeriodRow = k + 1
    }
    if (!Object.keys(slots).length) W(`${hit.id} ${hit.name}: 시간표 칸이 비어 있음`)
    if (seen.has(hit.id)) { W(`${hit.id} ${hit.name}: 같은 학번이 두 번 나옴 — 뒤엣것을 씀`); const i = students.findIndex((x) => x.student_id === hit.id); if (i !== -1) students.splice(i, 1) }
    seen.add(hit.id)
    students.push({ student_id: hit.id, ban, num, name: hit.name, slots })
    r = lastPeriodRow
  }
  students.sort((a, b) => a.student_id.localeCompare(b.student_id))
  return { students, warnings, sheetName: sn }
}

/** 하루 교시 수 (시간표에 과목이 있는 마지막 교시, 학생 전체 기준) */
export function periodsPerDayFrom(students) {
  const out = {}
  DAYS.forEach((d) => {
    let mx = 0
    students.forEach((st) => { for (let p = MAX_PERIOD; p > mx; p--) if (st.slots?.[`${d}${p}`]?.s) { mx = p; break } })
    out[d] = mx
  })
  return out
}

/** 시간표 → 펼친 표 (지금 내용 받기용: 학번·이름·월1 과목/교사/교실 …) */
export function timetablesToAoa(rows) {
  const head = ['학번', '이름']
  DAYS.forEach((d) => { for (let p = 1; p <= MAX_PERIOD; p++) head.push(`${d}${p} 과목`, `${d}${p} 교사`, `${d}${p} 교실`) })
  const aoa = [head]
  rows.forEach((st) => {
    const line = [st.student_id, st.name || '']
    DAYS.forEach((d) => { for (let p = 1; p <= MAX_PERIOD; p++) { const x = st.slots?.[`${d}${p}`] || {}; line.push(x.s || '', x.t || '', x.r || '') } })
    aoa.push(line)
  })
  return aoa
}

/** 펼친 표(지금 내용 받기 파일)도 다시 올릴 수 있게 */
export function parseFlatTimetable(wb) {
  for (const sn of wb.SheetNames) {
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' })
    const head = (aoa[0] || []).map(norm)
    if (head[0] !== '학번' || !head.includes('월1과목')) continue
    const idx = {}
    head.forEach((h, i) => { const m = h.match(/^([월화수목금][1-7])(과목|교사|교실)$/); if (m) (idx[m[1]] ||= {})[m[2]] = i })
    const students = []
    for (let r = 1; r < aoa.length; r++) {
      const row = aoa[r] || []
      const id = str(row[0])
      if (!/^\d{5}$/.test(id)) continue
      const slots = {}
      Object.entries(idx).forEach(([k, c]) => {
        const s = str(row[c.과목]), t = str(row[c.교사]), rr = str(row[c.교실])
        if (s || t) slots[k] = { s, t, r: rr }
      })
      students.push({ student_id: id, ban: Number(id.slice(1, 3)), num: Number(id.slice(3, 5)), name: str(row[1]), slots })
    }
    return { students, warnings: [], sheetName: sn }
  }
  return null
}

export const listTimetables = () => rpc('rollbook_staff_timetable_list')
export const replaceTimetables = (year, rows) => rpc('rollbook_staff_timetable_replace', { p_year: Number(year), p_rows: rows })
export const rollbackTimetables = (year) => rpc('rollbook_staff_timetable_rollback', { p_year: Number(year) })
export const fetchTimetables = async (year) => (await rpc('rollbook_staff_timetable_rows', { p_year: Number(year) })) || []

// ── 출결특기사항(개인별) ───────────────────────────────────────────
export const listNotes = async (year) => (await rpc('rollbook_staff_notes_list', { p_year: Number(year) })) || []
export const saveNote = (note) => rpc('rollbook_staff_note_save', { p_note: note })
export const deleteNote = (id) => rpc('rollbook_staff_note_delete', { p_id: Number(id) })

// 교사용 읽기: 출석부와 같은 권한(로그인 교사·관리자 또는 출석부 Secret 링크)으로 그 학년도 시간표 명단·특기사항
//  rollbook_get_notes (ggom_scratch/rollbook_notes_teacher_read.sql): 메모 종류까지 모두
//  아직 그 SQL 을 실행하지 않은 학교는 rollbook_get_roster 로 (메모 종류는 빠짐)
export async function fetchRosterNotes(year, secretToken = null) {
  const params = { p_year: Number(year), p_secret_token: secretToken || null }
  try {
    const d = await rpc('rollbook_get_notes', params)
    return { roster: d?.roster || [], notes: d?.notes || [], withMemo: true }
  } catch (e) {
    if (!/서버에 이 기능이 아직 없습니다|could not find the function|schema cache/i.test(e.message)) throw e
  }
  const data = await rpc('rollbook_get_roster', params)
  return {
    roster: (data?.timetables || []).map((t) => ({ student_id: t.student_id, name: t.name || '' })),
    notes: (data?.notes || []).map((n, i) => ({ id: `r${i}`, ...n })),
    withMemo: false,
  }
}

// ── 재학생 명단 ───────────────────────────────────────────────────
/** 재학생 명단(해당 학년, 재학 중) → [{ student_id, ban, num, name, gender }] */
export async function fetchEnrolledRoster(grade = 3) {
  if (!supabase) return []
  const { data, error } = await supabase.from('enrolled_students').select('*').eq('grade', Number(grade))
  if (error) throw error
  const rows = (data || []).filter((s) => s.is_enrolled !== false && !s.grad_year)
  const out = []
  for (const s of rows) {
    const ban = Number(s.class_no)
    const num = Number(s.seq_no ?? s.student_no)
    if (!ban || !num) continue
    let name = ''
    try { name = (await decryptText(s.name)) || '' } catch { name = '' }
    const id = str(s.student_code) || `${grade}${String(ban).padStart(2, '0')}${String(num).padStart(2, '0')}`
    out.push({ student_id: id, ban, num, name: str(name), gender: str(s.gender || s.sex || '') })
  }
  return out.sort((a, b) => a.student_id.localeCompare(b.student_id))
}

/**
 * 재학생 명단 ↔ 시간표 대조
 *  · 재학생 명단이 기준. 명단이 없거나 시간표와 학번이 절반도 안 겹치면(학년초 진급 전) 시간표 기준
 * @returns {{ basis:'enrolled'|'timetable'|'none', basisReason, roster:[...], onlyEnrolled, onlyTimetable, nameDiff, idMoved }}
 */
export function reconcileRoster(enrolled, timetables) {
  const eMap = new Map(enrolled.map((s) => [s.student_id, s]))
  const tMap = new Map(timetables.map((s) => [s.student_id, s]))
  const overlap = enrolled.filter((s) => tMap.has(s.student_id)).length
  let basis = 'none'
  let basisReason = ''
  if (enrolled.length && (!timetables.length || overlap >= Math.min(enrolled.length, timetables.length) * 0.5)) {
    basis = 'enrolled'
    basisReason = '재학생 명단 기준'
  } else if (timetables.length) {
    basis = 'timetable'
    basisReason = enrolled.length
      ? `재학생 명단과 시간표의 학번이 거의 안 겹쳐(${overlap}명) 시간표 기준 — 재학생 명단이 아직 진급 전인지 확인하세요`
      : '재학생 명단이 없어 시간표 기준'
  }
  const onlyEnrolled = enrolled.filter((s) => !tMap.has(s.student_id))
  const onlyTimetable = timetables.filter((s) => !eMap.has(s.student_id))
  const nameDiff = enrolled.filter((s) => tMap.has(s.student_id) && norm(tMap.get(s.student_id).name) !== norm(s.name))
    .map((s) => ({ student_id: s.student_id, enrolledName: s.name, timetableName: tMap.get(s.student_id).name }))
  // 이름은 같은데 학번이 다른 경우 (반 이동·학번 오타)
  const tByName = new Map()
  onlyTimetable.forEach((s) => { const k = norm(s.name); if (k) (tByName.get(k) || tByName.set(k, []).get(k)).push(s) })
  const idMoved = []
  onlyEnrolled.forEach((s) => { (tByName.get(norm(s.name)) || []).forEach((t) => idMoved.push({ name: s.name, enrolledId: s.student_id, timetableId: t.student_id })) })
  const roster = basis === 'enrolled' ? enrolled : basis === 'timetable' ? timetables.map((t) => ({ student_id: t.student_id, ban: t.ban, num: t.num, name: t.name, gender: '' })) : []
  return { basis, basisReason, roster, onlyEnrolled, onlyTimetable, nameDiff, idMoved }
}

// ── 출석부용: '출결사항' 표 모양의 CSV ────────────────
const NOTES_HEADER = '__notes__'

/** 특기사항 → P열 비고 글자 (학적변동 사유·특수·순회·위탁·파스) */
export function remarkFromNotes(notes) {
  const parts = []
  const add = (t) => { if (t && !parts.includes(t)) parts.push(t) }
  notes.filter((n) => n.kind === '학적변동').forEach((n) => add(n.sub_type || '학적변동'))
  if (notes.some((n) => n.kind === '특수')) add('특수')
  if (notes.some((n) => n.kind === '순회')) add('순회')
  if (notes.some((n) => n.kind === '위탁')) add('위탁')
  if (notes.some((n) => n.kind === '파스')) add('파스')
  return parts.join(', ')
}

/**
 * 명단 + 시간표 + 특기사항 → 출결사항 탭 CSV 글자 (출석부 parseAttendanceData 가 그대로 읽음)
 *  열: A반 B번호 C이름 D성별 E학적날짜 F~O 선택 P비고 Q~AE 요일별 정기출결 AG학번 AH이름 AI~ 시간표(3칸씩) + 끝에 특기사항 JSON
 */
export function buildAttendanceCsv(roster, timetables, notes) {
  const tMap = new Map(timetables.map((s) => [s.student_id, s]))
  const nMap = new Map()
  notes.forEach((n) => { (nMap.get(n.student_id) || nMap.set(n.student_id, []).get(n.student_id)).push(n) })
  // 명단에 없지만 학적변동(나감) 특기사항이 있는 학생도 넣음 (나가기 전 출결 기록용)
  const all = [...roster]
  const inRoster = new Set(roster.map((s) => s.student_id))
  nMap.forEach((list, id) => {
    if (inRoster.has(id) || !list.some((n) => n.kind === '학적변동')) return
    const t = tMap.get(id)
    all.push({ student_id: id, ban: Number(id.slice(1, 3)), num: Number(id.slice(3, 5)), name: t?.name || list[0].student_name || '', gender: '' })
  })

  const SLOT_START = 34
  const slotKeys = []
  DAYS.forEach((d) => { for (let p = 1; p <= MAX_PERIOD; p++) slotKeys.push(`${d}${p}`) })
  const width = SLOT_START + slotKeys.length * 3 + 1
  const notesCol = width - 1
  const h0 = Array(width).fill('')
  const h1 = Array(width).fill('')
  const h2 = Array(width).fill('')
  ;['반', '번호', '이름', '성별', '학적날짜'].forEach((v, i) => { h2[i] = v })
  h2[15] = '비고'
  h2[32] = '학번2'
  h2[33] = '이름2'
  slotKeys.forEach((k, i) => { h2[SLOT_START + i * 3] = k; h2[SLOT_START + i * 3 + 1] = k; h2[SLOT_START + i * 3 + 2] = k })
  h2[notesCol] = NOTES_HEADER
  const lines = [h0, h1, h2]

  all.sort((a, b) => a.student_id.localeCompare(b.student_id)).forEach((st) => {
    const row = Array(width).fill('')
    const list = nMap.get(st.student_id) || []
    row[0] = String(st.ban)
    row[1] = String(st.num)
    row[2] = st.name || ''
    row[3] = st.gender || ''
    const change = list.filter((n) => n.kind === '학적변동' && n.start_date).sort((a, b) => b.start_date.localeCompare(a.start_date))[0]
    row[4] = change ? change.start_date : ''
    row[15] = remarkFromNotes(list)
    // 요일별 정기출결 (기간은 출석부가 특기사항 JSON 으로 날짜마다 다시 확인)
    list.filter((n) => n.kind === '정기출결').forEach((n) => {
      String(n.weekdays || '').split(/[,\s·/]+/).filter((d) => DAYS.includes(d)).forEach((d) => {
        const base = 16 + DAYS.indexOf(d) * 3
        row[base] = n.sub_type || '미인정'
        row[base + 1] = n.time_text || '결석'
        row[base + 2] = n.lunch || ''
      })
    })
    row[32] = st.student_id
    row[33] = st.name || ''
    const t = tMap.get(st.student_id)
    slotKeys.forEach((k, i) => {
      const x = t?.slots?.[k]
      if (!x) return
      row[SLOT_START + i * 3] = x.s || ''
      row[SLOT_START + i * 3 + 1] = x.t || ''
      row[SLOT_START + i * 3 + 2] = x.r || ''
    })
    row[notesCol] = list.length ? JSON.stringify(list.map((n) => ({
      kind: n.kind, sub_type: n.sub_type || '', start_date: n.start_date || '', end_date: n.end_date || '',
      weekdays: n.weekdays || '', time_text: n.time_text || '', lunch: n.lunch || '', memo: n.memo || '',
    }))) : '[]'
    lines.push(row)
  })
  const esc = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return lines.map((r) => r.map(esc).join(',')).join('\n')
}

/**
 * 출석부가 부름: Supabase 명단·시간표·특기사항 → 출결사항 CSV (구글 시트 '출결사항' 탭은 읽지 않음)
 *  · 그 학년도 시간표가 아직 없으면 재학생 명단 + 특기사항만으로 (이동수업 칸은 빈 채)
 */
export async function fetchRollbookAttendanceCsv(secretToken = null, year = null) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const data = await rpc('rollbook_get_roster', { p_year: year == null ? null : Number(year), p_secret_token: secretToken || null })
  const timetables = data?.timetables || []
  const notes = data?.notes || []
  const firstId = timetables[0]?.student_id || notes[0]?.student_id || '3'
  const grade = Number(String(firstId).slice(0, 1)) || 3
  let enrolled = []
  try { enrolled = await fetchEnrolledRoster(grade) } catch (e) { console.warn('재학생 명단 조회 실패 → 시간표 기준:', e) }
  const { roster } = reconcileRoster(enrolled, timetables)
  return buildAttendanceCsv(roster, timetables, notes)
}
