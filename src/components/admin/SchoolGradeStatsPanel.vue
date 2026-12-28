<template>
  <div class="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 m-0">📊 학년도별 1·2·3학년 학급 수 · 학생 수</p>
        <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
          학년도는 <b>학교 학년도</b>입니다 (예: 2026학년도 3학년 = 2027대입). 3학년 값은 대입 통계의 '전체 재학생'·지원율 분모로도 씁니다.<br>
          <b>정보공시</b>(3학년): 대학별 % 인원제한 환산 기준입니다. 비워 두면 3학년 학생 수를 그대로 씁니다.<br>
          저장하면 그 학년도의 학급 수만큼 반이 생기고, 아직 없는 반은 <b>교사 로그인 계정(teacher_학년_반)</b>을 새로 만듭니다.
          학급 수가 줄어든 학년도에서는 넘치는 반이 보이지 않습니다 (계정은 다른 학년도를 위해 남겨 둠).
        </p>
      </div>
      <button type="button" @click="addYear" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">＋ 학년도 추가</button>
    </div>

    <div class="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
      <label for="new-teacher-pw" class="font-bold text-slate-700">새 교사 계정 초기 비밀번호</label>
      <input id="new-teacher-pw" v-model="nextPassword" type="text" autocomplete="off" spellcheck="false" placeholder="4자 이상"
        class="w-36 px-2 py-1 rounded border border-slate-300 bg-white font-mono" @keydown.enter="savePassword" />
      <button type="button" :disabled="pwBusy || String(nextPassword).trim() === savedPassword" @click="savePassword"
        class="px-2.5 py-1 rounded bg-slate-700 text-white font-bold disabled:opacity-40">{{ pwBusy ? '저장 중…' : '저장' }}</button>
      <span v-if="pwMsg" class="font-bold" :class="pwMsg.startsWith('❌') ? 'text-rose-600' : 'text-emerald-600'">{{ pwMsg }}</span>
      <span class="text-slate-500">관리자만 보고 바꿀 수 있습니다. 새로 만드는 계정에만 쓰이고, 이미 있는 계정의 비밀번호는 바뀌지 않습니다.</span>
    </div>

    <p v-if="loadFailure" class="text-xs font-bold text-rose-600 m-0">{{ loadFailure }}</p>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-xs border-collapse min-w-160">
        <thead class="bg-slate-50 text-slate-600">
          <tr>
            <th rowspan="2" class="px-2 py-1.5 border border-slate-200 font-bold w-32">학년도</th>
            <th v-for="g in GRADES" :key="g" :colspan="g === 3 ? 3 : 2" class="px-2 py-1 border border-slate-200 font-bold">{{ g }}학년</th>
            <th rowspan="2" class="px-2 py-1.5 border border-slate-200 font-bold w-36">저장</th>
          </tr>
          <tr>
            <template v-for="g in GRADES" :key="`h${g}`">
              <th class="px-1 py-1 border border-slate-200 font-semibold">학급 수</th>
              <th class="px-1 py-1 border border-slate-200 font-semibold">학생 수</th>
              <th v-if="g === 3" class="px-1 py-1 border border-slate-200 font-semibold text-amber-700" title="대학별 % 인원제한 환산 기준. 비우면 3학년 학생 수">정보공시</th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!rows.length">
            <td colspan="9" class="px-2 py-4 text-center text-slate-400 border border-slate-200">{{ isLoading ? '불러오는 중…' : '등록된 학년도가 없습니다. [＋ 학년도 추가]를 누르세요.' }}</td>
          </tr>
          <tr v-for="r in rows" :key="r.key" :class="Number(r.year) === seniorYear ? 'bg-blue-50/40' : ''">
            <td class="px-2 py-1 border border-slate-200 text-center">
              <input v-if="r.isNew" v-model="r.year" type="text" inputmode="numeric" maxlength="4" placeholder="예: 2027"
                class="w-20 px-1.5 py-1 rounded border border-slate-300 text-center font-mono" />
              <b v-else>{{ r.year }}학년도</b>
              <span class="block text-10 text-slate-400">{{ /^\d{4}$/.test(String(r.year)) ? `3학년 = ${Number(r.year) + 1}대입` : '' }}</span>
              <span v-if="Number(r.year) === seniorYear" class="block text-10 font-bold text-blue-600">지금 학년도</span>
            </td>
            <template v-for="g in GRADES" :key="`c${g}`">
              <td class="px-1 py-1 border border-slate-200 text-center">
                <input v-model="r.v[g].c" type="number" min="0" max="30" placeholder="반"
                  class="w-14 px-1 py-1 rounded border border-slate-300 text-center" @keydown.enter="save(r)" />
              </td>
              <td class="px-1 py-1 border border-slate-200 text-center">
                <input v-model="r.v[g].s" type="number" min="0" max="5000" placeholder="명"
                  class="w-16 px-1 py-1 rounded border border-slate-300 text-center" @keydown.enter="save(r)" />
              </td>
              <td v-if="g === 3" class="px-1 py-1 border border-slate-200 text-center bg-amber-50/30">
                <input v-model="r.v[3].d" type="number" min="0" max="5000" :placeholder="r.v[3].s !== '' && r.v[3].s != null ? String(r.v[3].s) : '명'"
                  :title="'비우면 3학년 학생 수(' + (r.v[3].s || '-') + '명)를 씁니다'"
                  class="w-16 px-1 py-1 rounded border border-amber-300 text-center placeholder:text-slate-300" @keydown.enter="save(r)" />
              </td>
            </template>
            <td class="px-2 py-1 border border-slate-200 text-center whitespace-nowrap">
              <button type="button" :disabled="!!busy" @click="save(r)"
                class="px-2.5 py-1 rounded text-white font-bold disabled:opacity-40" :class="isDirty(r) ? 'bg-blue-600' : 'bg-slate-400'"
                :title="isDirty(r) ? '' : '바뀐 값은 없지만, 다시 저장하면 빠진 교사 계정을 만듭니다'">{{ busy === r.key ? progress || '저장 중…' : '저장' }}</button>
              <span v-if="savedKey === r.key" class="ml-1.5 text-emerald-600 font-bold">✓</span>
              <span v-if="r.note" class="block text-10 text-emerald-700 whitespace-normal">{{ r.note }}</span>
              <span v-if="r.error" class="block text-10 text-rose-600 whitespace-normal">{{ r.error }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="text-10 text-slate-400 m-0 mt-1">한 학년의 학급 수·학생 수를 모두 비우고 저장하면 그 학년 값이 지워집니다 (그 학년도는 등록된 반을 모두 보여 줌).</p>
    </div>

    <!-- 3학년 반별 학생 수 (대입 통계에서 학급을 골랐을 때 '○반 재학생' 인원) -->
    <div class="pt-3 border-t border-slate-100 space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <p class="text-sm font-bold text-slate-900 m-0">👥 3학년 반별 학생 수</p>
        <select v-model="ccYear" @change="loadClassCounts" class="text-xs px-2 py-1 rounded border border-slate-300 bg-white font-bold" style="min-width: 7.5rem">
          <option v-for="y in ccYearOptions" :key="y" :value="y">{{ y }}학년도</option>
        </select>
        <span class="text-11 text-slate-500">대입 통계에서 학급을 고르면 이 인원이 '○반 재학생'으로 나옵니다.</span>
      </div>
      <p class="text-11 text-slate-500 m-0 leading-relaxed">
        비워 두면 <b>지금 학년도</b>는 학생 관리 명단의 3학년 재학생을 반별로 세어 씁니다 (회색 숫자). 지난 학년도는 입력해야 나옵니다.
      </p>
      <div v-if="ccLoading" class="text-xs text-slate-400">불러오는 중…</div>
      <template v-else>
        <div class="flex flex-wrap gap-1.5">
          <label v-for="c in ccClassNos" :key="c" class="flex flex-col items-center text-10 font-bold text-slate-600">
            {{ c }}반
            <input v-model="ccInputs[c]" type="number" min="0" max="100" :placeholder="ccRoster[c] != null ? String(ccRoster[c]) : '명'"
              class="w-14 mt-0.5 px-1 py-1 rounded border border-slate-300 text-center text-xs placeholder:text-slate-400" @keydown.enter="saveClassCounts" />
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-11">
          <button type="button" :disabled="ccBusy" @click="saveClassCounts"
            class="px-3 py-1 rounded bg-blue-600 text-white font-bold disabled:opacity-40">{{ ccBusy ? '저장 중…' : '반별 학생 수 저장' }}</button>
          <span class="text-slate-500">입력 합계 <b class="text-slate-800">{{ ccSum }}명</b><template v-if="ccTotal"> / 3학년 학생 수 {{ ccTotal }}명</template></span>
          <span v-if="ccTotal && ccSum && ccSum !== ccTotal" class="text-amber-600 font-bold">합계가 3학년 학생 수와 다릅니다</span>
          <span v-if="ccMsg" class="font-bold" :class="ccMsg.startsWith('❌') ? 'text-rose-600' : 'text-emerald-600'">{{ ccMsg }}</span>
        </div>
      </template>
    </div>

    <!-- % 인원 재계산 (정보공시 학생 수 기준) -->
    <div class="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <p class="text-xs text-slate-500 m-0 flex-1 leading-relaxed">
        <template v-if="disclosure.count">
          정보공시 학생 수: <b class="text-slate-800">{{ disclosure.schoolYear }}학년도 3학년 {{ disclosure.count }}명</b>
          <span class="text-slate-400">({{ disclosure.source === 'disclosure' ? '정보공시 입력값' : '정보공시 칸이 비어 3학년 학생 수 사용' }})</span><br>
        </template>
        <span v-else class="text-amber-600">⚠️ {{ disclosure.schoolYear }}학년도 3학년 학생 수·정보공시 학생 수가 없어 % 인원제한은 무제한으로 처리됩니다.<br></span>
        숫자를 바꾼 뒤 버튼을 누르면 <b>대학별 % 인원제한</b>(예: 3%, 11%)을 이 인원 기준 명수로 다시 계산합니다 (소수점 올림, 예: 325명 × 3% → 10명).
      </p>
      <button
        type="button"
        :disabled="syncLoading || !disclosure.count"
        @click="doSyncPercentQuotas"
        class="text-xs font-bold text-white border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
        :class="syncLoading || !disclosure.count ? 'bg-slate-300 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700'"
      >
        {{ syncLoading ? '재계산 중…' : '🔄 % 인원 재계산 동기화' }}
      </button>
    </div>
    <p v-if="syncResult" class="text-xs m-0 whitespace-pre-line" :class="syncResult.startsWith('❌') ? 'text-red-600' : 'text-emerald-700'">{{ syncResult }}</p>
  </div>
</template>

<script setup>
// 관리자 > 학교 설정: 학년도별 1·2·3학년 학급 수·학생 수 (서버 school_grade_stats, 3학년은 대입 통계와 같이 저장)
//  저장 → 그 학년도 학급 수만큼 교사 계정(teacher_학년_반)이 없으면 만듦 + 졸업생 학급 계정(teacher_0_0)
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../../utils/supabaseClient'
import { getGradeStats, saveGradeStats, disclosureFromStats, getTeacherInitialPassword, setTeacherInitialPassword, getClassStudentCounts, saveClassStudentCounts } from '../../api/schoolClassesApi'
import { listClassRooms, saveClassRoom, setDisclosureCount, syncRegionalToUniversities } from '../../api/selectionDesk.js'
import { getSeniorSchoolYear } from '../../utils/academicYear'

const emit = defineEmits(['saved', 'password-changed'])

const GRADES = [3, 2, 1]
const seniorYear = getSeniorSchoolYear()

const rows = ref([])
const isLoading = ref(false)
const loadFailure = ref('')
const busy = ref('')
const progress = ref('')
const savedKey = ref('')
const nextPassword = ref('')
const savedPassword = ref('')
const pwBusy = ref(false)
const pwMsg = ref('')

async function loadPassword() {
  savedPassword.value = await getTeacherInitialPassword()
  nextPassword.value = savedPassword.value
}

async function savePassword() {
  const pw = String(nextPassword.value || '').trim()
  pwMsg.value = ''
  if (pw.length < 4) { pwMsg.value = '❌ 4자 이상 입력하세요'; return false }
  if (pw === savedPassword.value) return true
  pwBusy.value = true
  try {
    savedPassword.value = await setTeacherInitialPassword(pw)
    nextPassword.value = savedPassword.value
    pwMsg.value = '✓ 저장됨'
    setTimeout(() => { pwMsg.value = '' }, 2000)
    emit('password-changed', savedPassword.value)
    return true
  } catch (e) {
    pwMsg.value = '❌ ' + e.message
    return false
  } finally {
    pwBusy.value = false
  }
}
const disclosure = ref(disclosureFromStats([], seniorYear))
const syncLoading = ref(false)
const syncResult = ref('')
let seq = 0

const emptyV = () => ({ 1: { c: '', s: '' }, 2: { c: '', s: '' }, 3: { c: '', s: '', d: '' } })
const snap = (v) => JSON.stringify([1, 2, 3].map((g) => [String(v[g].c ?? ''), String(v[g].s ?? ''), String(v[g].d ?? '')]))

function toRows(list) {
  const byYear = new Map()
  for (const s of list || []) {
    const y = String(s.school_year)
    if (!byYear.has(y)) byYear.set(y, emptyV())
    byYear.get(y)[s.grade] = { c: s.class_count ?? '', s: s.student_count ?? '', ...(Number(s.grade) === 3 ? { d: s.disclosure_count ?? '' } : {}) }
  }
  return [...byYear.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))   // 최근 학년도가 위로
    .map(([y, v]) => ({ key: `y${y}`, year: y, isNew: false, v, orig: snap(v), error: '', note: '' }))
}
const isDirty = (r) => r.isNew || snap(r.v) !== r.orig

async function load() {
  isLoading.value = true
  loadFailure.value = ''
  try {
    const list = await getGradeStats()
    rows.value = toRows(list)
    disclosure.value = disclosureFromStats(list, seniorYear)
  } catch (e) {
    loadFailure.value = e.message
  } finally {
    isLoading.value = false
  }
}
// ── 3학년 반별 학생 수 ──
const ccYear = ref(String(seniorYear))
const ccInputs = ref({})
const ccRoster = ref({})
const ccLoading = ref(false)
const ccBusy = ref(false)
const ccMsg = ref('')
const ccYearOptions = computed(() => {
  const ys = new Set(rows.value.filter((r) => !r.isNew && /^\d{4}$/.test(String(r.year))).map((r) => String(r.year)))
  ys.add(String(seniorYear))
  return [...ys].sort((a, b) => Number(b) - Number(a))
})
const ccRow = computed(() => rows.value.find((r) => !r.isNew && String(r.year) === ccYear.value))
const ccClassNos = computed(() => {
  const n = countOf(ccRow.value?.v?.[3]?.c)
  const keys = [...Object.keys(ccInputs.value), ...Object.keys(ccRoster.value)].map(Number).filter((k) => k > 0)
  const max = Math.max(n, ...keys, 0) || 11
  return Array.from({ length: max }, (_, i) => i + 1)
})
const ccTotal = computed(() => countOf(ccRow.value?.v?.[3]?.s))
const ccSum = computed(() => ccClassNos.value.reduce((sum, c) => {
  const v = ccInputs.value[c]
  const n = v === '' || v == null ? Number(ccRoster.value[c] || 0) : Number(v)
  return sum + (Number.isFinite(n) ? n : 0)
}, 0))

async function loadClassCounts() {
  ccLoading.value = true
  ccMsg.value = ''
  try {
    const res = await getClassStudentCounts(ccYear.value, 3)
    const m = res?.manual || {}
    ccInputs.value = Object.fromEntries(Object.entries(m).map(([k, v]) => [Number(k), String(v)]))
    ccRoster.value = res?.roster || {}
    if (!res) ccMsg.value = '❌ 서버에 반별 학생 수 기능이 아직 없습니다 (class_student_counts.sql 실행 필요)'
  } finally {
    ccLoading.value = false
  }
}

async function saveClassCounts() {
  ccBusy.value = true
  ccMsg.value = ''
  try {
    const res = await saveClassStudentCounts(ccYear.value, 3, ccInputs.value)
    ccInputs.value = Object.fromEntries(Object.entries(res?.manual || {}).map(([k, v]) => [Number(k), String(v)]))
    ccRoster.value = res?.roster || {}
    ccMsg.value = '✓ 저장됨'
    setTimeout(() => { ccMsg.value = '' }, 2000)
  } catch (e) {
    ccMsg.value = '❌ ' + e.message
  } finally {
    ccBusy.value = false
  }
}

onMounted(() => { load(); loadPassword(); loadClassCounts() })
defineExpose({ reload: load })

function addYear() {
  const years = rows.value.map((r) => Number(r.year)).filter(Boolean)
  const next = years.length ? Math.max(...years) + 1 : seniorYear
  const v = emptyV()
  // 바로 앞 학년도 값을 미리 채움 (대부분 비슷하므로)
  const prev = rows.value.find((r) => Number(r.year) === next - 1)
  if (prev) for (const g of [1, 2]) v[g] = { ...prev.v[g] }
  if (prev) v[3] = { ...prev.v[3], d: '' }   // 정보공시 학생 수는 해마다 다르므로 비워 둠
  rows.value.unshift({ key: `n${++seq}`, year: String(next), isNew: true, v, orig: '', error: '', note: '' })
}

function countOf(val) {
  if (val === '' || val == null) return 0
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : 0
}

async function save(r) {
  r.error = ''
  r.note = ''
  if (!/^\d{4}$/.test(String(r.year))) { r.error = '학년도를 4자리로 입력하세요.'; return }
  if (r.isNew && rows.value.some((x) => x !== r && !x.isNew && x.year === String(r.year))) { r.error = '이미 있는 학년도입니다.'; return }
  for (const g of [1, 2, 3]) {
    const c = r.v[g].c
    if (c !== '' && c != null && !(Number.isInteger(Number(c)) && Number(c) >= 0 && Number(c) <= 30)) { r.error = `${g}학년 학급 수는 0~30 사이 정수로 입력하세요.`; return }
  }

  busy.value = r.key
  progress.value = ''
  try {
    // 1) 새로 만들 교사 계정 확인 (비밀번호가 필요하므로 저장 전에)
    const existing = await listClassRooms()
    const have = new Set(existing.map((c) => `${Number(c.grade)}-${Number(c.class_no)}`))
    const missing = []
    for (const g of [1, 2, 3]) {
      for (let c = 1; c <= countOf(r.v[g].c); c++) if (!have.has(`${g}-${c}`)) missing.push([g, c])
    }
    if (!have.has('0-0')) missing.push([0, 0])
    const pw = String(nextPassword.value || '').trim()
    if (missing.length && pw.length < 4) {
      r.error = `새로 만들 교사 계정이 ${missing.length}개 있습니다. 위 '새 교사 계정 초기 비밀번호'(4자 이상)를 입력한 뒤 다시 저장하세요.`
      return
    }
    // 입력한 초기 비밀번호를 서버에 기억 (다음부터 자동으로 채워짐)
    if (missing.length && pw !== savedPassword.value && !(await savePassword())) {
      r.error = '초기 비밀번호를 저장하지 못했습니다: ' + pwMsg.value.replace(/^❌\s*/, '')
      return
    }

    // 2) 학급 수·학생 수 저장
    const list = await saveGradeStats(r.year, [1, 2, 3].map((g) => ({ grade: g, class_count: r.v[g].c, student_count: r.v[g].s, disclosure_count: g === 3 ? r.v[3].d : undefined })))

    // 3) 교사 계정 만들기
    let made = 0
    const failed = []
    for (const [g, c] of missing) {
      progress.value = `계정 ${made + failed.length + 1}/${missing.length}…`
      try {
        await saveClassRoom(g, c, { teacher_name: g === 0 ? '졸업생 담당' : `${g}학년 ${c}반 담임`, password: pw })
        made++
      } catch (e) {
        failed.push(g === 0 ? '졸업생' : `${g}-${c}`)
      }
    }

    // 4) 지금 학년도면 다른 화면이 쓰는 설정값(교사 화면 반 목록 · 정보공시 재학생 수)도 맞춤
    if (Number(r.year) === seniorYear && supabase) {
      if (countOf(r.v[3].c) > 0) {
        await supabase.from('config').upsert({ key: 'class_count', value: String(countOf(r.v[3].c)) })
        localStorage.setItem('ggs_class_count', String(countOf(r.v[3].c)))
      }
      const eff = disclosureFromStats(list, seniorYear)
      if (eff.count) await setDisclosureCount(eff.count)
    }

    const keepNew = rows.value.filter((x) => x.isNew && x !== r)
    rows.value = [...keepNew, ...toRows(list)]
    disclosure.value = disclosureFromStats(list, seniorYear)
    const saved = rows.value.find((x) => x.key === `y${r.year}`)
    if (saved) {
      if (made) saved.note = `교사 계정 ${made}개를 새로 만들었습니다.`
      if (failed.length) saved.error = `계정을 만들지 못한 반: ${failed.join(', ')} (다시 저장하면 재시도)`
    }

    savedKey.value = `y${r.year}`
    setTimeout(() => { savedKey.value = '' }, 2000)
    emit('saved', { schoolYear: Number(r.year), created: made })
  } catch (e) {
    r.error = e.message
  } finally {
    busy.value = ''
    progress.value = ''
  }
}

async function doSyncPercentQuotas() {
  if (!disclosure.value.count) return
  syncLoading.value = true
  syncResult.value = ''
  try {
    const res = await syncRegionalToUniversities()
    const updated = res.updatedCount || 0
    const created = res.count || 0
    syncResult.value = (updated > 0 || created > 0)
      ? '✅ 완료: 신규 ' + created + '건 등록, 기존 ' + updated + '건 업데이트.\n대학 설정 탭과 결과 보고서를 새로고침하면 적용됩니다.'
      : '업데이트할 항목이 없습니다. (엑셀 데이터가 없거나 이미 최신 상태)'
    if (res.percentWarnings && res.percentWarnings.length > 0) {
      syncResult.value += '\n⚠️ 처리 안된 항목:\n' + res.percentWarnings.join('\n')
    }
  } catch (e) {
    syncResult.value = '❌ 오류: ' + (e.message || '동기화 중 오류 발생')
  } finally {
    syncLoading.value = false
  }
}
</script>
