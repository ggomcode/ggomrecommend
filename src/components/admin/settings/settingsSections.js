// 시스템 설정 화면(/system-settings)의 구역 정의. 적힌 순서가 사이드바 순서다.
import { defineAsyncComponent } from 'vue'
import { School, Users, UserCheck, FileSpreadsheet, Settings, LayoutGrid, MessageCircle } from 'lucide-vue-next'

const lazy = (load) => defineAsyncComponent(load)
const settingsTab = lazy(() => import('../SuiteSettingsTab.vue'))

export const SETTINGS = {
  classes: { label: '학교 설정', icon: School, view: lazy(() => import('../SchoolClassesTab.vue')) },
  students: { label: '학생 관리', icon: Users, view: lazy(() => import('../StudentRosterTab.vue')) },
  approval: { label: '가입 승인', icon: UserCheck, view: lazy(() => import('../../teacher/ApprovalTab.vue')) },
  mockExamUpload: { label: '수능/모의고사 자료관리', icon: FileSpreadsheet, view: lazy(() => import('../MockExamUploadTab.vue')) },
  settings: { label: '시스템 설정', icon: Settings, view: settingsTab },
  modules: { label: '모듈 관리', icon: LayoutGrid, view: settingsTab, props: { section: 'modules' } },
  gradeOpenchat: { label: '학년 카톡방 관리', icon: MessageCircle, view: lazy(() => import('../GradeOpenchatTab.vue')) },
}

export const FIRST_SETTING = 'classes'

/** 주소의 ?tab= 값이 아는 구역이면 그 이름, 아니면 null */
export const settingFromQuery = (tab) => (typeof tab === 'string' && SETTINGS[tab] ? tab : null)
