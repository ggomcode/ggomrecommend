<template>
  <PanelDialog
    title="학교장추천 직접 입력 (관리자 직권)"
    subtitle="선발 일정이 끝났거나 결원이 생겼을 때 관리자가 학생에게 바로 배정·확정합니다."
    tone="indigo"
    width="max-w-xl"
    @close="emit('close')"
  >
    <div v-if="isLoading" class="py-12 text-center text-xs text-slate-400">
      <span class="mb-2 inline-block size-6 animate-spin rounded-full border-2 border-indigo-500/20 border-t-indigo-600"></span>
      <p class="m-0">학생과 대학 자료를 불러오는 중…</p>
    </div>

    <div v-else class="flex flex-col gap-5 text-xs font-semibold text-slate-700">
      <!-- 1. 학생 -->
      <section class="flex flex-col gap-1.5">
        <h4 class="m-0 text-xs font-bold">1. 학생 <span class="text-rose-500">*</span></h4>
        <div v-if="student" class="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/80 p-2.5">
          <p class="m-0">
            <strong class="text-sm text-slate-900">{{ student.decryptedName }}</strong>
            <span class="ml-1.5 font-mono text-slate-600">({{ student.student_code }})</span>
            <span class="ml-1 text-slate-500">{{ student.grade }}학년 {{ student.class_no }}반 {{ student.seq_no }}번</span>
            <span v-if="student.gpa_overall != null" class="ml-2 font-bold text-indigo-700">평균 {{ Number(student.gpa_overall).toFixed(2) }}등급</span>
          </p>
          <button type="button" class="cursor-pointer rounded border border-rose-200 bg-white px-2 py-1 font-bold text-rose-500 hover:text-rose-700" @click="student = null">다시 고르기</button>
        </div>
        <template v-else>
          <input v-model="studentQuery" type="search" placeholder="학번이나 이름으로 찾기" :class="FIELD" />
          <ul class="m-0 max-h-36 list-none divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 p-0">
            <li v-for="st in studentHits" :key="st.id">
              <button type="button" class="flex w-full cursor-pointer items-center justify-between gap-2 p-2 text-left hover:bg-indigo-50" @click="student = st">
                <span>
                  <strong class="text-slate-800">{{ st.decryptedName }}</strong>
                  <span class="ml-1.5 font-mono text-11 text-slate-400">{{ st.student_code }}</span>
                  <span class="ml-1.5 text-11 text-slate-500">({{ st.grade }}학년 {{ st.class_no }}반 {{ st.seq_no }}번)</span>
                </span>
                <span v-if="st.gpa_overall != null" class="text-11 font-bold text-indigo-600">{{ Number(st.gpa_overall).toFixed(2) }}등급</span>
              </button>
            </li>
            <li v-if="!studentHits.length" class="p-3 text-center text-slate-400">찾는 학생이 없습니다.</li>
          </ul>
        </template>
      </section>

      <!-- 2. 대학·전형 -->
      <section class="flex flex-col gap-1.5">
        <div class="flex justify-between items-center">
          <h4 class="m-0 text-xs font-bold">2. 대학과 전형 <span class="text-rose-500">*</span></h4>
          <button type="button" class="cursor-pointer text-11 font-semibold text-indigo-600 underline hover:text-indigo-800" @click="custom = !custom">
            {{ custom ? '목록에서 고르기' : '목록에 없는 대학 직접 쓰기' }}
          </button>
        </div>

        <template v-if="!custom">
          <input v-model="univQuery" type="search" placeholder="대학명이나 전형명으로 찾기 (예: 육군사관, 서울대)" :class="FIELD" />
          <div v-if="!univHits.length" class="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-amber-800">
            <span class="truncate">'{{ univQuery }}'에 맞는 대학·전형이 없습니다.</span>
            <button type="button" class="cursor-pointer whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700" @click="writeOwn">직접 쓰기로</button>
          </div>
          <select v-else v-model="univId" :class="[FIELD, 'cursor-pointer pr-8']">
            <option value="" disabled>대학과 전형을 고르세요 ({{ univHits.length }}개)</option>
            <option v-for="u in univHits" :key="u.id" :value="u.id">
              {{ u.univ_name }} [{{ u.track_name }}] {{ u.remarks_tag ? `[${u.remarks_tag}] ` : '' }}{{ u.has_quota ? `(정원 ${u.quota_limit}명 / 확정 ${u.currentRecCount}명)` : '(인원 제한 없음)' }}
            </option>
          </select>
          <p v-if="chosenUniv" class="m-0 flex items-center justify-between text-11 text-slate-500">
            <span>졸업생 지원: <strong>{{ chosenUniv.grad_allowed ? '가능' : '재학생 전용' }}</strong></span>
            <span v-if="chosenUniv.has_quota" class="font-bold" :class="noSeatLeft(chosenUniv) ? 'text-amber-600' : 'text-emerald-600'">
              정원 {{ chosenUniv.currentRecCount }} / {{ chosenUniv.quota_limit }}명
              {{ noSeatLeft(chosenUniv) ? '(정원 마감)' : `(남은 자리 ${chosenUniv.quota_limit - chosenUniv.currentRecCount}명)` }}
            </span>
          </p>
        </template>

        <div v-else class="grid grid-cols-2 gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-3">
          <label class="flex flex-col gap-1 text-11 font-bold">대학명 <span class="sr-only">(필수)</span>
            <input v-model="own.univ" type="text" placeholder="예: 경찰대학, 육군사관학교" :class="FIELD" />
          </label>
          <label class="flex flex-col gap-1 text-11 font-bold">전형명
            <input v-model="own.track" type="text" placeholder="예: 학교장추천" :class="FIELD" />
          </label>
          <label class="flex flex-col gap-1 text-11 font-bold">전형 유형
            <select v-model="own.type" :class="[FIELD, 'cursor-pointer pr-8']">
              <option v-for="t in ['기타', '교과', '종합']" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1 text-11 font-bold">정원 제한
            <select v-model="own.hasQuota" :class="[FIELD, 'cursor-pointer pr-8']">
              <option :value="false">제한 없음</option>
              <option :value="true">정원 있음</option>
            </select>
          </label>
          <label v-if="own.hasQuota" class="flex flex-col gap-1 text-11 font-bold">정원(명)
            <input v-model.number="own.quota" type="number" min="1" placeholder="예: 2" :class="FIELD" />
          </label>
          <label v-else class="flex cursor-pointer items-center gap-1.5 self-end pb-2">
            <input v-model="own.gradAllowed" type="checkbox" class="size-3.5 cursor-pointer rounded text-indigo-600" />
            졸업생 지원 허용
          </label>
        </div>
      </section>

      <!-- 3. 학과 / 4. 차수 / 확정 -->
      <label class="flex flex-col gap-1.5 font-bold">3. 지원 모집단위(학과)
        <input v-model="dept" type="text" placeholder="예: 경영학과, 인문계열" :class="FIELD" />
      </label>
      <div class="grid grid-cols-2 gap-3">
        <label class="flex flex-col gap-1.5 font-bold">4. 넣을 차수
          <select v-model.number="round" :class="[FIELD, 'cursor-pointer pr-8 font-bold text-indigo-700']">
            <option :value="0">사전 접수</option>
            <option v-for="n in totalRounds" :key="n" :value="roundBase + n">{{ roundLabel(roundBase + n) }} 접수</option>
          </select>
        </label>
        <label class="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-slate-50 p-2 font-bold">
          <input v-model="recommend" type="checkbox" class="size-4 cursor-pointer rounded text-indigo-600" />
          바로 추천 확정(선정)
        </label>
      </div>
      <p class="m-0 rounded-xl border border-amber-200/80 bg-amber-50 p-2.5 text-11 font-medium leading-relaxed text-amber-800">
        직권 입력은 관리자 서명으로 바로 반영되며, 학생·교사 화면의 추천 명단과 결과 보고서에도 그대로 나옵니다.
      </p>
    </div>

    <template #footer>
      <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-600" @click="emit('close')">취소</button>
      <button
        type="button"
        class="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
        :disabled="isSaving || !student || (custom ? !own.univ.trim() : !univId)"
        @click="submit"
      >{{ isSaving ? '등록 중…' : '직접 입력 확정' }}</button>
    </template>
  </PanelDialog>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import PanelDialog from '../../common/PanelDialog.vue'
import { popup } from '../../common/popup.js'
import { supabase } from '../../../utils/supabaseClient.js'
import { decryptText } from '../../../utils/cryptoUtils.js'
import { checkIsGraduate } from '../../../utils/ruralGraduationHelper.js'
import { roundLabel, filterByTerm } from '../../../utils/principalTerm.js'
import { resolveTrackYear, withTrackYear } from '../../../api/trackYearApi.js'
import { getTrackCategory } from '../../../utils/admissionTrackRules.js'
import {
  trackKey, mergeStudentPool, missingUniversityRows, recommendedCountByUniv,
  univChoices, findStudents, findUnivs, directApplication,
} from './directEntry.js'

const given = defineProps({
  term: { type: String, required: true },
  roundBase: { type: Number, required: true },
  totalRounds: { type: Number, required: true },
})
const emit = defineEmits(['close', 'saved'])

const FIELD = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400'

const isLoading = ref(true)
const isSaving = ref(false)
const students = ref([])
const univs = ref([])

const studentQuery = ref('')
const univQuery = ref('')
const student = ref(null)
const univId = ref('')
const dept = ref('')
const round = ref(given.roundBase + (given.totalRounds || 1))
const recommend = ref(true)
const custom = ref(false)
const own = reactive({ univ: '', track: '학교장추천', type: '기타', hasQuota: false, quota: null, gradAllowed: true })

const studentHits = computed(() => findStudents(students.value, studentQuery.value))
const univHits = computed(() => findUnivs(univs.value, univQuery.value))
const chosenUniv = computed(() => univs.value.find((u) => u.id === univId.value) || null)
const noSeatLeft = (u) => u.currentRecCount >= u.quota_limit

// 찾는 말을 바꿔 고른 대학이 목록에서 빠지면 고른 것도 지운다 (엉뚱한 대학 배정 방지)
watch(univQuery, () => {
  if (univId.value && !univHits.value.some((u) => u.id === univId.value)) univId.value = ''
})

function writeOwn() {
  custom.value = true
  own.univ = univQuery.value.trim()
}

async function withNames(list) {
  return Promise.all(list.map(async (s) => {
    let name = s.name
    if (name && name.startsWith('enc:')) {
      try { name = await decryptText(name) } catch { name = '학생' }
    }
    return { ...s, decryptedName: name }
  }))
}

async function loadStudents() {
  const [enrolled, profiles] = await Promise.all([
    supabase.from('enrolled_students')
      .select('id, name, student_code, grade, class_no, seq_no, is_enrolled, gpa_overall')
      .order('grade', { ascending: true }).order('class_no', { ascending: true }).order('seq_no', { ascending: true }),
    supabase.from('profiles')
      .select('id, name, student_code, grade, class_no, seq_no, is_enrolled, grad_year')
      .eq('role', 'student'),
  ])
  if (enrolled.error) throw enrolled.error
  students.value = await withNames(mergeStudentPool(enrolled.data, profiles.data, checkIsGraduate))
}

// 요강에는 있는데 대학 목록에 없는 전형은 대학 목록에 새로 넣는다 (사관학교 등도 고를 수 있게)
async function fetchUnivList() {
  const year = await resolveTrackYear('principal')
  const [univRes, regRes] = await Promise.all([
    supabase.from('universities').select('*').order('univ_name', { ascending: true }),
    withTrackYear(supabase.from('regional_recommendations').select('*'), year).order('univ_name', { ascending: true }),
  ])
  if (univRes.error) throw univRes.error
  const reg = filterByTerm(regRes.data, given.term)
  const list = filterByTerm(univRes.data, given.term)

  const missing = missingUniversityRows(reg, list, given.term, getTrackCategory)
  if (missing.length) {
    const { data, error } = await supabase.from('universities').insert(missing).select()
    if (!error && data) list.push(...data)
  }

  const { data: recApps } = await supabase.from('applications')
    .select('univ_id').eq('is_recommended', true).eq('is_abandoned', false)
  univs.value = univChoices(list, reg, recommendedCountByUniv(recApps))
}

onMounted(async () => {
  try {
    await loadStudents()
    await fetchUnivList()
  } catch (e) {
    console.error('직권 입력 자료 불러오기 실패:', e)
    await popup.tell({ title: '오류', message: '자료를 불러오는 중 오류가 발생했습니다: ' + (e.message || e), tone: 'fail' })
  } finally {
    isLoading.value = false
  }
})

/** 직접 쓴 대학: 목록 → DB 순으로 찾고, 없으면 새로 만든다 */
async function ownUniversity() {
  const name = own.univ.trim()
  const track = own.track.trim() || '학교장추천'
  const found = univs.value.find((u) => trackKey(u.univ_name, u.track_name) === trackKey(name, track))
  if (found) return found
  const { data: inDb } = await supabase.from('universities').select('*')
    .eq('univ_name', name).eq('track_name', track).eq('term_type', given.term).maybeSingle()
  if (inDb) return inDb
  const { data, error } = await supabase.from('universities').insert({
    univ_name: name,
    track_name: track,
    track_type: own.type || '기타',
    grad_allowed: own.gradAllowed,
    has_quota: own.hasQuota,
    quota_limit: own.hasQuota ? (Number(own.quota) || null) : null,
    csat_min: 'X',
    remarks: JSON.stringify({ is_custom: true, created_by: 'admin_extra_app' }),
    term_type: given.term,
  }).select().single()
  if (error) throw new Error('새 대학·전형을 만들지 못했습니다: ' + (error.message || error))
  return data
}

const warn = (message) => popup.tell({ title: '입력 확인', message, tone: 'plain' })

async function submit() {
  if (!student.value) return warn('학생을 골라 주세요.')
  if (custom.value && !own.univ.trim()) return warn('대학명을 입력해 주세요.')
  if (!custom.value && !univId.value) return warn('대학과 전형을 골라 주세요.')

  isSaving.value = true
  try {
    const un = custom.value ? await ownUniversity() : chosenUniv.value
    if (!un) return warn('고른 대학·전형 정보를 찾을 수 없습니다.')

    const st = student.value
    const rd = round.value
    const where = rd === 0 ? '사전 접수에' : `${roundLabel(rd)}에`
    const { data: existing } = await supabase.from('applications')
      .select('id, is_recommended, is_abandoned')
      .eq('student_id', st.id).eq('univ_id', un.id).eq('round', rd).maybeSingle()

    if (existing) {
      const ok = await popup.ask(existing.is_abandoned
        ? {
          title: '포기 이력 있음',
          message: `${st.decryptedName} 학생은 ${where} ${un.univ_name} 지원을 포기한 이력이 있습니다.\n포기를 풀고 새로 추천 배정할까요?`,
          yes: '포기 풀고 다시 배정',
          tone: 'caution',
        }
        : {
          title: '이미 지원 이력 있음',
          message: `${st.decryptedName} 학생은 이미 ${where} ${un.univ_name} (${un.track_name}) 지원 내역이 있습니다.\n내용을 덮어쓰고 계속할까요?`,
          yes: '덮어쓰기',
          tone: 'caution',
        })
      if (!ok) return
    }

    const deptName = dept.value.trim() || '-'
    const over = un.has_quota && un.quota_limit && recommend.value && un.currentRecCount >= un.quota_limit
    const lines = [
      `다음 학생의 학교장추천을 ${recommend.value ? '추천 확정(선정)' : '지원서 등록'}으로 넣을까요?`,
      '',
      `- 학생: ${st.decryptedName} (${st.student_code} / ${st.grade}학년 ${st.class_no}반)`,
      `- 대학: ${un.univ_name} (${un.track_name})${custom.value ? ' [목록 외 직접입력]' : ''}`,
      `- 학과: ${deptName}`,
      `- 차수: ${rd === 0 ? '사전 접수' : `${roundLabel(rd)} 접수`}`,
      `- 선발 상태: ${recommend.value ? '바로 추천 확정' : '대기(지원서만 등록)'}`,
    ]
    if (over) lines.push('', `주의: 이 대학은 정원(${un.quota_limit}명)이 이미 찼습니다 (${un.currentRecCount}/${un.quota_limit}명). 직권 배정으로 정원을 넘길 수 있습니다.`)
    if (!(await popup.ask({ title: '직접 입력 확인', message: lines.join('\n'), yes: '입력 확정' }))) return

    const payload = directApplication({ studentId: st.id, univId: un.id, round: rd, dept: deptName, recommend: recommend.value })
    const { error } = existing
      ? await supabase.from('applications').update(payload).eq('id', existing.id)
      : await supabase.from('applications').insert(payload)
    if (error) throw error

    emit('saved', `${st.decryptedName} 학생의 ${un.univ_name} (${un.track_name}) 학교장추천을 넣었습니다.`)
  } catch (e) {
    console.error('직권 입력 실패:', e)
    await popup.tell({ title: '오류', message: '직접 입력 중 오류가 발생했습니다: ' + (e.message || e), tone: 'fail' })
  } finally {
    isSaving.value = false
  }
}
</script>
