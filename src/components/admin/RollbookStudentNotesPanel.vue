<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">📝 출결특기사항(개인별)</p>
      <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
        학적변동·자퇴·특수·순회·파스·현체 등을 학생별로 기간을 정해 적습니다.
        출석부 표시와 체험학습 잔여일수·유급 계산에 쓰입니다. NEIS 출결기록·출결 대장에 기록이 있는 날은 그 기록이 우선입니다.
      </p>
      <p v-if="readonly" class="text-11 text-amber-700 m-0 mt-0.5 font-bold">보기 전용입니다. 추가·수정은 관리자 계정에서 할 수 있습니다.</p>
    </div>

    <div class="flex flex-wrap items-center gap-2 text-xs">
      <label class="font-bold text-slate-600">학사 학년도
        <select v-model="year" :disabled="busy" @change="load" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
          <option v-for="y in years" :key="y" :value="y">{{ y }}학년도</option>
        </select>
      </label>
      <select v-model="kindFilter" class="px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800">
        <option value="">모든 종류</option>
        <option v-for="k in filterKinds" :key="k.kind" :value="k.kind">{{ k.label }}</option>
      </select>
      <input v-model="search" placeholder="학번·이름 찾기" class="px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 w-32" />
      <span class="text-slate-400">{{ shown.length }}건</span>
      <button v-if="!readonly" type="button" :disabled="busy" @click="openNew()" class="ml-auto px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold disabled:opacity-40">+ 특기사항 추가</button>
    </div>
    <p v-if="rosterInfo" class="text-11 m-0" :class="rosterInfo.warn ? 'text-amber-700' : 'text-slate-400'">{{ rosterInfo.text }}</p>

    <div class="overflow-auto max-h-vh-65 border border-slate-200 dark:border-slate-700 rounded-lg">
      <table class="w-full text-13 border-collapse">
        <thead class="bg-slate-50 dark:bg-slate-800 sticky top-0">
          <tr class="text-left text-slate-500">
            <th class="px-3 py-2.5 whitespace-nowrap">학번</th><th class="px-3 py-2.5 whitespace-nowrap">이름</th><th class="px-3 py-2.5 whitespace-nowrap">종류</th>
            <th class="px-3 py-2.5 whitespace-nowrap">기간</th><th class="px-3 py-2.5 whitespace-nowrap">비고</th><th v-if="!readonly" class="px-3 py-2.5 whitespace-nowrap"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!shown.length"><td :colspan="readonly ? 5 : 6" class="px-3 py-6 text-center text-slate-400">{{ busy ? '불러오는 중…' : '아직 없음' }}</td></tr>
          <tr v-for="n in shown" :key="n.id" class="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
            <td class="px-3 py-2.5 font-mono">{{ n.student_id }}</td>
            <td class="px-3 py-2.5">{{ nameOf(n) }}</td>
            <td class="px-3 py-2.5 whitespace-nowrap"><span class="px-1.5 py-0.5 rounded font-bold" :class="kindColor(n.kind)">{{ noteKindInfo(n.kind).label }}</span></td>
            <td class="px-3 py-2.5 whitespace-nowrap">{{ periodText(n) }}</td>
            <td class="px-3 py-2.5">{{ detailText(n) }}</td>
            <td v-if="!readonly" class="px-3 py-2.5 whitespace-nowrap text-right">
              <button type="button" @click="openEdit(n)" class="px-1.5 font-bold text-indigo-600 hover:underline">고치기</button>
              <button type="button" @click="remove(n)" :disabled="busy" class="px-1.5 font-bold text-slate-400 hover:text-rose-600">지우기</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="msg" class="text-xs m-0 font-bold whitespace-pre-line" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>

    <!-- 입력 모달 -->
    <div v-if="form && !readonly" class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" @click.self="form = null">
      <div class="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-xl p-4 space-y-3 text-sm max-h-vh-90 overflow-auto">
        <p class="font-bold text-slate-900 dark:text-white m-0">{{ form.id ? '특기사항 고치기' : '특기사항 추가' }} · {{ year }}학년도</p>

        <label class="block">
          <span class="text-xs font-bold text-slate-600">학생</span>
          <input v-model="form.studentQuery" list="rb-note-students" @change="pickStudent" placeholder="학번 또는 이름 입력 후 고르기"
                 class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800" />
          <datalist id="rb-note-students">
            <option v-for="s in roster" :key="s.student_id" :value="`${s.student_id} ${s.name}`" />
          </datalist>
          <span v-if="form.student_id" class="text-11 text-emerald-700">선택: {{ form.student_id }} {{ form.student_name }}</span>
          <span v-else-if="form.studentQuery" class="text-11 text-amber-700">목록에서 고르거나 '30105 홍길동'처럼 학번 5자리와 이름을 적으세요 (명단에 없는 전입·전출생 등)</span>
        </label>

        <label class="block">
          <span class="text-xs font-bold text-slate-600">종류</span>
          <select v-model="form.kind" @change="onKindChange" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800">
            <option v-for="k in NOTE_KINDS" :key="k.kind" :value="k.kind">{{ k.label }}</option>
          </select>
          <span class="text-11 text-slate-500">{{ kindInfo.help }}</span>
        </label>

        <label v-if="kindInfo.subTypes" class="block">
          <span class="text-xs font-bold text-slate-600">{{ form.kind === '학적변동' ? '변동 사유' : kindInfo.approval ? '출석인정 여부' : '출결 종류' }}</span>
          <select v-model="form.sub_type" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800">
            <option v-if="!kindInfo.approval" value="">고르세요</option>
            <option v-for="s in kindInfo.subTypes" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>

        <div class="flex gap-2">
          <label class="flex-1">
            <span class="text-xs font-bold text-slate-600">{{ kindInfo.dates === 'one' ? '변동일' : '시작일' }}{{ needsStart ? '' : ' (비우면 학년도 처음부터)' }}</span>
            <input type="date" v-model="form.start_date" :min="yearMin" :max="yearMax" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800" />
          </label>
          <label v-if="kindInfo.dates !== 'one'" class="flex-1">
            <span class="text-xs font-bold text-slate-600">종료일 (비우면 학년도 끝까지)</span>
            <input type="date" v-model="form.end_date" :min="form.start_date || yearMin" :max="yearMax" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800" />
          </label>
        </div>

        <template v-if="kindInfo.weekly">
          <div>
            <span class="text-xs font-bold text-slate-600">요일</span>
            <div class="flex gap-1 mt-1">
              <label v-for="d in DAYS" :key="d" class="px-2.5 py-1 rounded-lg border cursor-pointer font-bold"
                     :class="form.days.includes(d) ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-300 text-slate-600'">
                <input type="checkbox" class="hidden" :value="d" v-model="form.days" />{{ d }}
              </label>
            </div>
          </div>
          <div class="flex gap-2">
            <label class="flex-1">
              <span class="text-xs font-bold text-slate-600">시간</span>
              <input v-model="form.time_text" list="rb-note-times" placeholder="결석 / 5교시 조퇴 / 2교시 지각" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800" />
              <datalist id="rb-note-times">
                <option value="결석" /><option v-for="p in 7" :key="'c' + p" :value="`${p}교시 조퇴`" /><option v-for="p in 7" :key="'j' + p" :value="`${p}교시 지각`" />
              </datalist>
            </label>
            <label class="w-28">
              <span class="text-xs font-bold text-slate-600">급식</span>
              <select v-model="form.lunch" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800">
                <option value="">자동</option><option value="O">먹음(O)</option><option value="X">안 먹음(X)</option>
              </select>
            </label>
          </div>
        </template>

        <label class="block">
          <span class="text-xs font-bold text-slate-600">비고 (선택 · 예: 전입 학교, 자퇴 사유)</span>
          <input v-model="form.memo" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800" />
        </label>

        <p v-if="formError" class="text-xs font-bold text-rose-600 m-0">{{ formError }}</p>
        <div class="justify-end gap-2 flex">
          <button type="button" @click="form = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
          <button type="button" :disabled="busy" @click="save" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? '저장 중…' : '저장' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// 학년 출석관리 > 출결 관리 & 부가기능: 출결특기사항(개인별) (서버 ggom_scratch/rollbook_roster_supabase.sql, 관리 계정만)
import { ref, computed, onMounted } from 'vue'
import {
  DAYS, NOTE_KINDS, noteKindInfo, listNotes, saveNote, deleteNote,
  listTimetables, fetchTimetables, fetchEnrolledRoster, reconcileRoster, fetchRosterNotes,
} from '../../api/rollbookRosterApi'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'

// readonly: 교사용 보기 전용 (출석부 권한으로 읽음 · 서버가 관리 계정에만 쓰기 허용)
const given = defineProps({
  readonly: { type: Boolean, default: false },
  secretToken: { type: String, default: null },   // 출석부 Secret 링크로 들어온 경우
})
const curYear = Number(getCurrentAcademicYear()) - 1
const years = Array.from({ length: 7 }, (_, i) => curYear + 1 - i)
const year = ref(curYear)
const notes = ref([])
const roster = ref([])
const rosterInfo = ref(null)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const kindFilter = ref('')
const search = ref('')
const form = ref(null)
const formError = ref('')
const say = (t, err = false) => { msg.value = t; msgErr.value = err }

const yearMin = computed(() => `${year.value}-03-01`)
const yearMax = computed(() => `${Number(year.value) + 1}-02-28`)
const kindInfo = computed(() => noteKindInfo(form.value?.kind))
const withMemo = ref(true)   // 교사 보기: 서버에 rollbook_get_notes 가 없으면 메모 종류가 빠짐
const filterKinds = computed(() => (given.readonly && !withMemo.value ? NOTE_KINDS.filter((k) => k.kind !== '메모') : NOTE_KINDS))
const needsStart = computed(() => ['학적변동', '현체', '학교행사', '가정학습', '출석정지', '숙려제'].includes(form.value?.kind))

const nameById = computed(() => new Map(roster.value.map((s) => [s.student_id, s.name])))
const nameOf = (n) => nameById.value.get(n.student_id) || n.student_name || ''

const shown = computed(() => {
  const q = search.value.trim()
  return notes.value
    .filter((n) => !kindFilter.value || n.kind === kindFilter.value)
    .filter((n) => !q || n.student_id.includes(q) || nameOf(n).includes(q))
    .sort((a, b) => a.student_id.localeCompare(b.student_id) || String(a.start_date || '').localeCompare(String(b.start_date || '')))
})

const KIND_COLORS = {
  학적변동: 'bg-rose-100 text-rose-700', 특수: 'bg-violet-100 text-violet-700', 순회: 'bg-violet-100 text-violet-700',
  위탁: 'bg-slate-200 text-slate-700', 파스: 'bg-sky-100 text-sky-700', 현체: 'bg-emerald-100 text-emerald-700',
  학교행사: 'bg-teal-100 text-teal-700', 가정학습: 'bg-orange-100 text-orange-800', 출석정지: 'bg-red-100 text-red-700', 숙려제: 'bg-lime-100 text-lime-800', 정기출결: 'bg-amber-100 text-amber-800', 메모: 'bg-slate-100 text-slate-500',
}
const kindColor = (k) => KIND_COLORS[k] || 'bg-slate-100 text-slate-600'
const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
function periodText(n) {
  if (n.kind === '학적변동') return md(n.start_date)
  if (!n.start_date && !n.end_date) return '학년도 전체'
  return `${md(n.start_date) || '처음'} ~ ${md(n.end_date) || '끝'}`
}
// 아래 꼴의 자동 메모는 화면에 보이지 않게
//  예: '시트 P열에서 옮김', '시트 E·P열에서 옮김', '시트 P열 위탁->전출'
const cleanMemo = (m) => String(m || '').replace(/[(\[]?\s*시트\s*[A-Z]{1,2}(?:\s*[·,]\s*[A-Z]{1,2})*\s*열[^·,()\[\]]*[)\]]?/g, '').replace(/^[\s·,]+|[\s·,]+$/g, '').trim()
function detailText(n) {
  const parts = []
  if (n.sub_type) parts.push(n.sub_type)
  if (n.weekdays) parts.push(`매주 ${n.weekdays}`)
  if (n.time_text) parts.push(n.time_text)
  if (n.lunch) parts.push(`급식 ${n.lunch}`)
  const memo = cleanMemo(n.memo)
  if (memo) parts.push(memo)
  return parts.join(' · ')
}

async function loadRoster() {
  rosterInfo.value = null
  try {
    const hasTt = ((await listTimetables()) || []).some((x) => Number(x.year) === Number(year.value) && x.rows)
    const tt = hasTt ? await fetchTimetables(year.value) : []
    const grade = Number(String(tt[0]?.student_id || '3').slice(0, 1)) || 3
    const r = reconcileRoster(await fetchEnrolledRoster(grade), tt)
    roster.value = r.roster
    const issues = r.nameDiff.length + r.idMoved.length + r.onlyEnrolled.length + r.onlyTimetable.length
    rosterInfo.value = {
      warn: !hasTt || issues > 0,
      text: `학생 목록: ${r.basisReason || '명단 없음'} ${r.roster.length}명`
        + (hasTt ? '' : ` · ${year.value}학년도 개인별 시간표가 아직 없음 (출석부 이동수업 칸이 비어 있음)`)
        + (issues ? ` · 명단과 시간표가 다른 곳 ${issues}건 (환경설정 > 개인별 시간표의 '명단 점검'으로 확인)` : ''),
    }
  } catch (e) {
    roster.value = []
    rosterInfo.value = { warn: true, text: `학생 목록을 못 읽었습니다: ${e.message}` }
  }
}

async function load() {
  busy.value = true
  say('')
  if (given.readonly) {
    try {
      const r = await fetchRosterNotes(year.value, given.secretToken)
      roster.value = r.roster
      notes.value = (r.notes || []).filter((x) => x.kind !== '특수시간표')   // 특수학급 시간표는 따로 관리
      withMemo.value = r.withMemo
      rosterInfo.value = r.roster.length
        ? { warn: false, text: `학생 이름: ${year.value}학년도 개인별 시간표 기준 ${r.roster.length}명` }
        : { warn: true, text: `${year.value}학년도 개인별 시간표가 아직 없어 이름은 특기사항에 적힌 이름으로 보입니다.` }
    } catch (e) {
      roster.value = []
      notes.value = []
      say(/unauthorized|42501|forbidden/i.test(e.message) ? '특기사항을 볼 권한이 없습니다. 교사 계정으로 로그인하거나 출석부 링크로 들어와 주세요.' : e.message, true)
    } finally {
      busy.value = false
    }
    return
  }
  try {
    const [n] = await Promise.all([listNotes(year.value), loadRoster()])
    notes.value = (n || []).filter((x) => x.kind !== '특수시간표')   // 특수학급 시간표는 따로 관리
  } catch (e) {
    notes.value = []
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
onMounted(load)
defineExpose({ reload: load })

function blankForm() {
  return { id: null, studentQuery: '', student_id: '', student_name: '', kind: '현체', sub_type: '', start_date: '', end_date: '', days: [], time_text: '', lunch: '', memo: '' }
}
function openNew() {
  formError.value = ''
  form.value = blankForm()
}
function openEdit(n) {
  formError.value = ''
  const name = nameOf(n)
  form.value = {
    id: n.id, studentQuery: `${n.student_id} ${name}`.trim(), student_id: n.student_id, student_name: name,
    kind: n.kind, sub_type: n.sub_type || '', start_date: n.start_date || '', end_date: n.end_date || '',
    days: String(n.weekdays || '').split(/[,\s·/]+/).filter(Boolean), time_text: n.time_text || '', lunch: n.lunch || '', memo: cleanMemo(n.memo),
  }
}
function pickStudent() {
  const f = form.value
  const q = f.studentQuery.trim()
  const m = q.match(/^(\d{5})\s*(.*)$/)
  const hit = roster.value.find((s) => `${s.student_id} ${s.name}` === q)
    || (m && roster.value.find((s) => s.student_id === m[1]))
    || roster.value.filter((s) => s.name === q).at(0)
  if (hit) {
    f.student_id = hit.student_id
    f.student_name = hit.name
    f.studentQuery = `${hit.student_id} ${hit.name}`
  } else if (m) {
    f.student_id = m[1]
    f.student_name = m[2].trim()
  } else {
    f.student_id = ''
    f.student_name = ''
  }
}
function onKindChange() {
  const f = form.value
  if (!noteKindInfo(f.kind).subTypes?.includes(f.sub_type)) f.sub_type = noteKindInfo(f.kind).defaultSub || ''
  if (noteKindInfo(f.kind).dates === 'one') f.end_date = ''
}

async function save() {
  const f = form.value
  pickStudent()
  formError.value = ''
  const info = noteKindInfo(f.kind)
  if (!/^\d{5}$/.test(f.student_id)) { formError.value = '학생을 고르세요.'; return }
  if (info.needsSub && !f.sub_type) { formError.value = f.kind === '학적변동' ? '변동 사유를 고르세요.' : '출결 종류를 고르세요.'; return }
  if (needsStart.value && !f.start_date) { formError.value = f.kind === '학적변동' ? '변동일을 넣으세요.' : '시작일을 넣으세요.'; return }
  if (info.weekly && !f.days.length) { formError.value = '요일을 하나 이상 고르세요.'; return }
  if (f.start_date && f.end_date && f.end_date < f.start_date) { formError.value = '종료일이 시작일보다 앞입니다.'; return }
  const payload = {
    ...(f.id ? { id: f.id } : {}),
    school_year: Number(year.value),
    student_id: f.student_id,
    student_name: f.student_name || null,
    kind: f.kind,
    sub_type: info.subTypes ? f.sub_type : null,
    start_date: f.start_date || null,
    end_date: info.dates === 'one' ? null : (f.end_date || null),
    weekdays: info.weekly ? DAYS.filter((d) => f.days.includes(d)).join(',') : null,
    time_text: info.weekly ? (f.time_text.trim() || '결석') : null,
    lunch: info.weekly ? (f.lunch || null) : null,
    memo: f.memo.trim() || null,
  }
  busy.value = true
  try {
    await saveNote(payload)
    form.value = null
    notes.value = ((await listNotes(year.value)) || []).filter((x) => x.kind !== '특수시간표')
    say(`${payload.student_id} ${payload.student_name || ''} ${info.label} 저장했습니다. 출석부는 새로 고치면 반영됩니다.`)
  } catch (e) {
    formError.value = e.message
  } finally {
    busy.value = false
  }
}

async function remove(n) {
  if (!window.confirm(`${n.student_id} ${nameOf(n)} — ${noteKindInfo(n.kind).label} ${periodText(n)} 을(를) 지울까요?`)) return
  busy.value = true
  try {
    await deleteNote(n.id)
    notes.value = notes.value.filter((x) => x.id !== n.id)
    say('지웠습니다.')
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
