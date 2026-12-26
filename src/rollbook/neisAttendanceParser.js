// NEIS '학교생활기록부 출결상황' 학급 파일(XLS 저장) 읽기
//  NEIS: 학교생활기록부 > 학생부 항목별 조회 > 학급 선택 > 조회 > 출결상황 > 출결상황 > 저장 > XLS
//  · 쪽마다 머리글(번호·성명·학년·수업일수·결석·지각·조퇴·결과·특기사항 + 질병·미인정·기타)이 되풀이됨
//  · 한 학생 = 학년마다 한 줄 (번호·성명은 첫 줄에만, 쪽이 바뀌면 다시 적힘)
//  · 칸이 병합돼 있어 열 위치는 머리글 글자로 찾음
//  · 출석인정 칸은 없음 (생활기록부 출결상황은 질병·미인정·기타만 셈)

const squash = (v) => String(v ?? '').replace(/\s+/g, '')
const toInt = (v) => {
  const s = String(v ?? '').replace(/[^0-9-]/g, '')
  return s === '' ? null : Number(s)
}
const GROUPS = [
  { key: 'absent', label: '결석' },
  { key: 'late', label: '지각' },
  { key: 'early', label: '조퇴' },
  { key: 'skip', label: '결과' },
]
const SUBS = [
  { key: 'ill', label: '질병' },
  { key: 'unrec', label: '미인정' },
  { key: 'etc', label: '기타' },
]

/** 머리글 두 줄(위: 번호·성명…, 아래: 질병·미인정·기타)에서 열 위치 */
function mapColumns(top, sub) {
  const t = top.map(squash)
  const s = (sub || []).map(squash)
  const find = (label) => t.findIndex((x) => x === label)
  const col = {
    no: find('번호'), name: find('성명'), grade: find('학년'), days: find('수업일수'),
    note: t.findIndex((x) => x.startsWith('특기사항')),
  }
  const starts = GROUPS.map((g) => ({ ...g, at: find(g.label) }))
  if ([col.no, col.name, col.grade, col.days].some((i) => i < 0) || starts.some((g) => g.at < 0)) return null
  const bounds = [...starts.map((g) => g.at), col.note >= 0 ? col.note : t.length].sort((a, b) => a - b)
  for (const g of starts) {
    const end = bounds.find((b) => b > g.at) ?? t.length
    for (const sb of SUBS) {
      let at = -1
      for (let c = g.at; c < end; c++) if (s[c] === sb.label) { at = c; break }
      col[`${g.key}_${sb.key}`] = at
    }
  }
  return col
}

/**
 * @param {any[][]} aoa 시트 행 배열 (값은 글자)
 * @returns {{ asOf: string|null, curGrade: number|null, classNo: number|null, rows: object[], students: number, warnings: string[] }}
 */
export function parseNeisAttendanceAoa(aoa) {
  const warnings = []
  let asOf = null
  let curGrade = null
  let classNo = null
  // 기준일 (예: 2026.12.21.) · 학급 (예: 3학년 1반) — 앞쪽 몇 줄에서
  for (const row of aoa.slice(0, 12)) {
    for (const v of row || []) {
      const s = String(v ?? '').trim()
      const d = s.match(/^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?$/)
      if (d && !asOf) asOf = `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`
      const c = squash(s).match(/^(\d)학년(\d{1,2})반$/)
      if (c && !classNo) { curGrade = Number(c[1]); classNo = Number(c[2]) }
    }
  }

  const rows = []
  let col = null
  let curNo = null
  let curName = ''
  // 다른 항목(예: '학년 이력')을 저장한 파일이면 바로 알림
  const firstHeader = aoa.find((r) => (r || []).some((v) => squash(v) === '번호') && (r || []).some((v) => squash(v) === '성명'))
  if (firstHeader && !firstHeader.some((v) => squash(v) === '수업일수')) {
    const other = firstHeader.map(squash).filter((x) => x && x !== '번호' && x !== '성명').join('·')
    return { asOf, curGrade, classNo, rows: [], students: 0, wrongReport: other || '알 수 없음',
      warnings: [`출결상황 파일이 아닙니다 (이 파일의 항목: ${other || '알 수 없음'}). NEIS에서 '출결상황' 항목을 골라 다시 저장하세요.`] }
  }
  for (let i = 0; i < aoa.length; i++) {
    const r = aoa[i] || []
    if (r.some((v) => squash(v) === '번호') && r.some((v) => squash(v) === '성명')) {
      col = mapColumns(r, aoa[i + 1])
      if (!col) warnings.push(`${i + 1}행 머리글에서 필요한 칸을 찾지 못했습니다.`)
      i++   // 아래 머리글 줄(질병·미인정·기타) 건너뜀
      continue
    }
    if (!col) continue
    const g = toInt(r[col.grade])
    if (!g || g < 1 || g > 3) continue
    const no = toInt(r[col.no])
    const nm = String(r[col.name] ?? '').trim()
    if (no) { curNo = no; curName = nm || curName }
    else if (nm) curName = nm
    if (!curNo) continue
    const row = { student_no: curNo, name: curName, grade: g, school_days: toInt(r[col.days]), note: String(r[col.note] ?? '').trim() }
    for (const gr of GROUPS) for (const sb of SUBS) {
      const at = col[`${gr.key}_${sb.key}`]
      row[`${gr.key}_${sb.key}`] = at >= 0 ? (toInt(r[at]) || 0) : 0
    }
    rows.push(row)
  }
  // 같은 학생·학년이 두 번 나오면 뒤 것을 씀
  const seen = new Map()
  rows.forEach((x) => seen.set(`${x.student_no}-${x.grade}`, x))
  const out = [...seen.values()].sort((a, b) => a.student_no - b.student_no || a.grade - b.grade)
  if (!classNo) warnings.push("파일에서 '○학년 ○반'을 찾지 못했습니다.")
  if (!asOf) warnings.push('파일 기준일(오른쪽 위 날짜)을 찾지 못했습니다.')
  return { asOf, curGrade, classNo, rows: out, students: new Set(out.map((x) => x.student_no)).size, warnings }
}

/** 기준일 → 학년도 (3월~ 그해, 1~2월은 전해) */
export function academicYearOf(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})/)
  if (!m) return null
  const y = Number(m[1]); const mo = Number(m[2])
  return mo >= 3 ? y : y - 1
}

/** 출결 합계 (출석인정은 애초에 없음) */
export function tallyOf(x) {
  if (!x) return null
  const sum = (k) => (x[`${k}_ill`] || 0) + (x[`${k}_unrec`] || 0) + (x[`${k}_etc`] || 0)
  const absence = sum('absent'); const late = sum('late'); const early = sum('early'); const skip = sum('skip')
  return { absence, late, early, skip, les: late + early + skip }
}
