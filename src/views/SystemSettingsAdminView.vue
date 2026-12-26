<template>
  <WorkspaceShell
    product="통합 시스템 설정"
    :title="SETTINGS[current].label"
    :items="navItems"
    :links="footerLinks"
    who="시스템 관리자"
    :view-key="current"
    @select="(item) => open(item.id)"
  >
    <Suspense>
      <component :is="SETTINGS[current].view" v-bind="SETTINGS[current].props || {}" />
      <template #fallback>
        <p class="py-20 text-center text-slate-400">불러오는 중…</p>
      </template>
    </Suspense>
    <template #overlay>
      <AdminPasswordDialog v-if="passwordOpen" @close="passwordOpen = false" />
    </template>
  </WorkspaceShell>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { KeyRound } from 'lucide-vue-next'
import WorkspaceShell from '../components/common/WorkspaceShell.vue'
import AdminPasswordDialog from '../components/admin/settings/AdminPasswordDialog.vue'
import { SETTINGS, FIRST_SETTING, settingFromQuery } from '../components/admin/settings/settingsSections.js'
import { shellLinks } from '../components/common/shellLinks.js'
import { useLoginStore } from '../stores/loginStore.js'
import { fetchSchoolName } from '../utils/schoolConfig.js'

const route = useRoute()
const nav = useRouter()
const auth = useLoginStore()

const current = ref(settingFromQuery(route.query.tab) || FIRST_SETTING)
const passwordOpen = ref(false)

/** 구역을 열고 주소의 ?tab= 도 맞춘다 (새로고침해도 같은 구역) */
function open(id) {
  if (!SETTINGS[id]) return
  current.value = id
  if (route.query.tab !== id) nav.replace({ query: { ...route.query, tab: id } })
}

const navItems = computed(() =>
  Object.entries(SETTINGS).map(([id, s]) => ({ id, label: s.label, icon: s.icon, current: id === current.value })))

const footerLinks = computed(() => [
  { label: '비밀번호 바꾸기', icon: KeyRound, cls: 'text-slate-700', go: () => { passwordOpen.value = true } },
  ...shellLinks(nav, auth),
])

watch(() => route.query.tab, (tab) => {
  const id = settingFromQuery(tab)
  if (id) current.value = id
})

onMounted(fetchSchoolName)
</script>
