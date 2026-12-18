// 모의등급컷 양식 (테두리·입력 칸 표시가 있는 xlsx)
//  · 구조(월별 묶음, 한 묶음 15줄): 「3월」 줄 → 과목 줄 → 구분 줄(등급/작년컷/원점수/표준점수/백분위)
//    → 평균 → 표준편차 → 최고점 → 1~8등급 컷
//  · 가채점 등급 계산(kcueSheetFilesApi.parseAllMonthCutoffs)은 구분 줄의 '원점수' 열에서 1~8등급 컷을 읽음
//  · 2028학년도부터: 국어·수학 선택과목 없음, 탐구는 통합사회·통합과학 1과목씩
//  · 영어·한국사는 절대평가라 표를 받지 않음 (등급 기준은 코드에 내장)

export const DEFAULT_CUTOFF_MONTHS = [3, 5, 6, 7, 9, 10, 11]
const BLOCK_ROWS = 15
const ROW_LABELS = ['평균', '표준편차', '최고점', 1, 2, 3, 4, 5, 6, 7, 8]
const TYPE_ROW = ['등급', '작년컷', '원점수', '표준점수', '백분위']

// 2028학년도~ 과목 묶음: [시작 열, 영역 이름, 과목 이름(영역 오른쪽 칸, 없으면 '')]
export const NEW_CUTOFF_AREAS = [
  { col: 0, area: '국어', subject: '' },          // A:E
  { col: 6, area: '수학', subject: '' },          // G:K
  { col: 12, area: '사회탐구', subject: '통합사회' }, // M:Q
  { col: 18, area: '과학탐구', subject: '통합과학' }, // S:W
]

/** 2028학년도~ 빈 등급컷 표 (행 배열) */
export function buildNewCutoffTemplate(months = DEFAULT_CUTOFF_MONTHS) {
  const width = 23
  const aoa = []
  months.forEach((m, bi) => {
    const r0 = bi * BLOCK_ROWS
    for (let i = 0; i < BLOCK_ROWS; i++) aoa[r0 + i] = Array(width).fill('')
    aoa[r0][0] = `${m}월`
    for (const a of NEW_CUTOFF_AREAS) {
      aoa[r0 + 1][a.col] = a.area
      if (a.subject) aoa[r0 + 1][a.col + 1] = a.subject
      TYPE_ROW.forEach((t, k) => { aoa[r0 + 2][a.col + k] = t })
      ROW_LABELS.forEach((l, k) => { aoa[r0 + 3 + k][a.col] = l })
    }
  })
  return aoa
}

/** 등급컷 행 배열에서 달 목록 */
export function cutoffMonthsOf(aoa) {
  const out = []
  for (const row of aoa || []) {
    const t = String(row?.[0] ?? '').trim()
    const m = t.match(/^(\d{1,2})\s*월/)
    if (m && !out.includes(Number(m[1]))) out.push(Number(m[1]))
  }
  return out.sort((a, b) => a - b)
}

/**
 * 묶음 영역 찾기: 「N월」 줄 아래 과목 줄·구분 줄에 글자가 있는 열들을 이어 붙여 하나의 표로 봄
 * @returns {{ monthRow: number, r0: number, r1: number, c0: number, c1: number }[]}
 */
export function cutoffRegions(aoa) {
  const regions = []
  for (let r = 0; r < aoa.length; r++) {
    if (!/^\s*\d{1,2}\s*월/.test(String(aoa[r]?.[0] ?? ''))) continue
    const sub = aoa[r + 1] || []
    const typ = aoa[r + 2] || []
    const w = Math.max(sub.length, typ.length)
    let start = -1
    for (let c = 0; c <= w; c++) {
      const filled = c < w && (String(sub[c] ?? '').trim() !== '' || String(typ[c] ?? '').trim() !== '')
      if (filled && start < 0) start = c
      if (!filled && start >= 0) {
        regions.push({ monthRow: r, r0: r + 1, r1: r + 13, c0: start, c1: c - 1 })
        start = -1
      }
    }
  }
  return regions
}

const enc = (r, c) => {
  let s = ''
  let n = c + 1
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) }
  return `${s}${r + 1}`
}

/**
 * 테두리·색이 있는 등급컷 xlsx 내려받기
 * @param {any[][]} aoa 행 배열
 * @param {{ fileName: string, sheetName?: string, markInput?: boolean, guide?: string[] }} opt
 *   markInput: 입력할 칸(평균~8등급 × 작년컷~백분위)을 연한 노랑으로
 */
export async function downloadStyledCutoff(aoa, opt) {
  const mod = await import('xlsx-js-style')
  const XS = mod.default || mod
  const rows = aoa.map((r) => (Array.isArray(r) ? r.slice() : []))
  const regions = cutoffRegions(rows)
  // 표 안 빈 칸도 셀로 만들어야 테두리가 그려짐
  for (const g of regions) for (let r = g.r0; r <= g.r1; r++) {
    if (!rows[r]) rows[r] = []
    for (let c = g.c0; c <= g.c1; c++) if (rows[r][c] === undefined || rows[r][c] === null) rows[r][c] = ''
  }
  const ws = XS.utils.aoa_to_sheet(rows)
  const thin = { style: 'thin', color: { rgb: '000000' } }
  const border = { top: thin, bottom: thin, left: thin, right: thin }
  const center = { horizontal: 'center', vertical: 'center' }
  const font = { name: '맑은 고딕', sz: 10 }
  const setStyle = (r, c, s) => {
    const a = enc(r, c)
    if (!ws[a]) ws[a] = { t: 's', v: '' }
    ws[a].s = { ...(ws[a].s || {}), ...s }
  }
  for (const g of regions) {
    setStyle(g.monthRow, 0, { font: { ...font, bold: true, sz: 11 } })
    for (let r = g.r0; r <= g.r1; r++) {
      for (let c = g.c0; c <= g.c1; c++) {
        const head = r <= g.r0 + 1
        const labelCol = c === g.c0 && !head
        const input = opt.markInput && !head && !labelCol
        setStyle(r, c, {
          border, alignment: center,
          font: { ...font, bold: head || labelCol },
          ...(head ? { fill: { patternType: 'solid', fgColor: { rgb: 'E2E8F0' } } } : {}),
          ...(labelCol ? { fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } } } : {}),
          ...(input ? { fill: { patternType: 'solid', fgColor: { rgb: 'FEF9C3' } } } : {}),
        })
      }
    }
  }
  const maxC = Math.max(0, ...rows.map((r) => r.length))
  ws['!cols'] = Array.from({ length: maxC }, () => ({ wch: 10 }))
  const wb = XS.utils.book_new()
  XS.utils.book_append_sheet(wb, ws, (opt.sheetName || '모의등급컷').slice(0, 31))
  if (opt.guide?.length) {
    const gs = XS.utils.aoa_to_sheet(opt.guide.map((t) => [t]))
    gs['!cols'] = [{ wch: 110 }]
    XS.utils.book_append_sheet(wb, gs, '작성 안내')
  }
  XS.writeFile(wb, opt.fileName)
}

export const CUTOFF_GUIDE_NEW = [
  '■ 모의등급컷 작성 안내 (2028학년도~ : 국어·수학 선택과목 없음, 탐구 통합사회·통합과학)',
  '',
  '1. 달마다 표가 한 묶음입니다(15줄). 「3월」처럼 달 이름은 A열에 그대로 두세요. 필요 없는 달 묶음은 비워 두거나 지워도 됩니다.',
  '2. 노란 칸에만 입력합니다. 예) 국어 3월: B4:E14 (평균·표준편차·최고점, 1~8등급 컷)',
  '   - 작년컷: 참고용 (계산에 쓰지 않음)',
  '   - 원점수: 가채점 등급 계산에 쓰는 컷 (1등급 줄 = 1등급이 되는 최저 원점수)',
  '   - 표준점수·백분위: 참고용',
  '3. 탐구는 사회·과학 각 1과목입니다. 과목 이름(통합사회·통합과학)은 학생 성적 자료의 과목 이름과 같아야 합니다.',
  '4. 영어·한국사는 절대평가라 표가 없습니다. 영어 90·80·70…, 한국사 40·35·30… 기준이 시스템에 들어 있습니다.',
  '5. 표의 줄·열 위치를 바꾸지 마세요. 다 채운 뒤 관리자 환경설정 → [xlsx 올리기]로 올립니다.',
]
export const CUTOFF_GUIDE_OLD = [
  '■ 모의등급컷 (지금 등록된 내용)',
  '',
  '· 달마다 한 묶음(15줄): 「N월」 줄 → 과목 줄 → 구분 줄 → 평균·표준편차·최고점 → 1~8등급 컷',
  '· 가채점 등급 계산은 구분 줄이 「원점수」인 열의 1~8등급 컷을 씁니다. 작년컷·표준점수·백분위는 참고용입니다.',
  '· 영어·한국사는 절대평가라 표가 필요 없습니다 (기준 내장).',
  '· 표의 줄·열 위치를 바꾸지 말고 고친 뒤 다시 올리세요.',
]
