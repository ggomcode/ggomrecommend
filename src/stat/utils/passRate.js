// 합격률 공통 규칙
//  - 합격률 = 합격 건수 ÷ 합불이 입력된 건수 (미입력은 분모에서 제외)
//  - 입력률 = 합불이 입력된 건수 ÷ 전체 지원 건수
// hasResult 값이 없는 데이터(예: 내장 예시 데이터)는 입력된 것으로 본다.

export function isResultEntered(app) {
  return !!app && app.hasResult !== false
}

export function onlyEntered(apps) {
  return (apps || []).filter(isResultEntered)
}

function pct(n, d, digits = 1) {
  if (!d) return 0
  return Number(((n / d) * 100).toFixed(digits))
}

/**
 * @param {Array} apps 지원 건 목록
 * @param {(app) => boolean} isPassFn 합격 판정 함수
 * @returns {{ total:number, entered:number, passed:number, passRate:number, inputRate:number }}
 */
export function passRateStats(apps, isPassFn, digits = 1) {
  const list = apps || []
  const enteredList = list.filter(isResultEntered)
  const passed = enteredList.filter(isPassFn).length
  return {
    total: list.length,
    entered: enteredList.length,
    passed,
    passRate: pct(passed, enteredList.length, digits),
    inputRate: pct(enteredList.length, list.length, digits)
  }
}

export function inputRateOf(apps, digits = 1) {
  const list = apps || []
  return pct(list.filter(isResultEntered).length, list.length, digits)
}
