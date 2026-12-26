<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 dark:text-white m-0">📚 분석 기초 자료</p>
        <!-- 설명 숨김 (화면 단순화)
        <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
          모의결과·가채점·등급컷·수능최저·충족률·대입전형자료전송을 Supabase 에 저장합니다. 화면은 이 자료를 읽고, 구글 시트 동기화는 더 이상 덮어쓰지 않습니다.
          <b>올릴 때는 [빈 양식]과 같은 열 구성</b>이어야 합니다. 올리면 그 자료 전체가 파일 내용으로 바뀌고, 직전 본 하나는 [되돌리기]용으로 남습니다.
        </p>
        -->
      </div>
      <label class="text-xs font-bold text-slate-600">대입 연도
        <select v-model="year" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
          <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}대입</option>
        </select>
      </label>
    </div>

    <p v-if="listError" class="text-xs font-bold text-rose-600 m-0">{{ listError }}</p>

    <div class="space-y-1.5">
      <div v-for="k in SHEET_KINDS" :key="k.key" class="p-2 rounded-lg border text-xs"
        :class="active?.name === nameOf(k) ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-200 dark:border-slate-700'">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b class="text-slate-900 dark:text-slate-100">{{ nameOf(k) }}</b>
          <template v-if="infoOf(k)">
            <span class="text-slate-500">{{ infoOf(k).rows }}행</span>
            <!-- 설명 숨김 (화면 단순화)
            <span class="px-1.5 py-0.5 rounded font-bold" :class="infoOf(k).source === 'xlsx' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'">
              {{ infoOf(k).source === 'xlsx' ? 'Supabase 관리' : '구글 시트 동기화본' }}
            </span>
            -->
            <span class="text-slate-400">{{ fmt(infoOf(k).committed_at) }}{{ infoOf(k).file_name ? ` · ${infoOf(k).file_name}` : '' }}</span>
          </template>
          <span v-else class="text-slate-400">아직 없음</span>
          <span class="ml-auto flex flex-wrap gap-1">
            <button type="button" @click="downloadTemplate(k)" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">빈 양식</button>
            <button type="button" :disabled="!infoOf(k)" @click="downloadCurrent(k)" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">지금 내용 받기</button>
            <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
              xlsx 올리기
              <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile($event, k)" :disabled="busy" />
            </label>
            <button v-if="infoOf(k)?.has_prev" type="button" :disabled="busy" @click="rollback(k)" class="px-2 py-1 font-bold text-slate-400 underline hover:text-rose-600">되돌리기</button>
          </span>
        </div>
        <!-- 설명 숨김 (화면 단순화)
        <p class="m-0 mt-0.5 text-10.5 text-slate-400">{{ k.desc }}</p>
        -->

        <!-- 올리기 확인 -->
        <div v-if="active?.name === nameOf(k)" class="mt-2 p-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 space-y-1">
          <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">'{{ active.fileName }}' → {{ active.name }} (아직 반영 전)</p>
          <p class="m-0">자료 {{ active.dataRows }}줄 · 열 {{ active.width }}개{{ active.twoRow ? ' · 1·2행 머리글' : '' }}{{ active.current ? ` (지금 ${active.current.rows}줄)` : '' }}</p>
          <p v-if="active.headerSame" class="m-0 text-emerald-700 font-bold">지금 자료와 머리글이 같습니다.</p>
          <template v-else-if="active.current">
            <p class="m-0 text-rose-700 font-bold">⚠ 지금 자료와 머리글이 다릅니다. 열이 밀리면 통계가 틀어지니 [빈 양식]과 비교해 보세요.</p>
            <p v-if="active.missing.length" class="m-0 text-rose-700">빠진 열: {{ active.missing.slice(0, 12).join(', ') }}{{ active.missing.length > 12 ? ' …' : '' }}</p>
            <p v-if="active.added.length" class="m-0 text-slate-600">새 열: {{ active.added.slice(0, 12).join(', ') }}{{ active.added.length > 12 ? ' …' : '' }}</p>
          </template>
          <p v-if="active.gradeNote" class="m-0" :class="active.gradeWarn ? 'text-amber-700 font-bold' : 'text-indigo-700'">{{ active.gradeNote }}</p>
          <div class="flex flex-wrap gap-1.5 pt-1">
            <button type="button" :disabled="busy" @click="confirmUpload" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? (progress || '올리는 중…') : '확정하고 반영' }}</button>
            <button type="button" :disabled="busy" @click="active = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
          </div>
        </div>
      </div>
    </div>

    <p v-if="msg" class="text-xs m-0 font-bold" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 관리자 환경설정: xlsx 로 관리하는 자료
import { ref, computed, onMounted } from 'vue'
import {
  SHEET_KINDS, sheetNameOf, listManagedTabs, fetchManagedSheet, uploadManagedSheet, rollbackManagedTab,
  readXlsxFile, downloadAoa, applyTentativeGrades,
} from '../../api/kcueSheetFilesApi'
import { KCUE_MOCK_44_HEADERS_ROW1, KCUE_MOCK_44_HEADERS_ROW2 } from '../../stat/utils/mockExamReportParser'
import { parseSusiXlsx } from '../../api/kcueSheetUploadApi'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import {
  buildNewCutoffTemplate, cutoffMonthsOf, downloadStyledCutoff, DEFAULT_CUTOFF_MONTHS, CUTOFF_GUIDE_NEW, CUTOFF_GUIDE_OLD,
} from '../../api/kcueCutoffTemplate'

// 학년도 고르기: 내년도 ~ 5년 전 (기본: 지금 대입 학년도, 3월 1일 한국 시간 기준으로 넘어감)
const curYear = String(getCurrentAcademicYear())
const yearOptions = Array.from({ length: 7 }, (_, i) => String(Number(curYear) + 1 - i))
const year = ref(curYear)
const tabs = ref([])
const listError = ref('')
const active = ref(null)
const busy = ref(false)
const progress = ref('')
const msg = ref('')
const msgErr = ref(false)

const say = (t, err = false) => { msg.value = t; msgErr.value = err }
const nameOf = (k) => sheetNameOf(k.key, year.value)
const tabMap = computed(() => new Map(tabs.value.map((t) => [t.sheet_name, t])))
const infoOf = (k) => tabMap.value.get(nameOf(k)) || null
const isMock = (k) => k.key === '모의결과' || k.key === '모의가채점'
function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function refresh() {
  listError.value = ''
  try { tabs.value = (await listManagedTabs()) || [] } catch (e) { tabs.value = []; listError.value = e.message }
}
onMounted(refresh)

// 머리글 줄 수: 모의 계열은 2행이 '과목명·원점수·등급…' 이면 2줄
const headerRowsOf = (k, aoa) => (isMock(k) && (aoa[1] || []).some((v) => /등급|표준점수|백분위|원점수|과목명/.test(String(v ?? ''))) ? 2 : 1)
const label = (v) => String(v ?? '').replace(/\s+/g, '')

// 빈 양식: 지금 자료의 머리글 그대로 (자료가 없으면 표준 양식)
// 모의등급컷: 테두리·입력 칸 표시가 있는 양식
//  · 2028학년도~ : 국어·수학 선택과목 없음, 탐구 통합사회·통합과학 → 새 표 (달 목록은 가장 최근 등급컷에서)
//  · 2027학년도까지: 지금 등록된 표를 테두리와 함께 (어디에 어떻게 들어가 있는지 보이게)
async function downloadCutoff(k, current) {
  const name = nameOf(k)
  if (!current && Number(year.value) >= 2028) {
    const latest = tabs.value.filter((t) => t.sheet_name.endsWith('모의등급컷')).map((t) => t.sheet_name).sort().pop()
    const ref = latest ? await fetchManagedSheet(latest, { force: true }).catch(() => null) : null
    const months = cutoffMonthsOf(ref?.aoa || [])
    await downloadStyledCutoff(buildNewCutoffTemplate(months.length ? months : DEFAULT_CUTOFF_MONTHS), {
      fileName: `${name}_양식.xlsx`, sheetName: name, markInput: true, guide: CUTOFF_GUIDE_NEW,
    })
    return
  }
  const cur = infoOf(k) ? await fetchManagedSheet(name, { force: true }) : null
  if (!cur?.aoa?.length) {
    say(`${name}: 등록된 등급컷이 없습니다. 2028대입 이후를 고르면 새 양식을 받을 수 있습니다.`, true)
    return
  }
  await downloadStyledCutoff(cur.aoa, {
    fileName: `${name}_${current ? '현재' : '양식'}.xlsx`, sheetName: name, markInput: !current, guide: CUTOFF_GUIDE_OLD,
  })
}

async function downloadTemplate(k) {
  say('')
  if (k.key === '모의등급컷') { try { await downloadCutoff(k, false) } catch (e) { say(e.message, true) } return }
  try {
    const name = nameOf(k)
    const cur = infoOf(k) ? await fetchManagedSheet(name, { force: true }) : null
    let head = null
    if (cur?.aoa?.length) {
      head = cur.aoa.slice(0, headerRowsOf(k, cur.aoa))
      if (k.key === '모의등급컷') head = cur.aoa   // 등급컷은 표 자체가 양식 (월별 묶음 구조)
    } else if (isMock(k)) {
      head = [KCUE_MOCK_44_HEADERS_ROW1.slice(), KCUE_MOCK_44_HEADERS_ROW2.slice()]
      if (k.key === '모의가채점') {
        head[0].push('가채점 환산(자동 계산)', '', '', '', '', '', '', '', '', '')
        head[1].push('국어과목', '국어등급', '수학과목', '수학등급', '영어등급', '한국사등급', '탐구1과목', '탐구1등급', '탐구2과목', '탐구2등급')
      }
    } else {
      // 다른 학년도에 같은 종류 자료가 있으면 그 머리글을 빌려 씀
      const other = tabs.value.find((t) => t.sheet_name.endsWith(k.key))
      if (other) {
        const o = await fetchManagedSheet(other.sheet_name, { force: true })
        if (o?.aoa?.length) head = o.aoa.slice(0, 1)
      }
    }
    if (!head) { say(`${name}: 참고할 자료가 없어 빈 양식을 만들 수 없습니다. 대교협·원본 파일 그대로 올리세요.`, true); return }
    downloadAoa(head, `${name}_양식.xlsx`, name)
  } catch (e) {
    say(e.message, true)
  }
}

async function downloadCurrent(k) {
  say('')
  if (k.key === '모의등급컷') { try { await downloadCutoff(k, true) } catch (e) { say(e.message, true) } return }
  try {
    const cur = await fetchManagedSheet(nameOf(k), { force: true })
    if (!cur?.aoa) { say('자료가 없습니다.', true); return }
    downloadAoa(cur.aoa, `${nameOf(k)}_현재.xlsx`, nameOf(k))
  } catch (e) {
    say(e.message, true)
  }
}

async function onFile(ev, k) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  say('')
  active.value = null
  try {
    const name = nameOf(k)
    if (k.key === '정시') { await prepareJungsi(k, f, name); return }
    const { aoa: rawAoa, display } = await readXlsxFile(f, name)
    // 끝쪽 빈 줄 정리
    let aoa = rawAoa
    while (aoa.length && !(aoa[aoa.length - 1] || []).some((v) => String(v ?? '').trim() !== '')) aoa = aoa.slice(0, -1)
    if (aoa.length < 2) throw new Error('자료 줄이 없습니다.')
    const hRows = headerRowsOf(k, aoa)
    const width = Math.max(...aoa.slice(0, hRows).map((r) => r.length))
    const dataRows = aoa.slice(hRows).filter((r) => (r || []).some((v) => String(v ?? '').trim() !== '')).length

    // 지금 자료와 머리글 비교 (등급컷은 구조가 표 전체라 비교하지 않음)
    const info = infoOf(k)
    let headerSame = false, missing = [], added = []
    if (info && k.key !== '모의등급컷') {
      const cur = await fetchManagedSheet(name, { force: true })
      const ch = (cur?.aoa || []).slice(0, hRows)
      const flat = (rows) => {
        const out = []
        const w = Math.max(0, ...rows.map((r) => r.length))
        let top = ''
        for (let j = 0; j < w; j++) {
          const t = label(rows[0]?.[j]); if (t) top = t
          const s = rows[1] ? label(rows[1][j]) : ''
          out.push(s ? `${top}·${s}` : (t || ''))
        }
        return out.filter(Boolean)
      }
      const a = flat(ch)
      const b = flat(aoa.slice(0, hRows))
      headerSame = a.length === b.length && a.every((x, i) => x === b[i])
      missing = a.filter((x) => !b.includes(x))
      added = b.filter((x) => !a.includes(x))
    }

    // 가채점: 같은 학년도 등급컷으로 AS:BB 자동 계산
    let finalAoa = aoa
    let gradeNote = ''
    let gradeWarn = false
    if (k.key === '모의가채점') {
      const cut = await fetchManagedSheet(sheetNameOf('모의등급컷', year.value), { force: true }).catch(() => null)
      if (cut?.aoa) {
        const r = applyTentativeGrades(aoa, cut.aoa)
        finalAoa = r.aoa
        gradeNote = `${year.value}모의등급컷으로 ${r.converted}명의 가채점 등급(AS:BB)을 계산했습니다.`
        if (r.monthsMissing.length) { gradeNote += ` 등급컷에 없는 달(${r.monthsMissing.join(', ')}월)은 3월 컷으로 계산했습니다.`; gradeWarn = true }
      } else {
        gradeNote = `⚠ ${year.value}모의등급컷이 없어 가채점 등급을 계산하지 않았습니다. 등급컷을 먼저 올리세요.`
        gradeWarn = true
      }
    }

    active.value = {
      kind: k, name, fileName: f.name, aoa: finalAoa, display: finalAoa === aoa ? display : null,
      dataRows, width, twoRow: hRows === 2, current: info, headerSame, missing, added, gradeNote, gradeWarn,
    }
  } catch (e) {
    say(e.message, true)
  }
}

// 정시: 대교협 정시진학관리 파일 → 수시와 같은 규칙으로 열 이름을 맞춤(2줄 머리글 합치기·이름 바뀐 열 짝짓기) → 1줄 머리글 표로 저장
//  · 수시 전용 필수 열(1단계 등)은 정시에 없을 수 있어 반·번호·이름·대학명만 꼭 필요
async function prepareJungsi(k, f, name) {
  const parsed = await parseSusiXlsx(f)
  const need = ['반', '번호', '이름', '대학명'].filter((h) => !parsed.header.includes(h))
  if (need.length) throw new Error(`정시 파일에서 꼭 필요한 열을 찾지 못했습니다: ${need.join(', ')}`)
  const keys = parsed.header.map((h, j) => h || `col_${j}`)
  const aoa = [parsed.header, ...parsed.rows.map((r) => r.c)]
  const info = infoOf(k)
  let headerSame = false, missing = [], added = []
  if (info) {
    const cur = await fetchManagedSheet(name, { force: true })
    const a = (cur?.aoa?.[0] || []).map(label).filter(Boolean)
    const b = keys.map(label).filter((x) => x && !x.startsWith('col_'))
    headerSame = a.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x))
    missing = a.filter((x) => !b.includes(x))
    added = b.filter((x) => !a.includes(x))
  }
  const warn = [...parsed.warnings, ...parsed.errors.filter((e) => !/꼭 필요한 열/.test(e))]
  active.value = {
    kind: k, name, fileName: f.name, aoa, display: null,
    dataRows: parsed.dataRows, width: parsed.header.length, twoRow: false, current: info, headerSame, missing, added,
    gradeNote: [
      parsed.report.twoRowHeader ? '2줄 머리글을 1줄로 합쳤습니다.' : '',
      parsed.report.renamed.length ? `이름이 바뀐 열 ${parsed.report.renamed.length}개를 자동으로 맞췄습니다.` : '',
      ...warn.slice(0, 4),
    ].filter(Boolean).join(' '),
    gradeWarn: warn.length > 0,
  }
}

async function confirmUpload() {
  const a = active.value
  if (!a) return
  if (a.current && !a.headerSame && a.kind.key !== '모의등급컷' &&
      !window.confirm(`${a.name}: 지금 자료와 머리글이 다릅니다.\n그래도 이 파일로 바꿀까요?`)) return
  busy.value = true
  say('')
  try {
    const r = await uploadManagedSheet(a.name, a.aoa, { fileName: a.fileName, display: a.display }, (n, t) => { progress.value = `올리는 중… ${n}/${t}` })
    active.value = null
    await refresh()
    say(`${r?.sheet || a.name} ${r?.rows ?? ''}줄을 반영했습니다. 통계에는 1분 안에 나타납니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    progress.value = ''
  }
}

async function rollback(k) {
  if (!window.confirm(`${nameOf(k)}를 직전 본으로 되돌릴까요?`)) return
  busy.value = true
  try {
    await rollbackManagedTab(nameOf(k))
    await refresh()
    say(`${nameOf(k)}를 직전 본으로 되돌렸습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
