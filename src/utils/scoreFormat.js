// 점수를 화면에 보일 때 쓰는 규칙 (계산은 하지 않는다)
//
// 점수는 소수 다섯째 자리까지 순위를 가른다. 둘째 자리에서 끊어 보이면
// 같은 점수처럼 보이는 두 학생의 순위가 다르게 나오므로, 정수는 정수로,
// 소수는 의미 있는 자리까지(최대 5자리) 뒤 0을 떼고 보인다.

const MAX_DECIMALS = 5

/** 9.50000 → '9.5', 10 → '10', 1.234567 → '1.23457', 값 없음 → '-' */
export function showScore(value) {
  const n = value == null ? NaN : Number(value)
  if (Number.isNaN(n) || Math.abs(n) === Infinity) return '-'
  if (Number.isInteger(n)) return String(n)
  const fixed = n.toFixed(MAX_DECIMALS)
  return fixed.replace(/0+$/, '').replace(/\.$/, '')
}

/**
 * 점수 기준표의 한 줄이 미리보기 결과에 해당하는지
 * 수치형(NUMERIC)은 아주 작은 오차까지 같은 값으로 보고, 범주형은 이름이 같아야 한다.
 */
export function rowMatchesPreview(calcKind, hitKeys, rowKey) {
  if (!Array.isArray(hitKeys) || hitKeys.length === 0) return false
  if (calcKind !== 'NUMERIC') return hitKeys.includes(rowKey)
  return hitKeys.some((k) => typeof k === 'number' && Math.abs(k - rowKey) < 1e-9)
}
