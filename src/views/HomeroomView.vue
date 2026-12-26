<template>
  <WorkspaceShell
    product="학교장추천 담임"
    :title="PAGES[page].label"
    :items="navItems"
    :links="footerLinks"
    :who="who"
    :stage="stage"
    :view-key="page"
    @select="(item) => openPage(item.page)"
  >
    <template #aside-top>
      <div class="flex flex-col gap-1.5 border-b border-slate-100 px-3.5 pb-3 pt-3">
        <span class="text-xs font-semibold text-slate-400">조회 학급</span>
        <div class="flex gap-1.5">
          <select
            :value="String(grade)"
            class="shrink-0 rounded-md border border-slate-200 bg-white py-1.5 pl-2 pr-8 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
            aria-label="학년"
            @change="setGrade($event.target.value)"
          >
            <option value="all">전체</option>
            <option value="3">3학년</option>
            <option value="0">졸업생</option>
          </select>
          <select
            v-model.number="classNo"
            :disabled="grade !== 3"
            class="min-w-0 flex-1 rounded-md border border-slate-200 bg-white py-1.5 pl-2 pr-8 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-50"
            aria-label="반"
          >
            <option :value="0">{{ grade === 0 ? '졸업생 학급' : '전체반' }}</option>
            <option v-for="n in classChoices" :key="n" :value="n">{{ n }}반</option>
          </select>
        </div>
      </div>
    </template>

    <!-- 학급을 바꾸면 화면을 새로 그린다 -->
    <Suspense :key="scopeKey">
      <component :is="PAGES[page].view" />
      <template #fallback>
        <p class="py-20 text-center text-slate-400">불러오는 중…</p>
      </template>
    </Suspense>

    <template #overlay>
      <PrincipalNoticeModal />
    </template>
  </WorkspaceShell>
</template>

<script setup>
import { ref, computed, onMounted, watch, defineAsyncComponent } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { LayoutGrid, UserPlus, Trophy, BookOpen, FileText } from 'lucide-vue-next'
import WorkspaceShell from '../components/common/WorkspaceShell.vue'
import PrincipalNoticeModal from '../components/common/PrincipalNoticeModal.vue'
import { useLoginStore } from '../stores/loginStore.js'
import { fetchLiveRound } from '../api/homeroomDesk.js'
import { checkRuralSystemOpenStatus } from '../api/ruralApi.js'
import { fetchSchoolName } from '../utils/schoolConfig'
import { countPendingAbandons } from '../utils/abandonRequests.js'
import { useRoundStage } from '../composables/useRoundStage.js'
import { shellLinks } from '../components/common/shellLinks.js'
import { useClassScope } from '../components/teacher/useClassScope.js'

const lazy = (load) => defineAsyncComponent(load)
const PAGES = {
  class: { label: '학급 관리', icon: LayoutGrid, view: lazy(() => import('../components/teacher/HomeroomRosterTab.vue')) },
  application: { label: '지원자 등록', icon: UserPlus, view: lazy(() => import('../components/teacher/ApplicantEntryTab.vue')) },
  results: { label: '추천 결과', icon: Trophy, view: lazy(() => import('../components/teacher/RecommendOutcomeTab.vue')) },
  reports: { label: '결과 보고서', icon: BookOpen, view: lazy(() => import('../components/admin/ReportsTab.vue')) },
}
const NAV = ['class', 'application', 'abandon', 'results', 'reports']

const nav = useRouter()
const route = useRoute()
const auth = useLoginStore()

const { grade, classNo, classChoices, scopeKey, scopeLabel, setGrade, loadClassChoices } = useClassScope(auth)
const { stage, refresh: refreshStage } = useRoundStage(fetchLiveRound)

const page = ref('class')
const pendingAbandons = ref(0)
const ruralOn = ref(localStorage.getItem('ggs_enable_rural_system') === 'true')

const openPage = (id) => { page.value = PAGES[id] ? id : 'class' }

// 포기 신청이 있으면 '추천 결과'로 가는 알림 항목을 하나 더 보인다
const navItems = computed(() => NAV.flatMap((id) => {
  if (id === 'abandon') {
    return pendingAbandons.value
      ? [{ id, page: 'results', label: '포기원 접수확인', icon: FileText, alert: pendingAbandons.value, danger: true }]
      : []
  }
  return [{ id, page: id, label: PAGES[id].label, icon: PAGES[id].icon, current: page.value === id }]
}))

const who = computed(() => `${auth.teacherName ? `${auth.teacherName} 선생님` : '선생님'} · ${scopeLabel.value}`)
const footerLinks = computed(() => (auth.isGuest ? [] : shellLinks(nav, auth, { rural: ruralOn.value })))

watch(() => route.query.tab, (tab) => { if (tab) openPage(String(tab)) })

onMounted(async () => {
  if (route.query.tab) openPage(String(route.query.tab))
  fetchSchoolName()
  checkRuralSystemOpenStatus().then((s) => { ruralOn.value = s?.isEnabled === true }).catch(() => {})
  countPendingAbandons().then((n) => { pendingAbandons.value = n }).catch(() => {})
  await Promise.all([loadClassChoices(), refreshStage()])
})
</script>
