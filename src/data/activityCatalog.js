// 활동 기록(audit_logs.action) 이름표
//  - 꼼스위트가 실제로 남기는 코드만 적는다. 표에 없는 코드는 코드 글자 그대로 회색으로 보인다
//  - 색 클래스는 Tailwind 가 빌드에 넣도록 통째로 적는다

const TONE_CLASS = {
  gray: 'bg-slate-100 text-slate-700 border-slate-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  orange: 'bg-amber-50 text-amber-800 border-amber-200',
  purple: 'bg-violet-50 text-violet-700 border-violet-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
}

// [묶음 이름, 색, [[코드, 화면 이름], ...]]
const TABLE = [
  ['교사 계정', 'gray', [
    ['SIGNUP', '교사 가입 신청'],
    ['APPROVE', '교사 가입 승인'],
    ['UNAPPROVE', '교사 승인 취소'],
    ['REJECT', '교사 가입 거절'],
  ]],
  ['학생 신청', 'blue', [
    ['APPLY', '학생이 지원서 제출'],
    ['CANCEL_APPLICATION', '학생이 지원 취소'],
  ]],
  ['담임 입력', 'green', [
    ['TEACHER_APPLY', '담임이 지원 입력'],
    ['TEACHER_EDIT_APP', '담임이 지원 고침'],
    ['DELETE_APPLICATION', '담임이 지원 지움'],
    ['ABANDON', '추천 포기 처리'],
  ]],
  ['추천 선발', 'purple', [
    ['RECOMMEND', '추천 확정'],
    ['UNRECOMMEND', '추천 취소'],
    ['EXCLUDE', '미선발 처리'],
    ['SUCCESSION', '포기 자리 다음 학생에게 넘김'],
    ['ADMIN_DELETE_APPLICATION', '관리자가 지원 지움'],
    ['DELETE_ROUND', '차수 지움'],
  ]],
  ['모집요강', 'orange', [
    ['REGIONAL_IMPORT', '1단계 요강 파일로 가져오기'],
    ['REGIONAL_UPDATE', '1단계 요강 직접 고침'],
    ['REGIONAL_DELETE', '1단계 요강 항목 삭제'],
    ['UNIV_SYNC', '요강 기준으로 모집 인원 맞춤'],
  ]],
  ['초기화', 'red', [
    ['RESET_APPLICATIONS_ONLY', '지원 기록만 초기화'],
    ['RESET_GRADUATE_LOGINS', '졸업생 로그인 초기화'],
    ['RESET_ALL_SYSTEM_DATA', '전체 자료 초기화'],
  ]],
]

/** 화면의 묶음별 고르기 목록: [{ name, items: [{ label, codes }] }] */
export const ACTIVITY_GROUPS = TABLE.map(([name, , rows]) => ({ name, items: rows.map(([code, label]) => ({ label, codes: [code] })) }))

const LOOKUP = new Map(TABLE.flatMap(([group, color, rows]) => rows.map(([code, label]) => [code, { label, group, toneClass: TONE_CLASS[color] }])))

/** 코드 → { label, group, toneClass } */
export function describeActivity(code) {
  return LOOKUP.get(code) ?? { label: code || '알 수 없음', group: '', toneClass: TONE_CLASS.gray }
}
