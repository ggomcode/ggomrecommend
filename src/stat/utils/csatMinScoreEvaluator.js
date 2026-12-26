/**
 * csatMinScoreEvaluator.js
 *
 * 대교협 대입 원서접수 원자료(P열: 최저학력기준)의 다양한 수능최저 문장을 파싱하고,
 * 학생의 모의고사/수능 성적(국어, 수학, 영어, 탐구1, 탐구2, 한국사)과 대조하여
 * 최저학력기준 충족 여부를 판정하는 엔진입니다.
 *
 * 판정 결과의 needsCheck = true 는 '시스템이 확실히 판정할 수 없음(직접 확인 필요)'을 뜻합니다.
 *  · 기준이 여러 개(학과·선택과목별)인 문장, 학과별 예외가 걸린 조건, 과목명이 없어 과탐 조건을 못 본 경우 등
 */

// 한글 수사를 아라비아 숫자로 변환 헬퍼 (예: "두개" -> 2, "세개" -> 3)
function normalizeKoreanNumbers(str) {
  return str
    .replace(/한개/g, '1개')
    .replace(/두개/g, '2개')
    .replace(/세개/g, '3개')
    .replace(/네개/g, '4개')
}

// 모집단위 '계열' 칸 → 자연계열로 볼지
const NATURAL_FIELD = /자연|이과|이공|공학|의약|의학|약학|간호|보건/
export const isNaturalField = (field) => NATURAL_FIELD.test(String(field || ''))
const isHumanField = (field) => /인문|사회|문과/.test(String(field || ''))

// 탐구 과목 종류: 'SCI' 과탐, 'SOC' 사탐·기타, '' 모름
const inquiryKind = (name) => {
  const s = String(name || '').trim()
  if (!s) return ''
  return /물리|화학|생명|지구|과학/.test(s) ? 'SCI' : 'SOC'
}
const isMathCalcGeo = (name) => /미적|기하/.test(String(name || ''))
const isMathStats = (name) => /확률|확통/.test(String(name || ''))

// 조건 주변에 학과·단과대 목록이나 '제외·미반영·단,'이 있으면 '학과별 예외가 있는 조건'
const EXCEPTION_NEAR = /제외|미반영|단[,\s]|학과|학부|대학[,\s(]|모집단위\s*[:는은]/

// 학과 목록 "가학과, 나학과, 다학부" → ['가학과', …] / 모집단위 이름 비교 (공백·괄호 무시)
const splitUnits = (s) => String(s || '').split(/[,，、·ㆍ]/).map((x) => x.trim()).filter(Boolean)
const normUnit = (s) => String(s || '').replace(/\([^)]*\)|\s+/g, '').replace(/지원자$/, '')
const sameUnit = (a, b) => !!normUnit(a) && normUnit(a) === normUnit(b)

/** "[인문] … [자연] …" 처럼 계열별 기준이 한 문장에 있으면 학생 계열 부분만 남김 */
function pickBracketFieldSegment(text, field) {
  const tags = [...text.matchAll(/\[(인문|자연)\]/g)]
  if (!tags.some((t) => t[1] === '인문') || !tags.some((t) => t[1] === '자연')) return { text, ambiguous: false }
  const natural = isNaturalField(field)
  const want = natural ? '자연' : '인문'
  const i = tags.findIndex((t) => t[1] === want)
  let seg = text.slice(tags[i].index, tags[i + 1] ? tags[i + 1].index : text.length)
  // 마지막 계열 뒤에 붙은 공통 안내(*, ※ 로 시작)는 모든 계열에 해당
  const last = text.slice(tags[tags.length - 1].index)
  const noteAt = last.search(/[*※]/)
  if (i !== tags.length - 1 && noteAt > 0) seg += ' ' + last.slice(noteAt)
  return { text: text.slice(0, tags[0].index) + seg, ambiguous: !natural && !isHumanField(field) }
}

/** "국어, 수학, 탐구 중", "국, 수, 과탐 가운데" 같은 반영 영역 목록 → { keys:Set, scienceOnly } (없으면 null) */
function parseAreaList(text) {
  const t = text.replace(/대학수학능력시험|수능/g, ' ')
  const re = /중|가운데/g
  let m
  while ((m = re.exec(t))) {
    let seg = t.slice(Math.max(0, m.index - 100), m.index).split(/[:※*]|\d\)\s|\d\.\s/).pop()
    // "(미적분, 기하 중 택1)", "(2과목 중 상위 1과목)" 처럼 괄호 안의 '중'은 영역 목록이 아님
    if ((seg.match(/\(/g) || []).length > (seg.match(/\)/g) || []).length) continue
    // 영역 이름이 쉼표 등으로 이어진 목록만 ("국어 포함 … 2과목 중"처럼 흩어진 이름은 목록 아님)
    const AREA = '(?:국어|수학|영어|(?:사회|과학)?\\s*탐구|과탐|사탐|사탐\\/과탐|사\\/과탐|국|수|영|탐)'
    const list = new RegExp(`${AREA}(?:\\s*\\([^)]*\\))?\\s*[,·ㆍ]\\s*${AREA}`).exec(seg)
    if (!list) continue
    seg = seg.slice(list.index)
    const keys = new Set()
    if (/국어|(?:^|[\s,(·ㆍ])국(?=[\s,·ㆍ)])/.test(seg)) keys.add('KOR')
    if (/수학|(?:^|[\s,(·ㆍ])수(?=[\s,·ㆍ)(])/.test(seg)) keys.add('MATH')
    if (/영어|(?:^|[\s,(·ㆍ])영(?=[\s,·ㆍ)])/.test(seg)) keys.add('ENG')
    if (/탐구|과탐|사탐|(?:^|[\s,(·ㆍ])탐(?=[\s,·ㆍ)(])/.test(seg)) keys.add('INQ')
    if (keys.size >= 2) {
      const scienceOnly = /과학\s*탐구|과탐/.test(seg) && !/사회|사탐|사\s*[/·ㆍ]\s*과/.test(seg)
      return { keys, scienceOnly }
    }
  }
  return null
}

/** 계열 한정("자연계열은 …")·학과별 예외를 살펴 조건을 적용할지 정함 → null(적용 안 함) | { exceptions } */
function scopedCondition(text, re, field) {
  const m = re.exec(text)
  if (!m) return null
  const before = text.slice(Math.max(0, m.index - 25), m.index)
  if (/자연/.test(before) && !isNaturalField(field)) return null
  if (/인문/.test(before) && isNaturalField(field)) return null
  const around = text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 70)
  return { exceptions: EXCEPTION_NEAR.test(around) }
}

/**
 * 1. P열 수능최저기준 문자열 파싱 함수
 * @param {string} rawReq P열 원문 텍스트
 * @param {string} studentField 모집단위 계열('인문'|'자연'|'공학' 등, 옵션)
 * @param {{ dept?: string }} opts dept: 모집단위 이름 (학과 한정 조건을 가릴 때 씀, 옵션)
 * @returns {object|null} 구조화된 수능최저 규칙 객체 (최저가 없으면 null)
 */
export function parseCsatRequirement(rawReq, studentField = '공통', opts = {}) {
  const checkReasons = []
  const br = pickBracketFieldSegment(String(rawReq || '').replace(/[\r\n]+/g, ' '), studentField)
  if (br.ambiguous) checkReasons.push('계열별 기준이 따로 있는데 이 모집단위의 계열을 알 수 없음')

  let cleaned = br.text
    .replace(/^\s*\*\s*수능최저기준\s*:\s*/i, '')
    .replace(/\[공통\]|\[인문\]|\[자연\]/g, ' ')
    .replace(/영역등급/g, '영역 등급')
    .trim()

  if (!cleaned || cleaned === '-' || cleaned === '미적용' || /^(?:수능최저(?:학력)?기준\s*)?(?:없음|미적용|-)$/.test(cleaned)) {
    return null
  }

  cleaned = normalizeKoreanNumbers(cleaned)

  // 계열 구분이 불릿(∙ 인문계열 / ∙ 자연계열)으로 나뉜 복합 요강
  if (/∙\s*인문계열/.test(cleaned) && /∙\s*자연계열/.test(cleaned)) {
    const hum = (cleaned.match(/∙\s*인문계열.*?(?=∙\s*자연계열|$)/) || [''])[0]
    const nat = (cleaned.match(/∙\s*자연계열.*$/) || [''])[0]
    // "인문계열 기준 또는 자연계열 기준 중 하나를 충족" → 둘 중 하나만 맞으면 충족
    if (/중\s*하나/.test(cleaned.slice(0, cleaned.search(/∙\s*인문계열/)))) {
      const a = parseCsatRequirement(hum, '인문', opts)
      const b = parseCsatRequirement(nat, '자연', opts)
      if (a?.isValid && b?.isValid) {
        return {
          raw: cleaned, isValid: true, isEachRule: false, alternatives: [a, b],
          needCount: a.needCount, targetSum: a.targetSum, inquiryMode: a.inquiryMode,
          historyMaxGrade: a.historyMaxGrade, englishMaxGrade: a.englishMaxGrade,
          checkReasons: [], excepted: [],
          summary: `인문(${a.summary}) 또는 자연(${b.summary}) 기준 중 하나`
        }
      }
    }
    if (isNaturalField(studentField)) cleaned = nat || cleaned
    else {
      cleaned = hum || cleaned
      if (!isHumanField(studentField)) checkReasons.push('계열별 기준이 따로 있는데 이 모집단위의 계열을 알 수 없음')
    }
  }

  // 1) 한국사 기준 추출
  let historyMaxGrade = null
  let historyRequired = false
  const histMatch = cleaned.match(/한국사\s*([1-9])\s*등급\s*(?:이내)?/i) ||
                    cleaned.match(/\[한국사\s*([1-9])\s*등급\]/i) ||
                    cleaned.match(/한국사\s*등급\s*([1-9])\s*이내/i)
  if (histMatch) {
    historyMaxGrade = parseInt(histMatch[1], 10)
    historyRequired = true
  } else if (/한국사\s*(?:응시\s*필수|필수응시|응시|필수)/.test(cleaned)) {
    historyRequired = true
  }

  // 2) 영어 단독 기준 / 특례 추출
  let englishMaxGrade = null
  let englishBonus12 = false
  const engSoloMatch = cleaned.match(/영어\s*([1-9])\s*등급\s*이내/i)
  if (engSoloMatch) {
    englishMaxGrade = parseInt(engSoloMatch[1], 10)
  }
  if (/영어\s*(?:영역\s*)?[1,ㆍ\s]*2등급[은을]\s*(?:모두\s*|통합하여\s*)?1등급/i.test(cleaned)) {
    englishBonus12 = true
  }

  // 3) 수학 미적분/기하 가산 ("2등급을감산", "1등급 상향" 등). 일부 학과에만 해당하면 mathBonusScoped
  let mathBonus = 0
  let mathBonusScoped = false
  const mathBonusMatch = cleaned.match(/(?:미적분|기하)[^※]{0,60}?([1-2])\s*등급\s*(?:을|씩)?\s*(?:감산|상향)/)
  if (mathBonusMatch) {
    mathBonus = parseInt(mathBonusMatch[1], 10)
    const around = cleaned.slice(Math.max(0, mathBonusMatch.index - 80), mathBonusMatch.index + mathBonusMatch[0].length + 120)
    mathBonusScoped = /학과|학부|대학[,\s(]|지원자|계열\s*:|모집단위/.test(around)
    // "(…학과, …학과 지원자 제외)" 처럼 '빠지는 학과' 목록이면: 그 목록에 없는 학과는 가산 대상
    const exList = cleaned.slice(mathBonusMatch.index, mathBonusMatch.index + mathBonusMatch[0].length + 220)
      .match(/\(([^()]*?)(?:지원자\s*)?제외\)/)
    if (mathBonusScoped && exList) {
      const units = splitUnits(exList[1])
      if (opts.dept) {
        if (units.some((u) => sameUnit(u, opts.dept))) mathBonus = 0
        mathBonusScoped = false
      } else if (isNaturalField(studentField) && !/공학|자연|이과|의예|약학|간호|수학|물리|화학|생명|소프트|컴퓨터|전자|전기|기계/.test(exList[1])) {
        mathBonusScoped = false // 빠지는 학과가 모두 인문계열이고 학생은 자연계열
      }
    }
  }

  // 4) 탐구 반영 방식 판정
  let inquiryMode = 'TOP1' // 기본값: 상위 1과목
  if (/2개?\s*과목\s*(?:평균|모두|합)/i.test(cleaned) || /탐구\s*(?:영역)?\s*2과목/i.test(cleaned)) {
    if (/소수점\s*(?:이하\s*)?버림|소수점\s*절사/i.test(cleaned)) {
      inquiryMode = 'AVG2_FLOOR'
    } else {
      inquiryMode = 'AVG2' // 소수점 그대로 반영
    }
  } else if (/상위\s*1개?\s*과목|1과목|1개과목|1개\s*과목|상위\s*1/i.test(cleaned)) {
    inquiryMode = 'TOP1'
  }
  // 과탐 응시자는 '탐구 평균'과 '과탐 상위 1과목' 중 좋은 등급 (예: 성균관대)
  const sciAltTop1 = /과탐\s*상위\s*1\s*개?\s*과목[^.※]{0,10}?(?:등급)?\s*중\s*우수/.test(cleaned)

  // 5) 반영 영역 목록 ("국어, 수학, 탐구 중" → 영어는 합산 제외)
  const areaList = parseAreaList(cleaned)
  const allowedAreas = areaList ? [...areaList.keys] : null

  // 6) 과탐 조건: 과탐만 반영(scienceOnly) / 과탐 응시 필수(scienceTaken)
  const scienceOnly = /과학탐구만|과탐만|탐구\s*:\s*과학탐구/.test(cleaned) || !!areaList?.scienceOnly
  const sciTaken = scopedCondition(cleaned, /(?:과탐|과학탐구)\s*(?:1\s*과목\s*)?(?:이상\s*)?(?:필수\s*응시|응시\s*필수|필수)(?!\s*반영)/, studentField)

  // 7) 특정 영역 필수 포함 여부
  const korReq = scopedCondition(cleaned, /국어\s*(?:영역\s*)?(?:을\s*)?(?:필수\s*)?포함/, studentField)
  const mathReq = scopedCondition(cleaned, /수학\s*(?:영역\s*)?(?:을|를)?\s*(?:필수\s*)?(?:포함|필수\s*반영|필수)(?!\s*응시)/, studentField)
  const requireKorOrMath = /국어[,\s]*수학\s*중\s*1개\s*(?:과목|영역)\s*을?\s*포함/i.test(cleaned)
  // "과학탐구(1과목) 1개 영역은 필수 반영", "수학과 과학탐구(1과목) 2개 영역은 필수 반영"
  const mathInqBoth = /수학\s*과\s*(?:과학|사회)?\s*탐구[^.※]{0,25}필수\s*반영/.test(cleaned)
  const inqReq = mathInqBoth ? { exceptions: false }
    : scopedCondition(cleaned, /(?:과학|사회)?\s*탐구(?:\s*\([^)]*\))?\s*(?:1개\s*)?(?:영역은?\s*)?필수\s*반영/, studentField)

  // 8) 수학 선택과목 필수 (미적분·기하 중 택1 / 필수 응시). 확률과 통계가 함께 있으면 필수 아님
  let mathSubjectReq = null
  const msm = /(?:미적분|기하)\s*(?:[,·ㆍ/]|또는|중)\s*(?:미적분|기하)?[^※.]{0,12}?(?:중\s*택\s*1|필수\s*응시|응시\s*필수|필수)/.exec(cleaned)
  if (msm && !/확률/.test(cleaned.slice(Math.max(0, msm.index - 15), msm.index + msm[0].length))) {
    const before25 = cleaned.slice(Math.max(0, msm.index - 25), msm.index)
    if (!(/자연/.test(before25) && !isNaturalField(studentField))) {
      const before60 = cleaned.slice(Math.max(0, msm.index - 60), msm.index)
      mathSubjectReq = { exceptions: /학과|학부|대학[,\s(]|과는|과,/.test(before60) }
      // "수학과, 약학과, 의예과는 미적분 또는 기하 필수" → 모집단위를 알면 그 학과인지로 정함
      const unitList = before60.split(/[※.:)]/).pop().match(/^\s*(.+?)(?:는|은)\s*$/)
      if (mathSubjectReq.exceptions && unitList && opts.dept) {
        mathSubjectReq = splitUnits(unitList[1]).some((u) => sameUnit(u, opts.dept)) ? { exceptions: false } : null
      }
    }
  }

  // 9) 기준이 여러 개 (합 기준 숫자가 둘 이상, ①② 선택 기준) → 첫 기준으로 계산하되 직접 확인
  const sumValues = new Set([...cleaned.matchAll(/합[이은산\s]*(?:이\s*)?([0-9]{1,2})\s*(?:등급)?/g)].map((x) => x[1]))
  if (sumValues.size > 1 || /①[\s\S]*②/.test(cleaned)) {
    checkReasons.push('기준이 여러 개(학과·선택과목별)라 첫 기준으로만 계산함')
  }

  // 학과별 예외가 있는 조건 이름 (미충족일 때 이 조건을 빼면 충족되면 '직접 확인')
  const excepted = []
  if (sciTaken?.exceptions) excepted.push('scienceTaken')
  if (korReq?.exceptions) excepted.push('requireKorean')
  if (mathReq?.exceptions) excepted.push('requireMath')
  if (inqReq?.exceptions) excepted.push('requireInquiry')
  if (mathSubjectReq?.exceptions) excepted.push('mathSubjectReq')

  const common = {
    raw: cleaned,
    isValid: true,
    historyMaxGrade,
    historyRequired,
    englishMaxGrade,
    englishBonus12,
    mathBonus,
    mathBonusScoped,
    inquiryMode,
    sciAltTop1,
    allowedAreas,
    scienceOnly,
    requireScience: scienceOnly, // 같은 값 (다른 이름)
    scienceTaken: !!sciTaken,
    requireKorean: !!korReq,
    requireMath: !!mathReq || mathInqBoth,
    requireInquiry: !!inqReq,
    requireKorOrMath,
    mathSubjectReq: !!mathSubjectReq,
    excepted,
    checkReasons,
  }

  // 각 영역 등급 기준 (예: "3개 영역 각 3등급 이내")
  const eachMatch = cleaned.match(/([1-4])\s*개\s*(?:영역|과목)\s*각\s*([1-9])\s*등급\s*이내/)
  if (eachMatch) {
    return {
      ...common,
      isEachRule: true,
      needCount: parseInt(eachMatch[1], 10),
      eachAreaMaxGrade: parseInt(eachMatch[2], 10),
      summary: `${eachMatch[1]}개 영역 각 ${eachMatch[2]}등급 이내`
    }
  }

  // 반영 영역 수 및 등급합 추출
  let needCount = 2
  let targetSum = null

  // (1) "3합 12", "2합 7", "상위 등급 3합 9" 형태
  const simpleSumMatch = cleaned.match(/([1-4])\s*합\s*([0-9]{1,2})\s*(?:등급)?\s*(?:이내)?/)
  if (simpleSumMatch) {
    needCount = parseInt(simpleSumMatch[1], 10)
    targetSum = parseInt(simpleSumMatch[2], 10)
  }

  // (2) 종합 등급합 정규식:
  // "2개 영역 등급의 합이 8등급 이내", "2개 영역 등급 합 6 이내", "2개 등급 합 5", "3개 영역 등급의 합이 7 이내", "2개 영역 합 7등급"
  if (!targetSum) {
    const areaSumMatch = cleaned.match(/([1-4])\s*개\s*(?:영역|과목)?\s*(?:의)?\s*(?:등급)?\s*(?:의)?\s*합[이산\s]*([0-9]{1,2})\s*(?:등급)?\s*(?:이내)?/)
    if (areaSumMatch) {
      needCount = parseInt(areaSumMatch[1], 10)
      targetSum = parseInt(areaSumMatch[2], 10)
    }
  }

  // (3) "상위 [N]개 (영역|과목) ... 합 [M]"
  if (!targetSum) {
    const topAreaMatch = cleaned.match(/상위\s*([1-4])\s*개\s*(?:영역|과목)[^\d]*합[^\d]*([0-9]{1,2})/)
    if (topAreaMatch) {
      needCount = parseInt(topAreaMatch[1], 10)
      targetSum = parseInt(topAreaMatch[2], 10)
    }
  }

  // (4) "1개 영역 [M]등급 이내", "1개 영역 등급 [M]이내"
  if (!targetSum) {
    const singleMatch = cleaned.match(/([1-4])\s*개\s*영역\s*(?:등급)?\s*([1-9])\s*(?:등급)?\s*이내/)
    if (singleMatch) {
      needCount = parseInt(singleMatch[1], 10)
      targetSum = parseInt(singleMatch[2], 10)
    }
  }

  // (5) "우수 1개 영역 [M]등급 이내"
  if (!targetSum) {
    const bestSingleMatch = cleaned.match(/우수\s*1\s*개\s*영역\s*([1-9])\s*등급/)
    if (bestSingleMatch) {
      needCount = 1
      targetSum = parseInt(bestSingleMatch[1], 10)
    }
  }

  // (6) "합산 [M]등급 이내", "합 [M]등급 이내"
  if (!targetSum) {
    const totalMatch = cleaned.match(/(?:합산|합)\s*([0-9]{1,2})\s*등급\s*이내/)
    if (totalMatch) {
      targetSum = parseInt(totalMatch[1], 10)
      const countMatch = cleaned.match(/([1-4])\s*개\s*(?:영역|과목)/)
      if (countMatch) needCount = parseInt(countMatch[1], 10)
    }
  }

  // (7) "[N]개의 등급 합이 [M]"
  if (!targetSum) {
    const altMatch = cleaned.match(/([1-4])\s*개의\s*등급\s*합이\s*([0-9]{1,2})/)
    if (altMatch) {
      needCount = parseInt(altMatch[1], 10)
      targetSum = parseInt(altMatch[2], 10)
    }
  }

  // (8) 4개 영역 등급의 합이 8 이내 (needCount: 4)
  if (!targetSum) {
    const fourAreaMatch = cleaned.match(/4개\s*영역\s*등급의\s*합이\s*([0-9]{1,2})\s*(?:등급)?\s*이내/)
    if (fourAreaMatch) {
      needCount = 4
      targetSum = parseInt(fourAreaMatch[1], 10)
    }
  }

  // (9) "3개 영역 등급 합이 ... 5등급 이내"
  if (!targetSum) {
    const branchedMatch = cleaned.match(/3개\s*영역\s*등급\s*합이[^\d]*([0-9]{1,2})\s*등급\s*이내/)
    if (branchedMatch) {
      needCount = 3
      targetSum = parseInt(branchedMatch[1], 10)
    }
  }

  if (!targetSum) {
    return {
      raw: cleaned,
      isValid: false,
      summary: cleaned
    }
  }

  let summary = `${needCount}개 영역 합 ${targetSum}등급 이내`
  if (allowedAreas && !allowedAreas.includes('ENG')) summary += ' (영어 제외)'
  if (historyMaxGrade) summary += ` (한국사 ${historyMaxGrade}등급)`
  if (englishMaxGrade) summary += ` (영어 ${englishMaxGrade}등급)`
  if (common.requireKorean) summary += ` (국어 필수)`
  if (common.requireMath) summary += ` (수학 필수)`
  if (common.requireInquiry) summary += ` (탐구 필수)`
  if (scienceOnly) summary += ` (과탐만)`
  if (common.scienceTaken) summary += ` (과탐 응시 필수)`

  return {
    ...common,
    isEachRule: false,
    needCount,
    targetSum,
    summary
  }
}

/**
 * 2. 학생의 단일 회차 모의고사 성적으로 수능최저 충족 여부 판정
 *  · 반환: isSatisfied(충족 여부) + needsCheck/checkReasons(시스템이 확실히 판정할 수 없으면 true)
 */
export function evaluateCsatRequirement(parsedRule, examRecord) {
  if (!parsedRule || !parsedRule.isValid || !examRecord) {
    return { evaluated: false, isSatisfied: false, detailText: '최저기준 없음 또는 판정 불가', needsCheck: false, checkReasons: [] }
  }

  // "인문 기준 또는 자연 기준 중 하나" → 하나라도 충족하면 충족
  if (parsedRule.alternatives) {
    const results = parsedRule.alternatives.map((a) => evaluateCsatRequirement(a, examRecord))
    const ok = results.find((r) => r.isSatisfied && !r.needsCheck) || results.find((r) => r.isSatisfied)
    const pick = ok || results[0]
    const reasons = ok ? ok.checkReasons : [...new Set(results.flatMap((r) => r.checkReasons || []))]
    return {
      ...pick,
      isSatisfied: !!ok,
      status: ok ? 'SATISFIED' : pick.status,
      needsCheck: reasons.length > 0,
      checkReasons: reasons,
      detailText: results.map((r, i) => `${i === 0 ? '인문' : '자연'} 기준: ${r.detailText}`).join(' / '),
      summaryRule: parsedRule.summary
    }
  }

  const strict = evaluateCore(parsedRule, examRecord, { applyMathBonus: !parsedRule.mathBonusScoped })
  const reasons = [...(parsedRule.checkReasons || []), ...strict.checkReasons]
  if (strict.evaluated && !strict.isSatisfied && strict.status !== 'NO_SCORE') {
    // 일부 학과에만 있는 미적분·기하 가산을 받으면 충족되는 경우
    if (parsedRule.mathBonusScoped && parsedRule.mathBonus > 0 &&
        evaluateCore(parsedRule, examRecord, { applyMathBonus: true }).isSatisfied) {
      reasons.push('일부 학과만 미적분·기하 가산이 있음 — 가산 대상 학과면 충족')
    }
    // 학과별 예외가 있는 조건 때문에만 미충족인 경우
    if ((parsedRule.excepted || []).length &&
        evaluateCore(parsedRule, examRecord, { applyMathBonus: !parsedRule.mathBonusScoped, relax: true }).isSatisfied) {
      reasons.push('학과별 예외가 있는 조건 때문에 미충족 — 모집단위 요강 확인 필요')
    }
  }
  const uniq = [...new Set(reasons)]
  // 한국사 기준이 있는데 한국사 성적이 없음: 다른 조건으로 이미 미충족이면 미충족, 아니면 판정 불가 (성적 없음)
  const histNeeded = parsedRule.historyMaxGrade || parsedRule.historyRequired
  const histVal = Number(examRecord.histGrade)
  if (histNeeded && !(histVal > 0)) {
    if (strict.evaluated && strict.status !== 'NO_SCORE' && !strict.isSatisfied) {
      return { ...strict, detailText: `${strict.detailText} · 한국사 성적 없음`, needsCheck: uniq.length > 0, checkReasons: uniq }
    }
    return { ...strict, evaluated: true, isSatisfied: false, status: 'NO_SCORE', detailText: `한국사 성적이 없어 판정 불가${strict.detailText ? ` (나머지 조건: ${strict.detailText})` : ''}`, needsCheck: false, checkReasons: [] }
  }
  return { ...strict, needsCheck: uniq.length > 0, checkReasons: uniq }
}

function evaluateCore(parsedRule, examRecord, opts = {}) {
  const relaxed = (name) => !!opts.relax && (parsedRule.excepted || []).includes(name)
  const failReasons = []
  const checkReasons = []

  // 1. 한국사 요건 확인
  const hist = Number(examRecord.histGrade)
  // 한국사 성적이 없으면 여기서 미충족으로 치지 않음: evaluateCsatRequirement 가 '판정 불가'로 돌림
  if (parsedRule.historyMaxGrade && hist > 0 && hist > parsedRule.historyMaxGrade) {
    failReasons.push(`한국사 ${hist}등급 (기준: ${parsedRule.historyMaxGrade}등급 이내)`)
  }

  // 2. 영어 단독 요건 확인
  const eng = Number(examRecord.engGrade)
  if (parsedRule.englishMaxGrade) {
    if (!eng || isNaN(eng)) {
      failReasons.push(`영어 성적 누락`)
    } else if (eng > parsedRule.englishMaxGrade) {
      failReasons.push(`영어 ${eng}등급 (기준: ${parsedRule.englishMaxGrade}등급 이내)`)
    }
  }

  // 수학 선택과목 필수 (미적분·기하)
  if (parsedRule.mathSubjectReq && !relaxed('mathSubjectReq')) {
    const ms = examRecord.mathSubject
    if (!String(ms || '').trim()) checkReasons.push('수학 선택과목을 알 수 없어 미적분·기하 필수 조건을 확인하지 못함')
    else if (isMathStats(ms) && !isMathCalcGeo(ms)) failReasons.push('수학 선택과목 조건(미적분·기하) 미충족')
  }

  // 3. 각 영역별 반영 등급 준비
  let availableAreas = []

  // (1) 국어
  const kor = Number(examRecord.korGrade)
  if (kor && !isNaN(kor) && kor >= 1 && kor <= 9) {
    availableAreas.push({ key: 'KOR', name: '국어', shortName: '국', grade: kor, rawGrade: kor })
  }

  // (2) 수학 (미적/기하 보정 적용)
  let math = Number(examRecord.mathGrade)
  if (math && !isNaN(math) && math >= 1 && math <= 9) {
    let effectiveMath = math
    if (opts.applyMathBonus !== false && parsedRule.mathBonus > 0 && isMathCalcGeo(examRecord.mathSubject)) {
      effectiveMath = Math.max(1, math - parsedRule.mathBonus)
    }
    availableAreas.push({
      key: 'MATH',
      name: '수학',
      shortName: '수',
      grade: effectiveMath,
      rawGrade: math,
      isBonusApplied: effectiveMath !== math
    })
  }

  // (3) 영어 (1,2등급 동일 반영 보정 적용)
  if (eng && !isNaN(eng) && eng >= 1 && eng <= 9) {
    let effectiveEng = eng
    if (parsedRule.englishBonus12 && eng === 2) {
      effectiveEng = 1
    }
    availableAreas.push({
      key: 'ENG',
      name: '영어',
      shortName: '영',
      grade: effectiveEng,
      rawGrade: eng,
      isBonusApplied: effectiveEng !== eng
    })
  }

  // (4) 탐구 영역 계산 (과목명으로 과탐·사탐 구분)
  const inqs = [[examRecord.inq1Grade, examRecord.inquiry1], [examRecord.inq2Grade, examRecord.inquiry2]]
    .map(([g, n]) => ({ g: Number(g), kind: inquiryKind(n) }))
    .filter((x) => x.g >= 1 && x.g <= 9)
  const kindsKnown = inqs.length > 0 && inqs.every((x) => x.kind)

  if (parsedRule.scienceTaken && !relaxed('scienceTaken') && inqs.length) {
    if (!kindsKnown) checkReasons.push('탐구 과목명을 알 수 없어 과탐 응시 조건을 확인하지 못함')
    else if (!inqs.some((x) => x.kind === 'SCI')) failReasons.push('과탐 미응시 (과탐 응시 필수)')
  }
  let pool = inqs
  if (parsedRule.scienceOnly && inqs.length) {
    if (!kindsKnown) checkReasons.push('탐구 과목명을 알 수 없어 과탐만 반영 조건을 확인하지 못함')
    else pool = inqs.filter((x) => x.kind === 'SCI')
  }

  let finalInqGrade = null
  let inqDetailName = '탐구'

  if (pool.length >= 2) {
    const [a, b] = [pool[0].g, pool[1].g]
    if (parsedRule.inquiryMode === 'AVG2') {
      finalInqGrade = (a + b) / 2
      inqDetailName = `탐(${finalInqGrade})`
    } else if (parsedRule.inquiryMode === 'AVG2_FLOOR') {
      finalInqGrade = Math.floor((a + b) / 2)
      inqDetailName = `탐(절사${finalInqGrade})`
    } else {
      finalInqGrade = Math.min(a, b)
      inqDetailName = `탐(${finalInqGrade})`
    }
  } else if (pool.length === 1) {
    finalInqGrade = pool[0].g
    inqDetailName = `탐(${finalInqGrade})`
  }
  // 과탐 응시자: 탐구 평균과 과탐 상위 1과목 중 좋은 등급
  if (parsedRule.sciAltTop1 && kindsKnown) {
    const sci = inqs.filter((x) => x.kind === 'SCI').map((x) => x.g)
    if (sci.length && (finalInqGrade === null || Math.min(...sci) < finalInqGrade)) {
      finalInqGrade = Math.min(...sci)
      inqDetailName = `과탐(${finalInqGrade})`
    }
  }

  if (finalInqGrade !== null) {
    availableAreas.push({
      key: 'INQ',
      name: '탐구',
      shortName: '탐',
      grade: finalInqGrade,
      rawGrade: finalInqGrade,
      detailName: inqDetailName
    })
  }

  // 반영 영역 목록이 있으면 그 영역만 (예: 영어 제외)
  if (parsedRule.allowedAreas) {
    availableAreas = availableAreas.filter((a) => parsedRule.allowedAreas.includes(a.key))
  }

  const needCount = parsedRule.needCount || 2
  const base = { examName: examRecord.examName || '모의고사', needCount, summaryRule: parsedRule.summary, checkReasons }

  // 특수 케이스: "각 N등급 이내" 규칙인 경우
  if (parsedRule.isEachRule) {
    if (availableAreas.length === 0) {
      return {
        ...base,
        evaluated: true,
        status: 'NO_SCORE',
        isSatisfied: false,
        targetSum: null,
        achievedSum: null,
        gap: null,
        usedSubjects: [],
        failReasons: ['모의고사 성적 미입력'],
        detailText: '성적 데이터 없음',
      }
    }
    const qualified = availableAreas.filter(a => a.grade <= parsedRule.eachAreaMaxGrade)
    const isSatisfied = qualified.length >= needCount && failReasons.length === 0
    const detail = qualified.slice(0, needCount).map(c => `${c.shortName}(${c.grade})`).join(', ')
    return {
      ...base,
      evaluated: true,
      status: isSatisfied ? 'SATISFIED' : (availableAreas.length < needCount ? 'INSUFFICIENT' : 'UNSATISFIED'),
      isSatisfied,
      targetSum: null,
      achievedSum: null,
      gap: isSatisfied ? 0 : 1,
      usedSubjects: qualified.slice(0, needCount),
      failReasons,
      detailText: isSatisfied
        ? `${detail} 각 ${parsedRule.eachAreaMaxGrade}등급 충족`
        : [`각 ${parsedRule.eachAreaMaxGrade}등급 이내 영역 부족 (${qualified.length}/${needCount})`, ...failReasons.filter((f) => !/영역 부족/.test(f))].join(', '),
    }
  }

  // 성적이 아예 없는 경우
  if (availableAreas.length === 0) {
    return {
      ...base,
      evaluated: true,
      status: 'NO_SCORE',
      isSatisfied: false,
      targetSum: parsedRule.targetSum,
      achievedSum: null,
      gap: null,
      usedSubjects: [],
      failReasons: ['모의고사 성적 미입력'],
      detailText: '성적 데이터 없음 (미응시)',
    }
  }

  // 영역 수가 기준 필요 개수보다 적은 경우
  if (availableAreas.length < needCount) {
    failReasons.push(`응시 영역 부족 (${availableAreas.length}개 / 최소 ${needCount}개 필요)`)
    const subjectsSummary = availableAreas.map(c => `${c.shortName}(${c.grade})`).join(', ')
    return {
      ...base,
      evaluated: true,
      status: 'INSUFFICIENT',
      isSatisfied: false,
      targetSum: parsedRule.targetSum,
      achievedSum: null,
      gap: null,
      usedSubjects: availableAreas,
      failReasons,
      detailText: `응시 과목 부족: ${subjectsSummary} (최소 ${needCount}개 영역 필요)`,
    }
  }

  // 4. 최우수 영역 조합 선택 (availableAreas.length >= needCount)
  let bestCombination = null
  let bestSum = Infinity

  function combine(arr, k) {
    if (k === 1) return arr.map(el => [el])
    const result = []
    arr.forEach((item, index) => {
      const rest = arr.slice(index + 1)
      const combos = combine(rest, k - 1)
      combos.forEach(c => result.push([item, ...c]))
    })
    return result
  }

  const combinations = combine(availableAreas, needCount)
  const needKor = parsedRule.requireKorean && !relaxed('requireKorean')
  const needMath = parsedRule.requireMath && !relaxed('requireMath')
  const needInq = parsedRule.requireInquiry && !relaxed('requireInquiry')

  for (const combo of combinations) {
    if (needKor && !combo.some(c => c.key === 'KOR')) continue
    if (needMath && !combo.some(c => c.key === 'MATH')) continue
    if (needInq && !combo.some(c => c.key === 'INQ')) continue
    if (parsedRule.requireKorOrMath && !combo.some(c => c.key === 'KOR' || c.key === 'MATH')) continue

    const sum = combo.reduce((acc, c) => acc + c.grade, 0)
    if (sum < bestSum) {
      bestSum = sum
      bestCombination = combo
    }
  }

  if (!bestCombination && combinations.length > 0) {
    if (needKor) failReasons.push('국어 필수 조건 미충족')
    if (needMath) failReasons.push('수학 필수 조건 미충족')
    if (needInq) failReasons.push('탐구 필수 반영 조건 미충족')
    if (parsedRule.requireKorOrMath) failReasons.push('국어/수학 포함 조건 미충족')
    bestCombination = combinations.sort((a, b) => {
      const sumA = a.reduce((acc, c) => acc + c.grade, 0)
      const sumB = b.reduce((acc, c) => acc + c.grade, 0)
      return sumA - sumB
    })[0]
    bestSum = bestCombination ? bestCombination.reduce((acc, c) => acc + c.grade, 0) : null
  }

  const targetSum = parsedRule.targetSum
  const hasBest = bestCombination && bestSum !== null && bestSum !== Infinity
  const isSumSatisfied = hasBest && targetSum ? bestSum <= targetSum : false

  if (hasBest && !isSumSatisfied && targetSum) {
    failReasons.push(`합산 ${bestSum} (기준: ${targetSum} 이내, ${bestSum - targetSum}등급 부족)`)
  }

  const isSatisfied = failReasons.length === 0 && isSumSatisfied

  let detailText = ''
  if (hasBest) {
    const formula = bestCombination.map(c => `${c.shortName}(${c.grade})`).join(' + ')
    detailText = `${formula} = ${bestSum} (기준: ${needCount}합 ${targetSum})`
    const other = failReasons.filter((f) => !/^합산 /.test(f))
    if (other.length) detailText += ` · ${other.join(', ')}`
  } else {
    detailText = `성적 불충분 (${failReasons.join(', ')})`
  }

  return {
    ...base,
    evaluated: true,
    status: isSatisfied ? 'SATISFIED' : 'UNSATISFIED',
    isSatisfied,
    targetSum,
    achievedSum: hasBest ? bestSum : null,
    gap: (hasBest && targetSum) ? bestSum - targetSum : null,
    usedSubjects: bestCombination || [],
    failReasons,
    detailText,
  }
}

/**
 * 3. 예비 고3 및 대입 수능최저 상담을 위한 목표 등급선 및 향상 가이드 분석기
 * @param {string} rawReq 수능최저 문장
 * @param {object|null} examRecord 모의고사/가상 성적 객체 { korGrade, mathGrade, engGrade, inq1Grade, inq2Grade, histGrade }
 * @param {string} studentField 계열 ('인문' | '자연' 등)
 * @returns {object} 목표 진단 및 상담 가이드 정보
 */
export function analyzeCsatTargetRequirement(rawReq, examRecord = null, studentField = '공통') {
  const parsed = parseCsatRequirement(rawReq, studentField)

  // 최저가 없는 경우
  if (!parsed) {
    return {
      hasRequirement: false,
      isSatisfied: true,
      statusBadge: '최저없음',
      badgeColor: 'gray',
      rawReq: rawReq || '최저없음',
      targetGuideline: '수능최저학력기준 없음 (수능 성적 미반영)',
      coachingNotes: ['수능 최저기준이 없는 전형으로, 학생부/면접/논술 자체 평가에 집중할 수 있습니다.'],
      scenarios: []
    }
  }

  // 기준 일반 요약 및 성적 미입력 시 평균 요구 등급 가이드
  let guidelineText = ''
  if (parsed.targetSum && parsed.needCount) {
    const avg = (parsed.targetSum / parsed.needCount).toFixed(1)
    guidelineText = `${parsed.needCount}개 영역 합 ${parsed.targetSum} 이내 (반영 영역 평균 ${avg}등급 이내 권장)`
  } else if (parsed.eachMaxGrade && parsed.eachCount) {
    guidelineText = `${parsed.eachCount}개 영역 각 ${parsed.eachMaxGrade}등급 이내`
  } else {
    guidelineText = parsed.summary || rawReq
  }

  // 학생 성적이 주어진 경우 정밀 대조 및 갭 분석
  if (examRecord && (examRecord.korGrade || examRecord.mathGrade || examRecord.engGrade || examRecord.inq1Grade)) {
    const evalResult = evaluateCsatRequirement(parsed, examRecord)
    
    if (evalResult.isSatisfied) {
      return {
        hasRequirement: true,
        isSatisfied: true,
        statusBadge: '충족완료',
        badgeColor: 'emerald',
        gap: 0,
        rawReq,
        ruleSummary: parsed.summary,
        targetGuideline: guidelineText,
        achievedSum: evalResult.achievedSum,
        targetSum: evalResult.targetSum,
        detailText: evalResult.detailText,
        coachingNotes: [
          `현재 모의고사 성적으로 충족하고 있습니다 (${evalResult.detailText}).`,
          `실제 수능까지 현 등급대를 유지할 수 있도록 안정적인 학습 리듬을 유지하세요.`
        ],
        scenarios: []
      }
    }

    // 불충족 시 갭 및 향상 시나리오 분석
    const gap = evalResult.gap || 1
    const badgeText = gap <= 1 ? '1등급 부족' : `${gap}등급 부족`
    const badgeColor = gap <= 1 ? 'amber' : 'rose'

    const scenarios = []
    const notes = []

    // 반영 대상 과목 중 향상 가능한 과목 탐색
    const candidates = []
    if (examRecord.korGrade && examRecord.korGrade > 1) {
      candidates.push({ subject: '국어', current: examRecord.korGrade, maxGain: examRecord.korGrade - 1 })
    }
    if (examRecord.mathGrade && examRecord.mathGrade > 1) {
      candidates.push({ subject: '수학', current: examRecord.mathGrade, maxGain: examRecord.mathGrade - 1 })
    }
    if (examRecord.engGrade && examRecord.engGrade > 1) {
      candidates.push({ subject: '영어', current: examRecord.engGrade, maxGain: examRecord.engGrade - 1 })
    }
    if (examRecord.inq1Grade && examRecord.inq1Grade > 1) {
      candidates.push({ subject: '탐구1', current: examRecord.inq1Grade, maxGain: examRecord.inq1Grade - 1 })
    }
    if (examRecord.inq2Grade && examRecord.inq2Grade > 1) {
      candidates.push({ subject: '탐구2', current: examRecord.inq2Grade, maxGain: examRecord.inq2Grade - 1 })
    }

    // 단일 과목 상향으로 충족 가능한 케이스
    candidates.forEach(c => {
      if (c.maxGain >= gap) {
        const targetGrade = c.current - gap
        scenarios.push(`${c.subject} 영역: ${c.current}등급 ➔ ${targetGrade}등급 달성 시 단독 충족 가능`)
      }
    })

    if (scenarios.length === 0 && candidates.length >= 2) {
      scenarios.push(`2개 이상 영역에서 총 ${gap}등급 합산 상향 필요 (예: ${candidates[0].subject} 1등급 + ${candidates[1].subject} ${Math.max(1, gap - 1)}등급)`)
    }

    notes.push(`현재 성적: ${evalResult.detailText}`)
    notes.push(`최저 기준 달성을 위해 총 ${gap}등급 상향이 필요합니다.`)

    return {
      hasRequirement: true,
      isSatisfied: false,
      statusBadge: badgeText,
      badgeColor,
      gap,
      rawReq,
      ruleSummary: parsed.summary,
      targetGuideline: guidelineText,
      achievedSum: evalResult.achievedSum,
      targetSum: evalResult.targetSum,
      failReasons: evalResult.failReasons,
      detailText: evalResult.detailText,
      coachingNotes: notes,
      scenarios
    }
  }

  // 성적이 아직 없는 예비 고3의 목표 제시용
  return {
    hasRequirement: true,
    isSatisfied: false,
    statusBadge: '목표설정 필요',
    badgeColor: 'blue',
    gap: null,
    rawReq,
    ruleSummary: parsed.summary,
    targetGuideline: guidelineText,
    coachingNotes: [
      `이 전형에 지원하기 위해서는 ${guidelineText}을(를) 달성해야 합니다.`,
      `학생의 강점 영역(국/수/영/탐) 중 최소 ${parsed.needCount || 2}개 영역을 집중 공략하는 학습 전략이 필요합니다.`
    ],
    scenarios: []
  }
}
