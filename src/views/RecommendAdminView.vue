<template>
  <WorkspaceShell
    product="학교장추천 관리"
    :title="SECTIONS[section]?.label || '학교장추천 관리'"
    :items="navItems"
    :links="footerLinks"
    :stage="stage"
    :view-key="section"
    @select="openItem"
  >
    <Suspense>
      <component :is="SECTIONS[section].view" />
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
import { ref, computed, onMounted, watch, provide } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import WorkspaceShell from '../components/common/WorkspaceShell.vue'
import PrincipalNoticeModal from '../components/common/PrincipalNoticeModal.vue'
import { useLoginStore } from '../stores/loginStore.js'
import { fetchLiveRound } from '../api/selectionDesk.js'
import { checkRuralSystemOpenStatus } from '../api/ruralApi.js'
import { fetchSchoolName } from '../utils/schoolConfig.js'
import { countPendingAbandons } from '../utils/abandonRequests.js'
import { useRoundStage } from '../composables/useRoundStage.js'
import { shellLinks } from '../components/common/shellLinks.js'
import { SECTIONS, NAV_ORDER, ABANDON_ENTRY, SETTINGS_SECTIONS } from '../components/admin/shell/adminSections.js'

const nav = useRouter()
const route = useRoute()
const auth = useLoginStore()

const section = ref('home')
const abandonOnly = ref(false) // rounds 구역을 '포기 신청만' 보기로 열었는지
const pendingAbandons = ref(0)
const ruralOn = ref(localStorage.getItem('ggs_enable_rural_system') === 'true')
const { stage, refresh: refreshStage } = useRoundStage(fetchLiveRound)

// RecommendSelectionTab 은 abandonOnly 와 reloadRound, 현황판은 setActiveTab 을 받는다
provide('showAbandonOnly', abandonOnly)

/** 구역 열기. 시스템 설정 화면 소속이면 그 화면으로 보낸다 */
function openSection(id, { abandon = false } = {}) {
  if (SETTINGS_SECTIONS.has(id)) {
    nav.push({ path: '/system-settings', query: { tab: id } })
    return
  }
  if (!SECTIONS[id]) id = 'home'
  section.value = id
  abandonOnly.value = id === 'rounds' && abandon
}
provide('setActiveTab', (id) => openSection(id))

const navItems = computed(() => NAV_ORDER.flatMap((id) => {
  if (id === 'abandon') {
    if (!pendingAbandons.value) return []
    return [{ id, ...ABANDON_ENTRY, alert: pendingAbandons.value, danger: true, current: section.value === 'rounds' && abandonOnly.value }]
  }
  const current = section.value === id && !(id === 'rounds' && abandonOnly.value)
  return [{ id, label: SECTIONS[id].label, icon: SECTIONS[id].icon, current }]
}))
const openItem = (item) => (item.id === 'abandon' ? openSection('rounds', { abandon: true }) : openSection(item.id))

const footerLinks = computed(() => (auth.isGuest ? [] : shellLinks(nav, auth, { rural: ruralOn.value })))

async function reloadRound() {
  countPendingAbandons().then((n) => { pendingAbandons.value = n }).catch(() => {})
  await refreshStage()
}
provide('reloadRound', reloadRound)

watch(() => route.query.tab, (tab) => { if (tab) openSection(String(tab)) })

onMounted(async () => {
  if (route.query.tab) openSection(String(route.query.tab))
  fetchSchoolName()
  checkRuralSystemOpenStatus().then((s) => { ruralOn.value = s?.isEnabled === true }).catch(() => {})
  await reloadRound()
})
</script>
