<template>
  <div v-if="year" class="text-[11px]">
    <p v-if="list === null" class="m-0 text-slate-400">연결 끊긴 앱 입력 점검 기능(20단계 SQL)이 서버에 없습니다.</p>
    <p v-else-if="loading" class="m-0 text-slate-400">{{ year }}학년도 연결 끊긴 앱 입력을 확인하는 중…</p>
    <p v-else-if="!list.length" class="m-0 text-emerald-700">✓ {{ year }}학년도: 지원 건과 연결이 끊긴 학생·교사 입력이 없습니다.</p>
    <div v-else class="p-2 rounded-lg border border-rose-300 bg-rose-50/70 dark:bg-rose-950/20 space-y-1.5">
      <p class="m-0 font-bold text-rose-800">⚠ {{ year }}학년도: 지원 건과 연결이 끊긴 앱 입력 {{ list.length }}건</p>
      <p class="m-0 text-rose-700 leading-relaxed">
        대교협 파일에서 대학·전형·모집단위 글자가 바뀌어 학생·교사가 입력한 합불이 지원 건과 떨어졌습니다. 지금은 통계에 나오지 않습니다.
        같은 학생의 같은 대학 지원을 골라 [연결]하면 입력이 그대로 옮겨집니다.
      </p>
      <div class="max-h-80 overflow-auto space-y-1">
        <div v-for="o in list" :key="o.app_key" class="px-2 py-1.5 rounded bg-white dark:bg-slate-800 border border-rose-200 space-y-1">
          <div>
            <b v-if="o.known">{{ o.class_no }}-{{ o.student_no }} {{ o.name }}</b>
            <b v-else>학번 {{ o.student_code || '알 수 없음' }}</b>
            · <template v-if="o.known">{{ o.univ }} {{ [o.track, o.dept].filter(Boolean).join(' · ') }}</template>
            <span v-else class="text-slate-500">지원 정보 없음 (20단계 이전에 떨어진 입력)</span>
            <br />
            <span class="text-indigo-700 font-bold">{{ o.result || '발표 전' }}</span>
            <span class="text-slate-400"> ({{ o.by || '입력' }} {{ fmt(o.at) }})</span>
          </div>
          <div v-if="o.candidates.length" class="flex flex-wrap items-center gap-1.5">
            <select v-model="pick[o.app_key]" class="min-w-0 flex-1 px-1.5 py-1 rounded border border-slate-300 dark:bg-slate-900">
              <option value="">옮길 지원 건 고르기</option>
              <option v-for="c in o.candidates" :key="c.app_key" :value="c.app_key">
                {{ c.univ }} {{ [c.track, c.dept].filter(Boolean).join(' · ') }}
              </option>
            </select>
            <button type="button" :disabled="!pick[o.app_key] || busy === o.app_key" @click="attach(o)"
              class="px-2 py-1 rounded bg-rose-600 text-white font-bold disabled:opacity-40">
              {{ busy === o.app_key ? '옮기는 중…' : '연결' }}
            </button>
          </div>
          <p v-else class="m-0 text-slate-500">옮길 후보가 없습니다. (같은 학생·같은 대학 지원이 없거나 이미 앱 입력이 있음) — 필요하면 대입 통계(학급별)에서 직접 입력하세요.</p>
        </div>
      </div>
    </div>
    <p v-if="msg" class="m-0 mt-1" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 대교협 파일을 다시 올린 뒤 지원 건과 떨어진 학생·교사 합불 입력을 찾아 다시 붙임 (서버 phase20)
import { ref, watch } from 'vue'
import { staffOrphanResults, staffOrphanAttach } from '../../api/kcueResultApi'

const props = defineProps({ year: { type: String, default: '' } })

const list = ref([])        // null = 서버에 20단계 SQL 없음
const loading = ref(false)
const pick = ref({})
const busy = ref('')
const msg = ref('')
const msgErr = ref(false)

function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function load() {
  if (!props.year) return
  loading.value = true
  try {
    list.value = (await staffOrphanResults(props.year)) || []
    const p = {}
    list.value.forEach((o) => { if (o.candidates.length === 1) p[o.app_key] = o.candidates[0].app_key })
    pick.value = p
  } catch (e) {
    list.value = /kcue_staff_orphan_results|Could not find|function/.test(String(e.message || '')) ? null : []
    if (list.value) { msg.value = e.message; msgErr.value = true }
  } finally {
    loading.value = false
  }
}

async function attach(o) {
  const to = pick.value[o.app_key]
  const c = o.candidates.find((x) => x.app_key === to)
  if (!c) return
  if (!window.confirm(`${o.known ? `${o.name} · ${o.univ}` : `학번 ${o.student_code}`}\n입력(${o.result || '발표 전'})을\n${c.univ} ${[c.track, c.dept].filter(Boolean).join(' · ')}\n지원으로 옮길까요?`)) return
  busy.value = o.app_key
  msg.value = ''
  try {
    await staffOrphanAttach(o.app_key, to)
    msg.value = '옮겼습니다. 통계에는 1분 안에 나타납니다.'
    msgErr.value = false
    await load()
  } catch (e) {
    msg.value = e.message || '옮기지 못했습니다.'
    msgErr.value = true
  } finally {
    busy.value = ''
  }
}

watch(() => props.year, load, { immediate: true })
defineExpose({ reload: load })
</script>
