// 관리자 비밀번호 바꾸기 입력 검사. 문제가 없으면 '' 를 돌려준다.
export const MIN_PASSWORD = 8

export function passwordProblem({ current, next, again }) {
  if (!current) return '지금 비밀번호를 입력해 주세요.'
  if (!next || next.length < MIN_PASSWORD) return `새 비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.`
  if (next !== again) return '새 비밀번호 두 칸이 서로 다릅니다.'
  return ''
}
