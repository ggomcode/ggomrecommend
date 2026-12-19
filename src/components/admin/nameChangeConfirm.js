import { dialog } from '../common/dialog.js'

// 같은 학번에 지금과 이름이 다른 학생이 들어올 때 묻는 확인 창.
// 진급 실행 전에 새 학년도 명렬표·석차연명부를 올리는 실수를 막는다. (학생 관리, 학추 영역 설정 공용)
// what: '명렬표' | '석차연명부'
export function confirmNameChanges(changed, what) {
  const sample = changed.slice(0, 8).join(', ') + (changed.length > 8 ? ` 외 ${changed.length - 8}명` : '')
  return dialog.confirm({
    title: '같은 학번에 다른 학생이 들어옵니다',
    message: `올리려는 ${what}에서 ${changed.length}명은 지금 명단과 학번은 같고 이름이 다릅니다.\n(${sample})\n\n새 학년도 명단이라면 취소하고 학생 관리의 [진급 실행]을 먼저 하세요. 진급 없이 올리면 이 학번의 이전 학생은 졸업생으로 남지 않고 덮어써지며, 그 학생에게 연결된 신청·특기사항 기록도 새 학생에게 붙습니다.`,
    confirmText: '그래도 올리기',
    level: 'danger',
    dangerNotice: what === '명렬표' ? '이름이 바뀐 학번의 내신 등급은 비웁니다.' : '이름이 바뀐 학번의 내신 등급은 파일 값으로 바뀝니다.',
  })
}
