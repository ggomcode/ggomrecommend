<template>
  <div class="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm space-y-3">
    <div class="flex items-start justify-between flex-wrap gap-2">
      <div>
        <p class="text-sm font-bold text-slate-800 m-0">3. 합불 입력 본인 확인(패턴) 관리</p>
        <p class="text-xs text-slate-500 m-0 mt-0.5 leading-relaxed">
          학생이 합불 입력 화면에서 정한 패턴과 등록된 브라우저를 관리합니다. 학생이 패턴을 잊었다면 [초기화]를 누르세요.
          초기화하면 그 학생은 다음 접속 때 연락처 확인 · 지원 대학 퀴즈 · 패턴 설정을 처음부터 다시 합니다.
        </p>
      </div>
      <span class="text-xs text-slate-500">패턴 설정 {{ isGraduate ? '졸업생' : '재학생' }} <strong class="text-slate-800">{{ list.length }}</strong>명</span>
    </div>

    <!-- 재학생 / 졸업생 탭 (목록 조회 · 초기화 입력 모두 이 구분을 따름) -->
    <div class="inline-grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
      <button v-for="t in KIND_TABS" :key="t.key" type="button" @click="setKind(t.key)"
        class="px-4 py-1.5 rounded-lg text-xs font-bold border-none cursor-pointer"
        :class="kind === t.key ? 'bg-white text-indigo-700 shadow-sm' : 'bg-transparent text-slate-500'">{{ t.label }}</button>
    </div>

    <form class="flex items-center gap-2 flex-wrap" @submit.prevent="load">
      <input
        v-if="isGraduate" v-model="queryYear" type="text" inputmode="numeric" maxlength="4" placeholder="고3이었던 해 (예: 2025)"
        class="w-40 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
      <input
        v-model="query" type="text" :placeholder="isGraduate ? '고3 때 학번 또는 이름 (비우면 전체)' : '학번 또는 이름으로 검색 (비우면 전체)'"
        class="flex-1 min-w-40 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
      <button type="submit" :disabled="isLoading"
        class="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 text-white border-none cursor-pointer disabled:opacity-50">{{ isLoading ? '조회 중...' : '조회' }}</button>
    </form>

    <p v-if="error" class="text-xs font-bold text-rose-600 m-0 p-2.5 rounded-xl bg-rose-50 border border-rose-200">{{ error }}</p>

    <div v-if="isLoaded && list.length === 0" class="text-xs text-slate-400 py-3 text-center">패턴을 설정한 {{ isGraduate ? '졸업생' : '재학생' }}이 없습니다.</div>
    <div v-else-if="list.length" class="overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-slate-200">
      <table class="w-full text-xs border-collapse">
        <thead class="bg-slate-100 text-slate-700 sticky top-0">
          <tr>
            <th v-if="isGraduate" class="px-3 py-2 text-left font-bold">고3 학년도</th>
            <th class="px-3 py-2 text-left font-bold">{{ isGraduate ? '고3 때 학번' : '학번' }}</th>
            <th class="px-3 py-2 text-left font-bold">이름</th>
            <th class="px-3 py-2 text-center font-bold">등록 브라우저</th>
            <th class="px-3 py-2 text-left font-bold">마지막 접속</th>
            <th class="px-3 py-2 text-left font-bold">패턴 설정일</th>
            <th class="px-3 py-2 text-center font-bold w-32">관리</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <template v-for="s in list" :key="s.student_code">
            <tr>
              <td v-if="isGraduate" class="px-3 py-1.5 font-mono font-bold text-slate-800">{{ s.student_code.slice(0, 4) }}</td>
              <td class="px-3 py-1.5 font-mono font-bold text-slate-800">{{ isGraduate ? s.student_code.slice(4) : s.student_code }}</td>
              <td class="px-3 py-1.5 text-slate-700">{{ s.name || '-' }}</td>
              <td class="px-3 py-1.5 text-center">
                <button type="button" @click="toggle(s)" class="px-2 py-0.5 rounded-lg border border-slate-200 bg-white text-11 font-bold text-indigo-700 cursor-pointer hover:bg-indigo-50">
                  {{ s.devices }}개 {{ openCode === s.student_code ? '▲' : '▼' }}
                </button>
                <span v-if="s.blocked > 0" class="ml-1 px-1.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-10 font-bold text-amber-800" title="최근 7일 동안 등록 가능한 2개를 넘어 새 브라우저로 들어오려던 횟수">3번째 시도 {{ s.blocked }}회</span>
              </td>
              <td class="px-3 py-1.5 text-slate-500">{{ fmt(s.last_used_at) }}</td>
              <td class="px-3 py-1.5 text-slate-500">{{ fmt(s.set_at) }}</td>
              <td class="px-3 py-1.5 text-center">
                <button type="button" :disabled="busyCode === s.student_code" @click="reset(s)"
                  class="px-2.5 py-1 rounded-lg border border-rose-200 text-11 font-bold text-rose-600 bg-white hover:bg-rose-50 cursor-pointer disabled:opacity-50">전체 초기화</button>
              </td>
            </tr>
            <tr v-if="openCode === s.student_code">
              <td :colspan="isGraduate ? 7 : 6" class="px-3 py-2 bg-slate-50">
                <p v-if="devLoading" class="text-11 text-slate-400 m-0">불러오는 중...</p>
                <p v-else-if="devices.length === 0" class="text-11 text-slate-400 m-0">등록된 브라우저가 없습니다.</p>
                <ul v-else class="m-0 p-0 list-none space-y-1">
                  <li v-for="d in devices" :key="d.device_id" class="flex items-center gap-2 text-11 text-slate-600">
                    <span class="font-bold text-slate-800">{{ describeUa(d.user_agent) }}</span>
                    <span class="text-slate-400">등록 {{ fmt(d.created_at) }} · 마지막 {{ fmt(d.last_used_at) }}</span>
                    <span v-if="d.swapped_at" class="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold" :title="'학생이 본인 확인 후 같은 종류 브라우저를 새로 바꿔 등록함 (7일에 1번)'">바꿔 등록 {{ fmt(d.swapped_at) }}</span>
                    <button type="button" @click="removeDevice(s, d)"
                      class="ml-auto px-2 py-0.5 rounded-lg border border-rose-200 text-11 font-bold text-rose-600 bg-white hover:bg-rose-50 cursor-pointer">이 브라우저 삭제</button>
                  </li>
                </ul>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <details class="text-xs text-slate-500">
      <summary class="cursor-pointer font-bold text-slate-600">아직 패턴을 설정하지 않은 {{ isGraduate ? '졸업생' : '재학생' }}의 초기화</summary>
      <form class="mt-2 flex items-center gap-2 flex-wrap" @submit.prevent="resetByCode">
        <input v-if="isGraduate" v-model="manualYear" type="text" inputmode="numeric" maxlength="4" placeholder="고3이었던 해 (예: 2025)"
          class="w-40 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input v-model="manualCode" type="text" inputmode="numeric" maxlength="5" :placeholder="isGraduate ? '고3 때 학번 5자리' : '학번 5자리'"
          class="w-32 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" :disabled="!manualFull"
          class="px-3 py-2 rounded-xl text-xs font-bold border border-slate-300 bg-white cursor-pointer disabled:opacity-50">잠금·시도 기록 지우기</button>
      </form>
      <p v-if="isGraduate" class="m-0 mt-1">고3이었던 해는 졸업한 해가 아니라 <strong>고3으로 다닌 해</strong>입니다. (예: 2025학년도 고3(2026년 1월 졸업) → 2025)</p>
      <p class="m-0 mt-1">{{ isGraduate ? '이름·퀴즈 확인에 실패해' : '연락처·이름 확인에 실패해' }} 잠긴 학생을 바로 풀어 줄 때도 사용합니다.</p>
    </details>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { staffStudentAuthList, staffStudentAuthReset, staffStudentDevices, staffStudentDeviceRemove } from '../../api/kcueResultApi'
import { popup } from '../common/popup.js'

// 재학생(5자리) / 졸업생(9자리 = 고3 학년도 4 + 학번 5)
const KIND_TABS = [{ key: 'enrolled', label: '재학생' }, { key: 'graduate', label: '🎓 졸업생' }]
const kind = ref('enrolled')
const isGraduate = computed(() => kind.value === 'graduate')
const query = ref('')
const queryYear = ref('')
const manualYear = ref('')
const list = ref([])
const isLoading = ref(false)
const isLoaded = ref(false)
const error = ref('')
const busyCode = ref('')
const manualCode = ref('')
const openCode = ref('')
const devices = ref([])
const devLoading = ref(false)

// 접속 환경(user-agent)을 사람이 읽을 수 있게
function describeUa(ua) {
  const u = String(ua || '')
  if (!u) return '알 수 없음'
  const os = /iPhone|iPad|iPod/.test(u) ? '아이폰' : /Android/.test(u) ? '안드로이드' : /Windows/.test(u) ? '윈도우' : /Mac OS X/.test(u) ? '맥' : '기타'
  const app = /KAKAOTALK/i.test(u) ? '카카오톡'
    : /NAVER/i.test(u) ? '네이버앱'
    : /Instagram|FBAN|FBAV/i.test(u) ? 'SNS 앱'
    : /SamsungBrowser/i.test(u) ? '삼성인터넷'
    : /EdgA|EdgiOS|Edg\//.test(u) ? '엣지'
    : /CriOS|Chrome/.test(u) ? '크롬'
    : /FxiOS|Firefox/.test(u) ? '파이어폭스'
    : /Safari/.test(u) ? '사파리' : '브라우저'
  return os + ' · ' + app
}

async function loadDevices(code) {
  devLoading.value = true
  try {
    const res = await staffStudentDevices(code)
    devices.value = Array.isArray(res) ? res : []
  } catch (e) {
    devices.value = []
    error.value = e.message || '브라우저 목록을 불러오지 못했습니다.'
  } finally {
    devLoading.value = false
  }
}

async function toggle(s) {
  if (openCode.value === s.student_code) { openCode.value = ''; return }
  openCode.value = s.student_code
  devices.value = []
  await loadDevices(s.student_code)
}

async function removeDevice(s, d) {
  const msg = `${codeText(s.student_code)}${s.name ? ' ' + s.name : ''} 학생의 ${describeUa(d.user_agent)} 브라우저를 삭제할까요?

그 브라우저는 다음에 패턴을 다시 그려야 들어올 수 있고, 이 학생의 현재 로그인은 모두 끊깁니다.`
  let ok = false
  try { ok = !!(await popup.ask({ title: '브라우저 삭제', message: msg })) } catch (e) { ok = window.confirm(msg) }
  if (!ok) return
  error.value = ''
  try {
    await staffStudentDeviceRemove(s.student_code, d.device_id)
    await loadDevices(s.student_code)
    await refreshKeepOpen()
  } catch (e) {
    error.value = e.message || '삭제하지 못했습니다.'
  }
}

async function refreshKeepOpen() {
  const keep = openCode.value
  await load()
  openCode.value = keep
}

function fmt(v) {
  if (!v) return '-'
  const d = new Date(v)
  if (isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

async function load() {
  isLoading.value = true
  error.value = ''
  try {
    // 졸업생: 학년도 + 학번(숫자)이면 9자리 앞부분으로, 이름이면 이름으로 찾고 학년도로 거름
    const q = String(query.value || '').trim()
    const y = String(queryYear.value || '').replace(/\D/g, '')
    const isDigits = /^[0-9]+$/.test(q)
    const serverQ = isGraduate.value ? (isDigits || !q ? y + q : q) : q
    let res = await staffStudentAuthList(serverQ, isGraduate.value ? '졸업생' : '재학생')
    res = Array.isArray(res) ? res : []
    if (isGraduate.value && y && q && !isDigits) res = res.filter(r => String(r.student_code).startsWith(y))
    list.value = Array.isArray(res) ? res : []
    isLoaded.value = true
  } catch (e) {
    error.value = e.forbidden
      ? '이 계정은 합불 입력 관리 권한이 없습니다. (허용 목록에 등록되어야 합니다)'
      : (e.message || '불러오지 못했습니다.')
  } finally {
    isLoading.value = false
  }
}

async function doReset(code, label) {
  const ok = await confirmReset(label)
  if (!ok) return
  busyCode.value = code
  error.value = ''
  try {
    await staffStudentAuthReset(code)
    if (openCode.value === code) openCode.value = ''
    await load()
  } catch (e) {
    error.value = e.message || '초기화하지 못했습니다.'
  } finally {
    busyCode.value = ''
  }
}

async function confirmReset(label) {
  const msg = `${label} 학생의 패턴과 등록된 브라우저를 모두 지울까요?\n학생은 다음 접속 때 본인 확인(연락처·지원 대학 퀴즈)과 패턴 설정을 처음부터 다시 해야 합니다.`
  try {
    if (popup && typeof popup.ask === 'function') {
      return !!(await popup.ask({ title: '패턴 초기화', message: msg }))
    }
  } catch (e) { /* 아래 기본 확인창 사용 */ }
  return window.confirm(msg)
}

function reset(s) {
  return doReset(s.student_code, `${codeText(s.student_code)}${s.name ? ' ' + s.name : ''}`)
}

// 직접 입력한 학번 (졸업생은 학년도 4자리 + 학번 5자리를 합침)
const manualFull = computed(() => {
  const c = String(manualCode.value || '').replace(/\D/g, '')
  if (c.length !== 5) return ''
  if (!isGraduate.value) return c
  const y = String(manualYear.value || '').replace(/\D/g, '')
  return /^20[0-9]{2}$/.test(y) ? y + c : ''
})

function codeText(code) {
  const c = String(code || '')
  return /^[0-9]{9}$/.test(c) ? `${c.slice(0, 4)}학년도 고3 ${c.slice(4)}` : c
}

function setKind(k) {
  if (kind.value === k) return
  kind.value = k
  query.value = ''
  queryYear.value = ''
  manualCode.value = ''
  manualYear.value = ''
  openCode.value = ''
  list.value = []
  load()
}

function resetByCode() {
  if (!manualFull.value) return
  return doReset(manualFull.value, codeText(manualFull.value))
}

onMounted(load)
</script>
