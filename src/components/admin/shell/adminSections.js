// 학교장추천 관리자 화면의 구역(메뉴) 정의
import { defineAsyncComponent } from 'vue'
import { Home, Building2, ListOrdered, Trophy, FileText, ScrollText, BookOpen } from 'lucide-vue-next'

const lazy = (load) => defineAsyncComponent(load)

/** 이 화면 안에서 여는 구역 */
export const SECTIONS = {
  home: { label: '현황판', icon: Home, view: lazy(() => import('../SelectionDashboardTab.vue')) },
  univs: { label: '대학 설정', icon: Building2, view: lazy(() => import('../PrincipalTrackListTab.vue')) },
  ranking: { label: '추천 순위 규칙', icon: ListOrdered, view: lazy(() => import('../RankingRuleTab.vue')) },
  rounds: { label: '학교장 추천 선발', icon: Trophy, view: lazy(() => import('../RecommendSelectionTab.vue')) },
  reports: { label: '결과 보고서', icon: ScrollText, view: lazy(() => import('../ReportsTab.vue')) },
  audit: { label: '작업 기록', icon: BookOpen, view: lazy(() => import('../ActivityHistoryTab.vue')) },
}

/** 사이드바 순서 (abandon 은 포기 신청이 있을 때만 끼어든다) */
export const NAV_ORDER = ['home', 'univs', 'ranking', 'rounds', 'abandon', 'reports', 'audit']

/** 포기원 확인 바로가기: rounds 구역을 '포기 신청만' 보기로 연다 */
export const ABANDON_ENTRY = { label: '포기원 접수확인', icon: FileText }

/** 시스템 설정 화면(/system-settings)에 있는 구역: 이 이름으로 오면 그쪽으로 보낸다 */
export const SETTINGS_SECTIONS = new Set(['classes', 'students', 'approval', 'mockExamUpload', 'settings', 'modules', 'gradeOpenchat'])
