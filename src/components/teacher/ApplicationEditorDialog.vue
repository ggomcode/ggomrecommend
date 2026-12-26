<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" @click.self="emit('close')">
      <form
        ref="panel"
        tabindex="-1"
        class="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
        @submit.prevent="submit"
        @keydown.esc="emit('close')"
      >
        <header class="border-b border-slate-100 px-6 py-4">
          <p class="m-0 text-xs font-semibold text-slate-400">{{ student.name }} 학생<template v-if="!student.is_enrolled"> · 졸업생</template></p>
          <h3 class="m-0 text-base font-bold text-slate-800">{{ creating ? '새 지원 등록' : '지원 내용 고치기' }}</h3>
        </header>

        <div class="flex flex-col gap-4 overflow-y-auto px-6 py-5">
          <fieldset class="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">
              대학
              <select v-model="univName" required class="rounded-lg border border-slate-200 py-2 pl-3 pr-8 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" @change="loadTracks(true)">
                <option value="">대학 고르기</option>
                <option v-for="u in univNames" :key="u" :value="u">{{ u }}</option>
              </select>
            </label>
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">
              전형
              <select v-model="trackId" required :disabled="!tracks.length" class="rounded-lg border border-slate-200 py-2 pl-3 pr-8 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:opacity-50">
                <option value="">{{ univName && !tracks.length ? '고를 수 있는 전형 없음' : '전형 고르기' }}</option>
                <option v-for="t in tracks" :key="t.id" :value="String(t.id)">{{ t.track_name }}{{ creating && !t.grad_allowed ? ' (재학생만)' : '' }}</option>
              </select>
            </label>
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500 sm:col-span-2">
              학과(모집단위)
              <input v-model="dept" type="text" :required="creating" placeholder="예: 컴퓨터공학과" class="rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </label>
          </fieldset>

          <fieldset v-if="creating" class="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">
              보호자 이름
              <input v-model="parentName" type="text" required autocomplete="off" class="rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </label>
            <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">
              보호자 연락처
              <input v-model="parentPhone" type="tel" required autocomplete="off" placeholder="010-0000-0000" class="rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </label>
          </fieldset>

          <div class="rounded-xl bg-slate-50 p-4">
            <p class="m-0 text-xs text-slate-500">
              내신 석차등급(관리자 등록값):
              <b class="text-slate-700">{{ student.gpa_overall != null ? `${student.gpa_overall}등급` : '없음' }}</b>
            </p>
            <label class="mt-3 flex flex-col gap-1 text-xs font-semibold text-slate-600">
              대학별 환산점수 {{ creating ? '' : '(비우면 석차등급으로 순위를 매깁니다)' }}
              <input v-model="score" type="number" step="0.001" min="0" :required="creating" placeholder="대학 기준으로 환산한 점수" class="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </label>
            <p class="m-0 mt-1 text-xs text-slate-400">값이 있으면 순위 산정에 이 점수를 먼저 씁니다. 저장하면 순위가 바로 다시 계산됩니다.</p>
          </div>
        </div>

        <footer class="flex justify-end gap-2 border-t border-slate-100 px-6 py-3">
          <button type="button" class="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50" @click="emit('close')">닫기</button>
          <button type="submit" :disabled="busy || !trackId" class="cursor-pointer rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {{ busy ? '저장 중…' : creating ? '등록' : '저장' }}
          </button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { homeroomUnivList, homeroomTrackList, homeroomAddApplication, homeroomEditApplication } from '../../api/homeroomDesk.js'
import { popup } from '../common/popup.js'
import { settleDepartment } from './applicationStatus.js'

const given = defineProps({
  /** 학생 { id, name, is_enrolled, gpa_overall, gpa_1_all, parent_name } */
  student: { type: Object, required: true },
  /** 고칠 지원 (없으면 새로 등록) */
  app: { type: Object, default: null },
  /** 새로 등록할 때 넣을 차수 id */
  roundId: { type: Number, default: null },
})
const emit = defineEmits(['close', 'saved'])

const creating = computed(() => !given.app)
const panel = ref(null)
const busy = ref(false)
const univNames = ref([])
const tracks = ref([])

const univName = ref(given.app?.univ_name || '')
const trackId = ref(given.app?.track_id ? String(given.app.track_id) : '')
const dept = ref(given.app?.department_name || '')
const parentName = ref(given.student.parent_name || '')
const parentPhone = ref('')
const defaultScore = given.student.gpa_overall ?? given.student.gpa_1_all ?? ''
const score = ref(given.app ? (given.app.univ_calc_score != null ? String(given.app.univ_calc_score) : '') : defaultScore)

async function loadTracks(reset) {
  if (reset) trackId.value = ''
  tracks.value = []
  if (!univName.value) return
  try {
    const list = await homeroomTrackList(univName.value)
    // 새로 등록할 때 졸업생은 졸업생 지원이 되는 전형만
    tracks.value = creating.value && !given.student.is_enrolled ? list.filter((t) => t.grad_allowed) : list
    if (reset && tracks.value.length === 1) trackId.value = String(tracks.value[0].id)
  } catch (e) {
    console.error('전형 목록 불러오기 실패:', e)
  }
}

async function submit() {
  if (!trackId.value) return
  const department = await settleDepartment(dept.value)
  if (department === null) return
  busy.value = true
  try {
    if (creating.value) {
      const value = Number(score.value || 0)
      await homeroomAddApplication({
        student_id: given.student.id,
        track_id: Number(trackId.value),
        round_id: given.roundId,
        department_name: department,
        manual_score: value,
        univ_calc_score: value,
        parent_name: parentName.value,
        parent_phone: parentPhone.value,
      })
    } else {
      await homeroomEditApplication(given.app.id, {
        univ_id: Number(trackId.value),
        department_name: department,
        univ_calc_score: score.value !== '' ? Number(score.value) : '',
      })
    }
    emit('saved')
  } catch (e) {
    await popup.tell({ title: '저장하지 못했습니다', message: e?.message || '저장 중 오류가 났습니다.', tone: 'fail' })
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  await nextTick()
  panel.value?.focus()
  try {
    univNames.value = [...new Set((await homeroomUnivList()).map((u) => u.univ_name).filter(Boolean))]
  } catch (e) {
    console.error('대학 목록 불러오기 실패:', e)
  }
  await loadTracks(false)
})
</script>
