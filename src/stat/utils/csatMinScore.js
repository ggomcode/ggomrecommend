/**
 * 수시 수능최저학력기준 판정기
 *
 * 원칙: 확실히 판정할 수 있을 때만 충족/미달을 낸다.
 *  - 문장을 해석하지 못하거나(예: '합산 10등급 이내'처럼 영역 수가 없음),
 *  - 계열·학과·선택과목에 따라 기준이 갈리는데 학생 정보로 정할 수 없으면
 *  → 'unknown'(확인 필요)으로 돌려 충족률 분모에서 뺀다. (예전처럼 자동 '충족' 처리하지 않음)
 *
 * 반환 status: 'none'(최저 없음) | 'pass' | 'fail' | 'unknown'
 */

const PREFIX_RE = /^\s*\*?\s*수능\s*최저(?:학력)?\s*(?:기준)?\s*[:：]?\s*/
const NONE_RE = /^(?:-|없음|해당\s*없음|미적용|미반영|최저\s*없음|x|X)?$/

function cleanText(raw) {
  return String(raw || '').replace(/\s+/g, ' ').replace(PREFIX_RE, '').trim()
}

const NUM_WORD = { '한': 1, '두': 2, '세': 3, '네': 4 }
const toNum = s => NUM_WORD[s] || Number(s)

/** 문장에서 (영역 수 n, 등급 합 s) 쌍을 모두 찾는다 */
function findSumRules(t) {
  const pairs = []
  const reA = /([1-4]|두|세|네)\s*개\s*(?:의)?\s*(?:영역|과목)?\s*(?:의)?\s*(?:등급)?\s*(?:의)?\s*(?:합산|합)\s*(?:이|은)?\s*([0-9]{1,2})(?![0-9])/g
  const reB = /(?:^|[^0-9개])([1-4])\s*합\s*([0-9]{1,2})(?![0-9])/g
  let m
  while ((m = reA.exec(t))) pairs.push({ n: toNum(m[1]), sum: Number(m[2]) })
  while ((m = reB.exec(t))) pairs.push({ n: Number(m[1]), sum: Number(m[2]) })
  const uniq = []
  for (const p of pairs) {
    if (p.n < 1 || p.n > 4 || p.sum < p.n || p.sum > 36) continue
    if (!uniq.some(u => u.n === p.n && u.sum === p.sum)) uniq.push(p)
  }
  return uniq
}

/** 'N개 영역 (각) M등급 이내' — 상위 N개 영역이 각각 M등급 이내 */
function findEachRule(t) {
  const m = t.match(/([1-4]|두|세)\s*개\s*(?:영역|과목)?\s*(?:각\s*)?(?:등급\s*)?([1-9])\s*(?:등급)?\s*이내/)
  return m ? { n: toNum(m[1]), max: Number(m[2]) } : null
}

function isScienceSubject(name) { return /물리|화학|생명|지구|과학/.test(String(name || '')) }
function isCareerSubject(name) { return /직업|농업|공업|상업|수산|해운|가사|인간\s*발달|정보\s*처리/.test(String(name || '')) }

const num = v => {
  const n = Number(v)
  return v === null || v === undefined || String(v).trim() === '' || isNaN(n) || n <= 0 ? null : n
}

/**
 * 기준 문장 해석 (학생과 무관한 구조만)
 */
export function parseMinScoreRule(rawText) {
  const t = cleanText(rawText)
  if (NONE_RE.test(t)) return { kind: 'none', text: t }

  // 계열별로 기준이 둘 이상 나뉘는 형태, ①② 분기, 특정 과목군 '가운데' 선택 → 자동 판정 불가
  if (/①|②/.test(t)) return { kind: 'unknown', text: t, reason: '선택과목별로 기준이 나뉨' }
  if (/가운데/.test(t)) {
    return { kind: 'unknown', text: t, reason: '계열별 기준이 따로 있음' }
  }

  const sums = findSumRules(t)
  if (sums.length > 1) return { kind: 'unknown', text: t, reason: '모집단위별 기준이 여러 개' }
  const each = sums.length === 0 ? findEachRule(t) : null
  if (sums.length === 0 && !each) {
    // 숫자·등급 표현이 아예 없으면 최저 없음으로 본다 (예: '한국사 응시 필수'만 있는 경우는 판정 불가)
    if (!/[0-9]/.test(t) && !/등급|합/.test(t)) return { kind: 'none', text: t }
    if (/없음|미적용/.test(t) && !/합|이내/.test(t)) return { kind: 'none', text: t }
    return { kind: 'unknown', text: t, reason: '기준 문장을 해석하지 못함' }
  }

  // 반영 영역: 탐구가 언급되지 않고 국·수·영만 나열되면 탐구 제외
  const mentionsTam = /탐/.test(t)
  const mentionsKME = /국어|수학|영어|국\s*,|수\s*,|영\s*,/.test(t)
  const pool = { kor: true, math: true, eng: true, inq: mentionsTam || !mentionsKME }
  // 과탐만 반영 ('과탐(상위 1과목) 영역 중', '과학탐구(1과목) 영역 중')
  const scienceOnly = /(과탐|과학탐구)\s*(?:\([^)]*\))?\s*(?:영역\s*)?중/.test(t) && !/사회|사탐|사\/과|과\/사/.test(t)

  // 필수 포함 영역
  const required = []
  const conditionalRequired = []
  const reqRe = /(국어|수학|영어|과학탐구|과탐)\s*(?:\([^)]*\))?\s*(?:[12]\s*개\s*)?(?:영역|과목)?\s*(?:은|는|을|를)?\s*(?:필수\s*)?(?:포함|필수\s*반영|필수\s*포함)/g
  let m
  while ((m = reqRe.exec(t))) {
    const key = { '국어': 'kor', '수학': 'math', '영어': 'eng', '과학탐구': 'sci', '과탐': 'sci' }[m[1]]
    const before = t.slice(Math.max(0, m.index - 25), m.index)
    const after = t.slice(m.index, m.index + m[0].length + 12)
    if (/미반영/.test(after)) continue
    if (/계열|계\s*모집단위|모집단위는|학과는|학부는|지원자/.test(before)) conditionalRequired.push(key)
    else if (!required.includes(key)) required.push(key)
  }
  // '수학과 과학탐구(1과목) 2개 영역은 필수 반영'
  if (/수학과\s*과학탐구[^※]*필수\s*반영/.test(t)) {
    if (!required.includes('math')) required.push('math')
    if (!required.includes('sci')) required.push('sci')
  }

  // 탐구 반영 방식
  const avgMode = /(2|두)\s*개?\s*과목\s*(?:의)?\s*(?:등급)?\s*평균|등급\s*평균|평균\s*등급|2과목\s*평균/.test(t)
  const truncate = avgMode && /(버림|절사)/.test(t) && !/(버림\s*없이|절사하지\s*않|버리지\s*않)/.test(t)
  const avgOrBestScience = avgMode && /과탐\s*상위\s*1\s*개?\s*과목\s*등급\s*중\s*우수/.test(t)

  // 한국사
  const histM = t.match(/한국사\s*(?:영역\s*)?(?:등급\s*)?([1-9])\s*(?:등급)?\s*(?:이내)?/)
  const histMax = histM ? Number(histM[1]) : null

  // 영어 1·2등급 통합
  const engMerge12 = /영어[^.※]{0,12}1\s*[,·]\s*2\s*등급/.test(t)

  // 수학 미적분/기하 가산(감산/상향) k등급
  const mathBonusM = t.match(/(미적분|기하)[^※]{0,60}?([1-3])\s*등급\s*(?:을\s*)?(?:감산|상향)/)
  const mathBonus = mathBonusM ? Number(mathBonusM[2]) : 0
  const mathBonusOnlyInPicked = mathBonus > 0 && /(포함될|반영될)\s*경우/.test(t)
  const mathBonusConditional = mathBonus > 0 && /(지원자|제외|모집단위)/.test(t)

  // 과탐 응시자 완화 (예: '과학탐구 1과목 이상 응시자는 … 1등급 하향 적용')
  const sciEaseM = t.match(/과학탐구\s*1\s*과목\s*이상\s*응시자[^※]{0,30}?([1-2])\s*등급\s*하향/)
  const sciEase = sciEaseM ? Number(sciEaseM[1]) : 0

  return {
    kind: 'rule',
    text: t,
    sum: sums[0] || null,
    each,
    pool,
    scienceOnly,
    required,
    conditionalRequired,
    avgMode,
    truncate,
    avgOrBestScience,
    histMax,
    engMerge12,
    mathBonus,
    mathBonusOnlyInPicked,
    mathBonusConditional,
    sciEase
  }
}

/** 학생 성적에서 영역별 등급 후보를 만든다 (opts: 변형 조건) */
function buildAreas(rule, st, opts) {
  const kor = num(st.korGrade)
  let math = num(st.mathGrade)
  let eng = num(st.engGrade)
  const inqs = [
    { g: num(st.inq1Grade), name: st.inquiry1 || st.inq1Subject || st.inq1Name || '' },
    { g: num(st.inq2Grade), name: st.inquiry2 || st.inq2Subject || st.inq2Name || '' }
  ].filter(x => x.g !== null && !isCareerSubject(x.name))

  if (eng !== null && rule.engMerge12 && eng <= 2) eng = 1
  const mathBonusOn = opts.mathBonus && rule.mathBonus > 0
  if (math !== null && mathBonusOn) math = Math.max(1, math - rule.mathBonus)

  let inq = null
  let inqLabel = '탐'
  const sciPool = inqs.filter(x => isScienceSubject(x.name))
  const usable = rule.scienceOnly ? sciPool : inqs
  if (rule.avgMode && !rule.scienceOnly) {
    if (inqs.length >= 2) {
      let avg = (inqs[0].g + inqs[1].g) / 2
      if (rule.truncate) avg = Math.floor(avg)
      inq = avg
      inqLabel = '탐평'
      if (rule.avgOrBestScience && opts.bestScience && sciPool.length) {
        const best = Math.min(...sciPool.map(x => x.g))
        if (best < inq) { inq = best; inqLabel = '과탐' }
      }
    }
  } else if (usable.length) {
    inq = Math.min(...usable.map(x => x.g))
    inqLabel = rule.scienceOnly ? '과탐' : '탐'
  }

  const areas = []
  if (rule.pool.kor && kor !== null) areas.push({ key: 'kor', name: '국', grade: kor })
  if (rule.pool.math && math !== null) areas.push({ key: 'math', name: mathBonusOn ? '수*' : '수', grade: math })
  if (rule.pool.eng && eng !== null) areas.push({ key: 'eng', name: '영', grade: eng })
  if (rule.pool.inq && inq !== null) areas.push({ key: 'inq', name: inqLabel, grade: inq, isScience: inqLabel === '과탐' || (usable.length > 0 && usable.every(x => isScienceSubject(x.name))) })
  return areas
}

/** 필수 영역을 포함하면서 등급이 가장 좋은 n개 선택 */
function pickBest(areas, n, required) {
  const reqKeys = required.map(k => (k === 'sci' ? 'inq' : k))
  const must = []
  for (const k of reqKeys) {
    const a = areas.find(x => x.key === k)
    if (!a) return null
    if (!must.includes(a)) must.push(a)
  }
  const rest = areas.filter(a => !must.includes(a)).sort((a, b) => a.grade - b.grade)
  const picked = [...must, ...rest].slice(0, Math.max(n, must.length))
  return picked.length >= n ? picked : null
}

function evaluateOnce(rule, st, opts) {
  // 한국사
  if (rule.histMax !== null) {
    const h = num(st.histGrade)
    if (h === null) return { status: 'unknown', summary: '한국사 등급 없음' }
    if (h > rule.histMax) return { status: 'fail', summary: `한국사 ${h}등급 (요구 ${rule.histMax}등급 이내)`, failReason: '한국사 등급 미달' }
  }
  const required = [...rule.required, ...(opts.conditionalRequired ? rule.conditionalRequired : [])]
  if (required.includes('sci')) {
    // 과탐 필수: 탐구 과목명이 없으면 판정 불가
    const names = [st.inquiry1, st.inquiry2, st.inq1Subject, st.inq2Subject].filter(Boolean)
    if (!names.length) return { status: 'unknown', summary: '탐구 과목명 없음(과탐 필수 기준)' }
    if (!names.some(isScienceSubject)) return { status: 'fail', summary: '과학탐구 미응시 (과탐 필수)', failReason: '필수 영역 미응시' }
  }
  const areas = buildAreas(rule, st, opts)
  if (required.includes('sci')) {
    const inqArea = areas.find(a => a.key === 'inq')
    if (inqArea && !inqArea.isScience) {
      // 탐구 대표 등급이 과탐이 아닐 수 있으면 과탐 최고 등급으로 대체
      const sci = [
        { g: num(st.inq1Grade), name: st.inquiry1 || st.inq1Subject || '' },
        { g: num(st.inq2Grade), name: st.inquiry2 || st.inq2Subject || '' }
      ].filter(x => x.g !== null && isScienceSubject(x.name))
      if (!sci.length) return { status: 'fail', summary: '과학탐구 등급 없음', failReason: '필수 영역 미응시' }
      inqArea.grade = Math.min(...sci.map(x => x.g))
      inqArea.name = '과탐'
    }
  }
  if (rule.scienceOnly && !areas.some(a => a.key === 'inq')) {
    const names = [st.inquiry1, st.inquiry2, st.inq1Subject, st.inq2Subject].filter(Boolean)
    if (!names.length && (num(st.inq1Grade) !== null || num(st.inq2Grade) !== null)) {
      return { status: 'unknown', summary: '탐구 과목명 없음(과탐 반영 기준)' }
    }
  }

  if (rule.sum) {
    const { n } = rule.sum
    const target = rule.sum.sum + (opts.sciEase ? rule.sciEase : 0)
    const picked = pickBest(areas, n, required)
    if (!picked) return { status: 'fail', summary: `반영 가능한 영역 부족 (${n}개 필요)`, failReason: '응시 영역 부족' }
    // '수학이 포함될 경우에 한하여' 감산: 수학이 뽑히지 않았으면 감산 없는 계산과 같다
    const actual = picked.reduce((s, a) => s + a.grade, 0)
    const actualRounded = Math.round(actual * 100) / 100
    const ok = actual <= target
    return {
      status: ok ? 'pass' : 'fail',
      actualSum: actualRounded,
      targetSum: target,
      isBorderline: actual === target,
      summary: `${picked.map(a => `${a.name}(${Math.round(a.grade * 100) / 100})`).join('+')} = ${actualRounded} (${n}합 ${target} 이내)`,
      failReason: ok ? '' : `${Math.round((actual - target) * 100) / 100}등급 초과`
    }
  }
  if (rule.each) {
    const { n, max } = rule.each
    const picked = pickBest(areas, n, required)
    if (!picked) return { status: 'fail', summary: `반영 가능한 영역 부족 (${n}개 필요)`, failReason: '응시 영역 부족' }
    const ok = picked.every(a => a.grade <= max)
    return {
      status: ok ? 'pass' : 'fail',
      summary: `${picked.map(a => `${a.name}(${a.grade})`).join(', ')} (${n}개 영역 각 ${max}등급 이내)`,
      failReason: ok ? '' : `${max}등급 초과 영역 있음`
    }
  }
  return { status: 'unknown', summary: '기준 해석 불가' }
}

/**
 * 판정: 학생 정보로 정할 수 없는 조건(학과별 필수 영역, 선택과목 감산 등)은 경우를 모두 계산해
 * 결과가 같으면 그 결과를, 다르면 'unknown'(확인 필요)을 낸다.
 */
export function evaluateCsatMinScore(rawText, student, appMeta = {}) {
  if (appMeta.hasMinScore === false && NONE_RE.test(cleanText(rawText))) {
    return { status: 'none', summary: '수능최저 없음' }
  }
  const rule = parseMinScoreRule(rawText)
  if (rule.kind === 'none') return { status: 'none', summary: '수능최저 없음' }
  if (rule.kind === 'unknown') return { status: 'unknown', summary: `확인 필요: ${rule.reason}`, rule }

  const st = student || {}
  const hasAny = ['korGrade', 'mathGrade', 'engGrade', 'inq1Grade', 'inq2Grade'].some(k => num(st[k]) !== null)
  if (!hasAny) return { status: 'unknown', summary: '수능 등급 없음', rule }

  // 학생 정보로 정해지는 조건은 고정, 모르는 조건만 두 경우로 나눈다
  const mathSubj = String(st.mathSubject || '')
  const mathKnown = mathSubj.trim() !== ''
  const takesCalcGeo = /미적|기하/.test(mathSubj)
  const inqNames = [st.inquiry1, st.inquiry2, st.inq1Subject, st.inq2Subject].filter(Boolean)
  const sciKnown = inqNames.length > 0
  const takesSci = inqNames.some(isScienceSubject)

  const mathBonusOpts = rule.mathBonus > 0
    ? (rule.mathBonusConditional ? [false, ...(mathKnown && !takesCalcGeo ? [] : [true])] : (mathKnown ? [takesCalcGeo] : [false, true]))
    : [false]
  const sciEaseOpts = rule.sciEase > 0 ? (sciKnown ? [takesSci] : [false, true]) : [false]
  const condReqOpts = rule.conditionalRequired.length ? [false, true] : [false]
  const bestSciOpts = rule.avgOrBestScience ? (sciKnown ? [takesSci] : [false, true]) : [false]

  const results = []
  for (const mathBonus of mathBonusOpts) {
    for (const sciEase of sciEaseOpts) {
      for (const conditionalRequired of condReqOpts) {
        for (const bestScience of bestSciOpts) {
          results.push(evaluateOnce(rule, st, { mathBonus, sciEase, conditionalRequired, bestScience }))
        }
      }
    }
  }
  const statuses = new Set(results.map(r => r.status))
  if (statuses.size === 1) {
    const r = results[0]
    return { ...r, rule }
  }
  // 경우에 따라 결과가 갈림 → 확인 필요 (가장 유리한 경우의 계산식을 참고로 보여줌)
  const best = results.find(r => r.status === 'pass') || results[0]
  return {
    status: 'unknown',
    summary: `확인 필요(학과·선택과목에 따라 다름): ${best.summary}`,
    rule
  }
}
