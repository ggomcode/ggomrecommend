<template>
  <div class="space-y-5">
    <!-- 상단: 보기 범위 + 요약 -->
    <div class="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center gap-3">
        <div>
          <h2 class="text-lg font-black text-slate-900 m-0">{{ selectedAcademicYear }}대입 학급별 지원·합불 현황 <span class="text-sm font-bold text-indigo-600">· {{ viewLabel }}</span></h2>
          <p class="text-xs text-slate-500 m-0 mt-0.5">지원 한 건을 한 줄로 보여 줍니다. 학급·계열·전형 등은 위쪽 필터에서 고릅니다.</p>
        </div>
        <!-- 추가입력: 대교협 자료에 없는 지원(종이 원서 등)을 직접 추가 -->
        <div v-if="canEdit" class="ml-auto flex items-center gap-2">
          <span class="hidden md:block text-11 text-slate-500 text-right leading-snug max-w-72">
            대교협 원서 전송·담임 입력 어디에도 없는 지원<br />(종이 원서 등)은 [추가입력]으로 넣은 뒤 결과를 입력하세요.
          </span>
          <button type="button" @click="openManual"
            title="대교협 원서 전송 자료에도, 담임이 입력한 대교협 수시 시트에도 없는 지원(종이 원서로 낸 경우 등)을 직접 추가합니다. 추가한 지원은 표에 '추가입력'으로 표시되고, 그 줄에서 합불을 입력하면 됩니다."
            class="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-700 whitespace-nowrap">＋ 추가입력</button>
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div v-for="k in kpis" :key="k.label" class="rounded-2xl bg-slate-50 border border-slate-100 px-3 py-2.5">
          <p class="text-11 font-bold text-slate-500 m-0">{{ k.label }}</p>
          <p class="text-xl font-black m-0" :class="k.color || 'text-slate-900'">{{ k.value }}</p>
          <p v-if="k.sub" class="text-10 text-slate-400 m-0">{{ k.sub }}</p>
        </div>
      </div>

      <!-- 관리자 입력 안내 (입력 방법은 한 반·졸업생을 골랐을 때만) -->
      <div v-if="isStaffUser && ready && (!canEdit || byStudent)" class="text-xs rounded-xl px-3 py-2 border"
        :class="canEdit ? 'bg-indigo-50 border-indigo-200 text-indigo-800' : 'bg-amber-50 border-amber-200 text-amber-800'">
        <template v-if="canEdit">✏️ 표의 '결과'에서 고르면 바로 저장됩니다. 예비·충원·불합격은 옆 칸에 예비번호를 넣고(예비는 번호까지 넣어야 저장), 합격은 등록을 체크하면 저장됩니다. 방향키(↑↓←→)나 Enter로 칸을 옮기면 그 줄이 저장되고, '발표 전'을 고르거나 [삭제]를 누르면 입력된 결과가 지워집니다. 학생 입력 화면과 같은 값으로 저장되며, 다른 통계에는 1분 안에 반영됩니다.</template>
        <template v-else-if="staffChecked && !staffOk">이 계정은 합불 입력 허용 목록에 없어 보기만 가능합니다.</template>
        <template v-else-if="!hasLinkedRows">지금 데이터 출처가 구글 시트라 여기서 입력할 수 없습니다. (시스템 설정 → 꼼스탯 데이터 출처를 Supabase로)</template>
        <template v-else>합불 입력 권한을 확인하는 중...</template>
      </div>
    </div>

    <!-- 그래프 -->
    <div v-if="students.length > 0" class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">합불 결과 분포 (지원 건수)</p>
        <div class="h-64"><Doughnut :data="doughnutData" :options="doughnutOptions" /></div>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm lg:col-span-2">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">{{ groupChartTitle }}</p>
        <div class="h-64"><Bar :data="groupBarData" :options="stackedOptions" /></div>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm lg:col-span-3">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">전형 유형별 지원과 합격 (지원 대비 합격률)</p>
        <div class="h-64"><Bar :data="typeBarData" :options="typeOptions" /></div>
      </div>
    </div>


    <!-- 표: 지원 한 건 = 한 행, 반·번호·이름은 학생 단위로 합쳐 보여 줌 -->
    <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
      <!-- 대교협 미반영(* · †) 모아 보기 · 내보내기 (교사·관리자) -->
      <div v-if="resultMarks.size && students.length" class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 text-xs">
        <label class="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
          <input v-model="onlyUnsynced" type="checkbox" class="w-4 h-4" />
          대교협 미반영만 보기 <span class="text-indigo-700">({{ unsyncedApps.length }}건)</span>
        </label>
        <span class="text-11 text-slate-500">앱에서 입력한 결과가 대교협 자료와 다르거나(*) 대교협 파일에 없는(†) 지원</span>
        <button type="button" :disabled="!unsyncedApps.length" @click="exportUnsynced"
          class="ml-auto px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          title="지금 보기 범위(학급·필터)의 미반영 건을 엑셀로 내려받습니다. 담임에게 대교협 입력을 요청할 때 쓰세요.">미반영 목록 엑셀로 받기</button>
      </div>
      <div v-if="onlyUnsynced && students.length && !tableRows.length" class="p-8 text-center text-sm text-emerald-700 font-bold">
        이 범위에는 대교협 미반영 건이 없습니다.
      </div>
      <div v-if="students.length === 0" class="p-10 text-center text-sm text-slate-500">
        {{ isLoadingYearData ? '자료를 불러오는 중...' : '이 범위에 지원 기록이 없습니다.' }}
      </div>
      <div v-else-if="!ready" class="p-10 text-center text-sm text-slate-400">불러오는 중...</div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="px-2 py-2 border border-slate-200 font-black w-12">반</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-10">번호</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-16">이름</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-8">#</th>
              <th class="px-2 py-2 border border-slate-200 font-black text-left">대학</th>
              <th class="px-2 py-2 border border-slate-200 font-black text-left">전형</th>
              <th class="px-2 py-2 border border-slate-200 font-black text-left">모집단위</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-24">수능최저(참고)</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-32">결과</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-20">예비번호</th>
              <th class="px-2 py-2 border border-slate-200 font-black w-12">등록</th>
              <th v-if="canEdit" class="px-2 py-2 border border-slate-200 font-black w-28">입력</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, ri) in tableRows" :key="row.id" :class="row.first ? 'border-t-2 border-slate-300' : ''">
              <template v-if="row.first">
                <td :rowspan="row.span" class="px-2 py-1.5 border border-slate-200 text-center font-bold text-slate-700 align-top bg-slate-50/60">{{ showClass(row.st) }}</td>
                <td :rowspan="row.span" class="px-2 py-1.5 border border-slate-200 text-center text-slate-600 align-top bg-slate-50/60">{{ isFullMaskActive() ? '*' : row.st.studentNum }}</td>
                <td :rowspan="row.span" class="px-2 py-1.5 border border-slate-200 font-black text-slate-900 align-top whitespace-nowrap bg-slate-50/60">
                  {{ maskName(row.st.name) }}
                  <div class="text-10 font-bold mt-0.5" :class="row.st.passCount ? 'text-emerald-700' : 'text-slate-400'">합격 {{ row.st.passCount }}/{{ row.st.apps.length }}</div>
                </td>
              </template>
              <td class="px-2 py-1.5 border border-slate-200 text-center text-slate-400">{{ row.idx + 1 }}</td>
              <td class="px-2 py-1.5 border border-slate-200 font-bold text-slate-900 whitespace-nowrap">
                {{ row.app.univName }}
                <span v-if="isManualApp(row.app)" class="ml-1 px-1.5 py-0.5 rounded-md text-9 font-black bg-violet-100 text-violet-700" title="대교협 자료에 없어 직접 추가한 지원">추가입력</span>
                <button v-if="canEdit && isManualApp(row.app)" type="button" @click="deleteManual(row)" class="ml-1 text-10 text-slate-400 underline hover:text-rose-600" title="추가입력한 지원을 지웁니다">지원 지우기</button>
              </td>
              <td class="px-2 py-1.5 border border-slate-200 text-slate-600">{{ row.app.admissionDetailType || row.app.admissionType }}</td>
              <td class="px-2 py-1.5 border border-slate-200 text-slate-600">{{ row.app.dept }}</td>
              <td class="px-2 py-1.5 border border-slate-200 text-center">
                <span v-if="minOf(row.st, row.app).state !== 'none'" class="px-1.5 py-0.5 rounded-md text-10 font-bold border whitespace-nowrap"
                  :class="MIN_CHECK_STYLE[minOf(row.st, row.app).state]" :title="minTitle(minOf(row.st, row.app))">{{ minOf(row.st, row.app).label.replace('최저 ', '') }}</span>
                <span v-else class="text-slate-300">-</span>
              </td>

              <!-- 결과: 편집 가능하면 표 안에서 바로 고름 -->
              <template v-if="editableApp(row.app)">
                <!-- 결과: 고르면 바로 저장 (예비는 번호까지 넣어야 저장). 방향키·Enter로 칸 이동 -->
                <td class="relative px-1 py-1 border border-slate-200" :class="STATUS[draftOf(row.app).status].cell"
                  :title="syncMarkOf(row.app) ? MARK[syncMarkOf(row.app)].title : ''">
                  <sup v-if="syncMarkOf(row.app)" class="absolute top-0 right-0.5 text-11 font-black leading-none pointer-events-none"
                    :class="MARK[syncMarkOf(row.app)].cls">{{ MARK[syncMarkOf(row.app)].sym }}</sup>
                  <select :value="draftOf(row.app).status" :data-r="ri" data-c="0"
                    @change="onStatusChange(row, ri, $event.target.value)" @keydown="onGridKey($event, row, ri, 0)"
                    class="w-full px-1.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-400">
                    <option v-for="(s, k) in STATUS" :key="k" :value="k">{{ s.label }}</option>
                  </select>
                  <p v-if="PASS.has(draftOf(row.app).status) && minWarnOnPass(minOf(row.st, row.app))" class="m-0 mt-0.5 text-10 font-black text-rose-600" title="시스템 판단으로는 수능최저 미충족입니다. 실제 결과를 확인하세요.">⚠ 최저 미충족인데 합격</p>
                </td>
                <td class="px-1 py-1 border border-slate-200">
                  <input v-if="showRank(row.app)" :value="draftOf(row.app).rank" :data-r="ri" data-c="1"
                    @input="setDraft(row.app, { rank: cleanRank($event.target.value) })"
                    @keydown="onGridKey($event, row, ri, 1)" @blur="saveRow(row)"
                    type="text" maxlength="20" placeholder="번호"
                    class="w-full px-1.5 py-1 rounded-lg border text-xs text-center focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    :class="draftOf(row.app).status === 'wait' && !String(draftOf(row.app).rank || '').trim() ? 'border-rose-400 bg-rose-50' : 'border-slate-300'" />
                </td>
                <td class="px-1 py-1 border border-slate-200 text-center">
                  <input v-if="PASS.has(draftOf(row.app).status)" type="checkbox" :checked="draftOf(row.app).register" :data-r="ri" data-c="2"
                    @change="setDraft(row.app, { register: $event.target.checked }); saveRow(row)" @keydown="onGridKey($event, row, ri, 2)" class="w-4 h-4" />
                </td>
                <td class="px-1 py-1 border border-slate-200 text-center whitespace-nowrap">
                  <span v-if="busyKey === row.id" class="text-10 font-bold text-indigo-600">저장 중…</span>
                  <span v-else-if="rowError[row.id]" class="text-10 font-bold text-rose-600" :title="rowError[row.id]">⚠ 저장 안 됨</span>
                  <span v-else-if="isDirty(row.app)" class="text-10 font-bold text-amber-600" title="예비는 번호를 넣어야 저장됩니다">입력 중</span>
                  <template v-else>
                    <span v-if="savedKey === row.id" class="text-10 font-bold text-emerald-600 mr-1">✓ 저장됨</span>
                    <button v-if="statusOf(row.app) !== 'pending' || row.app.hasResult" type="button" @click="clearRow(row)"
                      class="px-2 py-1 rounded-lg border border-rose-200 text-11 font-bold text-rose-600 hover:bg-rose-50">삭제</button>
                  </template>
                </td>
              </template>
              <template v-else>
                <td class="px-2 py-1.5 border border-slate-200 text-center" :class="STATUS[statusOf(row.app)].cell" :title="cellTitle(row.app)">
                  <span class="px-1.5 py-0.5 rounded-md text-10 font-black whitespace-nowrap" :class="STATUS[statusOf(row.app)].badge">{{ STATUS[statusOf(row.app)].label }}</span><sup v-if="syncMarkOf(row.app)" class="ml-0.5 text-11 font-black" :class="MARK[syncMarkOf(row.app)].cls" :title="MARK[syncMarkOf(row.app)].title">{{ MARK[syncMarkOf(row.app)].sym }}</sup>
                  <p v-if="PASS.has(statusOf(row.app)) && minWarnOnPass(minOf(row.st, row.app))" class="m-0 mt-0.5 text-10 font-black text-rose-600">⚠ 최저 미충족인데 합격</p>
                </td>
                <td class="px-2 py-1.5 border border-slate-200 text-center text-slate-700">{{ ['wait', 'chuga', 'fail'].includes(statusOf(row.app)) ? standingOf(row.app) : '' }}</td>
                <td class="px-2 py-1.5 border border-slate-200 text-center font-bold text-slate-700">{{ isRegistered(row.app) ? '등록' : '' }}</td>
                <td v-if="canEdit" class="px-2 py-1.5 border border-slate-200 text-center text-10 text-slate-400">연결 안 됨</td>
              </template>
            </tr>
            <!-- 행별 알림 (경고·오류) -->
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 border-t border-slate-100 text-11 text-slate-500">
        <span v-for="(s, k) in STATUS" :key="k"><span class="px-1.5 py-0.5 rounded-md font-black" :class="s.badge">{{ s.label }}</span></span>
        <span v-if="resultMarks.size" :title="EDITED_TITLE"><sup class="text-11 font-black text-indigo-700">*</sup> 대교협 xlsx 업로드 뒤 학생·교사가 입력·수정·삭제함</span>
        <span v-if="resultMarks.size" :title="ABSENT_TITLE"><sup class="text-11 font-black text-slate-500">†</sup> 대교협 수시 파일에 없는 지원</span>
        <span class="ml-auto">수능최저는 6장 카드와 같은 시스템 판단(참고용)입니다.</span>
      </div>
    </div>

    <!-- 추가입력 창 -->
    <div v-if="manual.open" class="fixed inset-0 z-90 bg-black/40 flex items-center justify-center p-4" @click.self="manual.open = false">
      <div class="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-5 space-y-4">
        <div>
          <p class="text-base font-black text-slate-900 m-0">지원 추가입력</p>
          <p class="text-xs text-slate-500 m-0 mt-1 leading-relaxed">
            대교협 원서 전송 자료에도, 담임이 입력한 대교협 수시 시트에도 없는 지원(종이 원서 등)을 넣습니다.
            추가한 지원은 표에 '추가입력'으로 나오고, 그 줄에서 합불을 입력하면 됩니다. 통계에는 1분 안에 반영됩니다.
          </p>
        </div>

        <div class="grid grid-cols-3 gap-2 items-end">
          <label class="text-xs font-bold text-slate-600">구분
            <select v-model="manual.studentType" class="mt-1 w-full px-2 py-2 rounded-xl border border-slate-300 text-sm">
              <option value="재학생">재학생</option>
              <option value="졸업생">졸업생</option>
            </select>
          </label>
          <template v-if="manual.studentType === '재학생'">
            <label class="text-xs font-bold text-slate-600">학급
              <select v-model="manual.classNo" class="mt-1 w-full px-2 py-2 rounded-xl border border-slate-300 text-sm">
                <option value="">선택</option>
                <option v-for="c in manualClassOptions" :key="c" :value="String(c)">{{ c }}반</option>
              </select>
            </label>
            <label class="text-xs font-bold text-slate-600">번호
              <select v-model="manual.studentNo" class="mt-1 w-full px-2 py-2 rounded-xl border border-slate-300 text-sm">
                <option value="">선택</option>
                <option v-for="n in 40" :key="n" :value="String(n)">{{ n }}번{{ rosterName(manual.classNo, n) ? ` ${maskName(rosterName(manual.classNo, n))}` : '' }}</option>
              </select>
            </label>
          </template>
          <template v-else>
            <label class="text-xs font-bold text-slate-600">졸업 연도
              <input v-model="manual.gradYear" type="text" inputmode="numeric" maxlength="4" placeholder="예: 2025"
                class="mt-1 w-full px-2 py-2 rounded-xl border border-slate-300 text-sm" />
            </label>
            <label class="text-xs font-bold text-slate-600">졸업 당시 학번
              <input v-model="manual.hakbun" type="text" inputmode="numeric" maxlength="5" placeholder="예: 30512"
                class="mt-1 w-full px-2 py-2 rounded-xl border border-slate-300 text-sm" />
            </label>
          </template>
        </div>

        <label class="block text-xs font-bold text-slate-600">이름
          <input v-model="manual.name" type="text" list="manual-name-list" placeholder="이름"
            class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          <datalist id="manual-name-list">
            <option v-for="n in manualNameOptions" :key="n" :value="n" />
          </datalist>
        </label>
        <label class="block text-xs font-bold text-slate-600">대학명
          <input v-model="manual.univ" type="text" list="manual-univ-list" placeholder="예: 서강대학교(서울)"
            class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          <datalist id="manual-univ-list">
            <option v-for="u in univOptions" :key="u" :value="u" />
          </datalist>
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="text-xs font-bold text-slate-600">세부전형
            <input v-model="manual.track" type="text" placeholder="예: 학생부종합(기회균형)"
              class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </label>
          <label class="text-xs font-bold text-slate-600">지원학과(부)
            <input v-model="manual.dept" type="text" placeholder="예: 컴퓨터공학과"
              class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </label>
        </div>

        <p v-if="manual.error" class="text-xs font-bold text-rose-600 m-0 p-2.5 rounded-xl bg-rose-50 border border-rose-200">{{ manual.error }}</p>

        <div class="flex gap-2">
          <button type="button" @click="manual.open = false" class="flex-1 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-600">닫기</button>
          <button type="button" :disabled="manual.busy" @click="saveManual" class="flex-2 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:bg-slate-300">
            {{ manual.busy ? '추가하는 중...' : '추가하기' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { admissionTypeGroup, ADMISSION_TYPE_GROUPS } from '../../utils/admissionTypeGroup.js'
// ────────────────────────────────────────────────────────────────
// 대입 통계(학급별): 학생별 지원 대학과 합불을 한 줄로 보여 주는 표 + 그래프
//  · 보기: 재학생 전체 / 각 학급 / 졸업생 / 재학생+졸업생
//  · 관리자(합불 입력 허용 계정)는 칸을 눌러 합불 입력·수정
//    → 학생 입력 화면(KcueResultPanel)과 같은 규칙의 값으로 kcue_staff_submit_result 에 저장
// ────────────────────────────────────────────────────────────────
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { Doughnut, Bar } from 'vue-chartjs'
import { Chart as ChartJS, BarController, LineController } from 'chart.js'
import { useData } from '../../composables/useStatData'
import { staffIsAllowed, staffSubmitResult, staffClearResult, staffManualAdd, staffManualDelete, staffResultMarks } from '../../../api/kcueResultApi'
import { judgeMinScore, minWarnOnPass, MIN_CHECK_STYLE } from '../../utils/minScoreCheck'
import * as XLSX from 'xlsx'

ChartJS.register(BarController, LineController)   // 막대 그래프 안에 합격률 선을 함께 그림

const { auth, applications, filteredApplications, selectedClass, selectedAcademicYear, isLoadingYearData, maskName, isFullMaskActive, studentMockExamsMap } = useData()

// ── 수능최저 (참고): 6장 카드와 같은 성적 찾기·판정 ──
function examsFor(st) {
  const map = studentMockExamsMap.value
  if (!map || !map.size) return []
  const key = st.apps[0]?.studentKey || st.key
  if (map.has(key)) return map.get(key)
  const name = String(st.name || '').trim()
  const cn = `${String(st.classNum || '').trim()}-${String(st.studentNum || '').trim()}`
  const hits = [...map.entries()].filter(([k]) => k.includes(name))
  const exact = hits.find(([k]) => k.includes(cn))
  if (exact) return exact[1]
  return hits.length === 1 ? hits[0][1] : []
}
// 보이는 학생들의 지원 건별 판정 (성적 자료가 늦게 와도 다시 계산됨)
const minChecks = computed(() => {
  const m = new Map()
  students.value.forEach((st) => {
    const exams = examsFor(st)
    st.apps.forEach((app) => m.set(app, judgeMinScore(app.minScoreReq, app.field, exams, app.dept || '', { year: selectedAcademicYear.value })))
  })
  return m
})
const NO_MIN = { state: 'none', label: '', detail: '', exam: '' }
const minOf = (st, app) => minChecks.value.get(app) || NO_MIN
const minTitle = (m) => [m.label, m.exam && `${m.exam} 기준`, m.detail, m.req && `기준: ${m.req}`, '시스템 판단(참고용)'].filter(Boolean).join('\n')

// ── 합불 상태 (학생 입력 화면의 선택지와 같은 의미) ──
const STATUS = {
  pending:    { label: '발표 전',        badge: 'bg-slate-100 text-slate-500',   cell: 'bg-white border-slate-200',        color: '#CBD5E1' },
  stage1Pass: { label: '1단계 합격',     badge: 'bg-sky-100 text-sky-800',       cell: 'bg-sky-100 border-sky-300',        color: '#38BDF8' },
  wait:       { label: '예비',           badge: 'bg-amber-100 text-amber-800',   cell: 'bg-amber-100 border-amber-300',    color: '#F59E0B' },
  first:      { label: '최초 합격',      badge: 'bg-emerald-600 text-white',     cell: 'bg-emerald-200 border-emerald-400', color: '#059669' },
  chuga:      { label: '충원(추가) 합격', badge: 'bg-teal-500 text-white',        cell: 'bg-teal-200 border-teal-400',      color: '#14B8A6' },
  fail:       { label: '불합격',         badge: 'bg-rose-100 text-rose-700',     cell: 'bg-rose-200 border-rose-400',      color: '#FB7185' },
  stage1Fail: { label: '1단계 불합격',   badge: 'bg-rose-100 text-rose-700',     cell: 'bg-rose-200 border-rose-400',      color: '#E11D48' },
  absent:     { label: '미응시',         badge: 'bg-slate-200 text-slate-600',   cell: 'bg-slate-200 border-slate-300',    color: '#94A3B8' },
}
const PASS = new Set(['first', 'chuga'])

// 예비번호: 숫자뿐 아니라 글자·기호도 그대로 (예: A-12)
const NOT_RANK = new Set(['', '직접입력', '후보순위없음', '-'])
const standingOf = (a) => {
  const r = String(a.rawRow?.col_25 ?? '').trim()
  if (r) return r
  const c = String(a.candidateRank || '').trim()
  return NOT_RANK.has(c) ? '' : c
}
const cleanRank = (v) => String(v ?? '').replace(/[\r\n\t]/g, '').slice(0, 20)
// 예비번호 칸: 예비·충원은 항상, 불합격은 이미 예비번호가 있을 때만
const showRank = (app) => {
  const d = draftOf(app)
  if (d.status === 'wait' || d.status === 'chuga') return true
  return d.status === 'fail' && !!(String(d.rank || '').trim() || standingOf(app))
}

// 저장된 값 → 화면 상태 (시트 표기 차이도 흡수)
function statusOf(a) {
  const final = String(a.finalStage || '').trim()
  const fail = String(a.failReason || '').trim()
  const stage1 = String(a.stage1 || '').trim()
  if (/충원|추합|추가/.test(final)) return 'chuga'
  if (/^(합격|최초합격|최초합|등록)$/.test(final)) return 'first'
  if (final.includes('불합')) {
    if (fail.includes('1단계') || stage1.includes('불합')) return 'stage1Fail'
    if (fail.includes('미응시')) return 'absent'
    return 'fail'
  }
  if (final.includes('합격')) return 'first'
  if (stage1.includes('불합')) return 'stage1Fail'
  if (standingOf(a)) return 'wait'
  if (stage1 === '합격') return 'stage1Pass'
  return 'pending'
}
const isRegistered = (a) => String(a.registerStatus || '').toUpperCase() === 'Y'
function statusText(a) {
  const s = statusOf(a)
  const r = standingOf(a)
  if ((s === 'wait' || s === 'chuga') && r) return `${STATUS[s].label} ${r}번`
  return STATUS[s].label
}
const subLine = (a) => [a.admissionDetailType || a.admissionType, a.dept].filter(Boolean).join(' · ')
const appKeyOf = (a) => String(a.rawRow?._app_key || '').trim()

// ── 보기 범위 ──
//  학급은 위쪽 공통 필터의 '학급'(selectedClass)을 그대로 씀
//  표·그래프는 공통 필터(학급·계열·전형·세부전형·지역·검색)를 모두 거친 filteredApplications 로 그림
const view = computed({
  get: () => String(selectedClass.value ?? 'ALL'),
  set: (v) => { selectedClass.value = /^\d+$/.test(v) ? Number(v) : v },   // 위쪽 학급 칸과 같은 형식(반은 숫자)
})
const isGrad = (a) => a.isGraduate || a.studentType === '졸업생' || String(a.classNum).includes('졸업')
const rows = computed(() => (applications.value || []).filter((a) => a && a.name && a.univName))
const classList = computed(() => [...new Set(rows.value.filter((a) => !isGrad(a)).map((a) => String(a.classNum)))]
  .filter(Boolean).sort((x, y) => (Number(x) || 99) - (Number(y) || 99)))
const classLabel = (c) => (/^\d+$/.test(c) ? `${c}반` : c)
// 제목 옆에 지금 보는 범위 표시
const viewLabel = computed(() => ({ ALL: '재학생 + 졸업생', ENROLLED: '재학생 전체', 졸업생: '졸업생', GRADUATE: '졸업생' }[view.value] || classLabel(view.value)))
const inView = computed(() => (filteredApplications.value || []).filter((a) => a && a.name && a.univName))

const students = computed(() => {
  const m = new Map()
  inView.value.forEach((a) => {
    const key = a.studentKey || `${a.classNum}-${a.studentNum}_${a.name}`
    if (!m.has(key)) m.set(key, { key, name: a.name, classNum: a.classNum, studentNum: a.studentNum, grad: isGrad(a), apps: [] })
    m.get(key).apps.push(a)
  })
  const list = [...m.values()]
  list.forEach((st) => { st.passCount = st.apps.filter((a) => PASS.has(statusOf(a))).length })
  return list.sort((x, y) => (x.grad === y.grad ? 0 : x.grad ? 1 : -1)
    || (Number(x.classNum) || 999) - (Number(y.classNum) || 999)
    || String(x.classNum).localeCompare(String(y.classNum), 'ko')
    || (Number(x.studentNum) || 999) - (Number(y.studentNum) || 999))
})
const maxApps = computed(() => Math.max(6, ...students.value.map((s) => s.apps.length)))
const showClass = (st) => (isFullMaskActive() ? '*' : st.grad ? (String(st.classNum).includes('졸업') ? st.classNum : '졸업') : classLabel(String(st.classNum)))

const kpis = computed(() => {
  const apps = inView.value
  const cnt = (k) => apps.filter((a) => statusOf(a) === k).length
  const pass = apps.filter((a) => PASS.has(statusOf(a))).length
  const passStudents = students.value.filter((s) => s.passCount > 0).length
  const n = students.value.length
  return [
    { label: '학생', value: `${n}명` },
    { label: '지원', value: `${apps.length}건`, sub: n ? `1인 평균 ${(apps.length / n).toFixed(1)}건` : '' },
    { label: '합격 (최초+충원)', value: `${pass}건`, color: 'text-emerald-700', sub: `최초 ${cnt('first')} · 충원 ${cnt('chuga')}` },
    { label: '합격 학생', value: `${passStudents}명`, color: 'text-emerald-700', sub: n ? `${Math.round((passStudents / n) * 100)}%` : '' },
    { label: '예비 대기', value: `${cnt('wait')}건`, color: 'text-amber-600' },
    { label: '발표 전', value: `${cnt('pending') + cnt('stage1Pass')}건`, color: 'text-slate-500', sub: cnt('stage1Pass') ? `1단계 합격 ${cnt('stage1Pass')}` : '' },
  ]
})

// ── 그래프 ──
const doughnutData = computed(() => {
  const keys = Object.keys(STATUS)
  const counts = keys.map((k) => inView.value.filter((a) => statusOf(a) === k).length)
  const used = keys.map((k, i) => ({ k, n: counts[i] })).filter((x) => x.n > 0)
  return {
    labels: used.map((x) => STATUS[x.k].label),
    datasets: [{ data: used.map((x) => x.n), backgroundColor: used.map((x) => STATUS[x.k].color), borderWidth: 1 }],
  }
})
const doughnutOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } } } }

// 학급별(전체 보기) 또는 학생별(한 학급 보기) 누적 막대
const GROUPS = [
  { label: '합격', keys: ['first', 'chuga'], color: '#059669' },
  { label: '예비', keys: ['wait'], color: '#F59E0B' },
  { label: '불합격', keys: ['fail', 'stage1Fail', 'absent'], color: '#FB7185' },
  { label: '발표 전', keys: ['pending', 'stage1Pass'], color: '#CBD5E1' },
]
const byStudent = computed(() => !['ALL', 'ENROLLED'].includes(view.value))   // 한 반·졸업생은 학생별 그래프
const groupChartTitle = computed(() => (byStudent.value ? '학생별 합불 (지원 건수)' : '학급별 합불 (지원 건수)'))
const groupBarData = computed(() => {
  let labels = []
  let buckets = []
  if (byStudent.value) {
    labels = students.value.map((s) => maskName(s.name))
    buckets = students.value.map((s) => s.apps)
  } else {
    const m = new Map()
    inView.value.forEach((a) => {
      const k = isGrad(a) ? '졸업생' : classLabel(String(a.classNum))
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(a)
    })
    const keys = [...m.keys()].sort((x, y) => (x === '졸업생') - (y === '졸업생') || (parseInt(x, 10) || 99) - (parseInt(y, 10) || 99))
    labels = keys
    buckets = keys.map((k) => m.get(k))
  }
  return {
    labels,
    datasets: GROUPS.map((g) => ({
      label: g.label,
      backgroundColor: g.color,
      data: buckets.map((apps) => apps.filter((a) => g.keys.includes(statusOf(a))).length),
    })),
  }
})
const stackedOptions = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { x: { stacked: true, ticks: { font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
}

// 전형 유형 (대입 통계 '전형 유형별 지원 현황'과 같은 규칙: utils/admissionTypeGroup.js)
const typeOf = admissionTypeGroup
const typeStats = computed(() => {
  const order = ADMISSION_TYPE_GROUPS
  const stats = order.map((t) => {
    const apps = inView.value.filter((a) => typeOf(a) === t)
    const decided = apps.filter((a) => !['pending', 'stage1Pass', 'wait'].includes(statusOf(a)))
    const pass = apps.filter((a) => PASS.has(statusOf(a))).length
    // 합격률 = 합격 ÷ 지원 (막대와 같은 기준). 발표 난 건수는 툴팁에만
    return { t, total: apps.length, pass, decided: decided.length, rate: apps.length ? Math.round((pass / apps.length) * 1000) / 10 : 0 }
  }).filter((x) => x.total > 0)
  return stats
})
const typeBarData = computed(() => {
  const stats = typeStats.value
  return {
    labels: stats.map((x) => x.t),
    datasets: [
      { type: 'bar', label: '지원', backgroundColor: '#C7D2FE', data: stats.map((x) => x.total), yAxisID: 'y' },
      { type: 'bar', label: '합격', backgroundColor: '#059669', data: stats.map((x) => x.pass), yAxisID: 'y' },
      { type: 'line', label: '합격률(%)', borderColor: '#F97316', backgroundColor: '#F97316', data: stats.map((x) => x.rate), yAxisID: 'y1', tension: 0 },
    ],
  }
})
const typeOptions = {
  responsive: true, maintainAspectRatio: false,
  plugins: {
    legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
    tooltip: {
      callbacks: {
        label: (ctx) => {
          const x = typeStats.value[ctx.dataIndex]
          if (!x) return ctx.formattedValue
          if (ctx.dataset.type === 'line') return `합격률 ${x.rate}% (지원 ${x.total}건 중 합격 ${x.pass}건)`
          return `${ctx.dataset.label} ${ctx.formattedValue}건`
        },
        afterBody: (items) => {
          const x = typeStats.value[items[0]?.dataIndex]
          return x ? `결과 입력(발표) ${x.decided}건 · 미입력·발표 전 ${x.total - x.decided}건` : ''
        },
      },
    },
  },
  scales: {
    y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: '건수' } },
    y1: { beginAtZero: true, max: 100, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: '합격률 %' } },
  },
}

// ── 교사·관리자 합불 입력 (표 안에서 바로) ──
const staffOk = ref(false)
const staffChecked = ref(false)
const isStaffUser = computed(() => auth.isAdmin || auth.isTeacher)
const hasLinkedRows = computed(() => rows.value.some((a) => appKeyOf(a)))
// 교사·관리자는 입력 권한 확인이 끝난 뒤에 표를 그림 (확인 전 '보기 전용' 모양이 잠깐 보였다가 바뀌는 것 방지)
const ready = computed(() => !isStaffUser.value || staffChecked.value)
const canEdit = computed(() => isStaffUser.value && staffOk.value && hasLinkedRows.value)
// 이 화면의 기본 보기('재학생 전체')는 StatView 의 탭별 기본값(applyTabDefaultClass)이 맞춤
// 로그인 정보가 늦게 들어와도 교사·관리자로 확인되는 순간 권한 확인 시작
//  확인이 '안 됨'으로 나오면 로그인 정보가 덜 준비됐거나 순간 오류일 수 있어 자동으로 다시 확인
//  (2초 뒤 1번만. 그래도 안 되면 '보기 전용'으로 둠 → 새로고침하면 처음부터 다시)
const STAFF_RETRY_DELAYS = [2000]
let staffCheckStarted = false
let staffRetryTimer = null
let staffLeft = false // 화면을 떠났으면 더 확인하지 않음
async function checkStaff() {
  try {
    staffOk.value = await staffIsAllowed()
  } catch {
    staffOk.value = false
  }
}
watch(isStaffUser, async (v) => {
  if (!v || staffCheckStarted) return
  staffCheckStarted = true
  await checkStaff()
  staffChecked.value = true
  for (const delay of STAFF_RETRY_DELAYS) {
    if (staffOk.value) break
    await new Promise((r) => { staffRetryTimer = setTimeout(r, delay) })
    staffRetryTimer = null
    if (staffLeft) return
    await checkStaff()
  }
}, { immediate: true })
onBeforeUnmount(() => {
  staffLeft = true
  if (staffRetryTimer) clearTimeout(staffRetryTimer)
})
const editableApp = (a) => canEdit.value && !!appKeyOf(a)

// ── '*' 표시: 학생·교사가 화면에서 입력·수정·삭제했고, 지금 결과가 마지막 대교협 xlsx 값과 다른 지원 ──
//  다음 xlsx 가 같은 결과로 들어오면 자연히 사라지고, 여전히 다르면 남음
const resultMarks = ref(new Map())   // app_key → { s: 대교협 시트 값, t: 화면 입력 있음, x: 대교협 수시 파일에 없는 지원, b/a: 마지막 앱 입력자·시각 }
async function loadResultMarks() {
  if (!staffOk.value || !hasLinkedRows.value || !selectedAcademicYear.value) return
  try {
    const list = await staffResultMarks(selectedAcademicYear.value)
    resultMarks.value = new Map((list || []).map((x) => [x.k, { s: x.s || {}, t: !!x.t, x: !!x.x, b: x.b || '', a: x.a || '' }]))
  } catch {
    resultMarks.value = new Map()   // 서버에 18단계가 없으면 표시 없이 그대로
  }
}
watch([staffOk, hasLinkedRows, selectedAcademicYear], loadResultMarks, { immediate: true })
const sheetAsApp = (s) => ({
  stage1: s.stage1 || '', finalStage: s.final || '', failReason: s.fail_reason || '',
  candidateRank: s.wait_type || '', registerStatus: s.register || '', rawRow: { col_25: s.wait_rank || '' },
})
// 화면에 보이는 뜻(결과 / 예비번호 / 등록)으로 비교 — 시트 표기 차이는 무시
const shownOf = (a) => {
  const c = currentOf(a)
  return `${c.status}|${['wait', 'chuga', 'fail'].includes(c.status) ? c.rank : ''}|${PASS.has(c.status) && c.register ? 'Y' : ''}`
}
// '' = 표시 없음 / 'diff' = 대교협 값과 다름(*) / 'absent' = 대교협 수시 파일에 없는 지원인데 결과가 있음(†)
function syncMarkOf(a) {
  const m = resultMarks.value.get(appKeyOf(a))
  if (!m || !m.t || shownOf(a) === shownOf(sheetAsApp(m.s))) return ''
  return m.x ? 'absent' : 'diff'
}
const isEditedSinceSheet = (a) => syncMarkOf(a) !== ''
// 이 화면에서 저장·삭제한 건도 바로 '화면 입력 있음'으로
function markTouched(a) {
  const k = appKeyOf(a)
  if (!k) return
  const next = new Map(resultMarks.value)
  const old = next.get(k)
  next.set(k, { s: old?.s || {}, t: true, x: old ? old.x : true, b: '교사', a: new Date().toISOString() })
  resultMarks.value = next
}
const EDITED_TITLE = '대교협 xlsx를 올린 뒤 학생·교사가 입력·수정·삭제한 결과입니다 (지금 대교협 자료와 다름).\n다음 대교협 xlsx에 같은 결과로 들어오면 * 가 사라집니다.'
const ABSENT_TITLE = '대교협 수시 파일에 없는 지원입니다 (추가입력·전송 기록에만 있는 지원 등).\n앱에서 입력한 결과가 대교협에는 없습니다.'
const MARK = {
  diff:   { sym: '*', cls: 'text-indigo-700', title: EDITED_TITLE },
  absent: { sym: '†', cls: 'text-slate-500', title: ABSENT_TITLE },
}

// ── 대교협 미반영만 보기 · 내보내기 ──
const onlyUnsynced = ref(false)
const unsyncedApps = computed(() => inView.value.filter((a) => isEditedSinceSheet(a)))
const sheetText = (a) => {
  const m = resultMarks.value.get(appKeyOf(a))
  if (!m || m.x) return '(대교협 파일에 없음)'
  const s = sheetAsApp(m.s)
  const t = statusOf(s) === 'pending' ? '(빈칸)' : statusText(s)
  return t + (PASS.has(statusOf(s)) && isRegistered(s) ? ' · 등록' : '')
}
const appText = (a) => statusText(a) + (PASS.has(statusOf(a)) && isRegistered(a) ? ' · 등록' : '')
function exportUnsynced() {
  const list = unsyncedApps.value
  if (!list.length) return
  const fmtAt = (v) => {
    const d = new Date(v)
    return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  const rows = [...list]
    .sort((x, y) => (Number(x.classNum) || 999) - (Number(y.classNum) || 999) || (Number(x.studentNum) || 999) - (Number(y.studentNum) || 999))
    .map((a) => {
      const m = resultMarks.value.get(appKeyOf(a)) || {}
      return {
        반: isGrad(a) ? '졸업' : a.classNum, 번호: a.studentNum, 이름: maskName(a.name),
        대학: a.univName, 전형: a.admissionDetailType || a.admissionType || '', 모집단위: a.dept || '',
        '앱 결과': appText(a), '대교협 결과': sheetText(a),
        구분: syncMarkOf(a) === 'absent' ? '대교협 파일에 없는 지원' : '대교협 값과 다름',
        '마지막 앱 입력': [m.b, fmtAt(m.a)].filter(Boolean).join(' '),
      }
    })
  const ws = XLSX.utils.json_to_sheet(rows)
  ws['!cols'] = [6, 5, 8, 22, 22, 22, 14, 18, 20, 20].map((w) => ({ wch: w }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '대교협 미반영')
  XLSX.writeFile(wb, `대교협미반영_${selectedAcademicYear.value}_${viewLabel.value.replace(/[\\/:*?"<>|\s]+/g, '')}.xlsx`)
}
function cellTitle(a) {
  if (!isStaffUser.value || appKeyOf(a)) return ''
  return '합불 입력 시스템과 연결되지 않은 지원이라 여기서 수정할 수 없습니다.'
}

// 표에 그릴 행: 지원 한 건 = 한 행 (반·번호·이름은 학생의 첫 행에서 합침)
//  '대교협 미반영만 보기'면 * · † 표시가 있는 지원만
const tableRows = computed(() => students.value.flatMap((st) => {
  const apps = onlyUnsynced.value ? st.apps.filter((a) => isEditedSinceSheet(a)) : st.apps
  return apps.map((app, idx) => ({
    id: `${st.key}#${st.apps.indexOf(app)}`, st, app, idx, first: idx === 0, span: apps.length,
  }))
}))

// 행마다 고치는 중인 값 (저장 전)
const drafts = ref(new Map())
const currentOf = (app) => ({ status: statusOf(app), rank: standingOf(app), register: isRegistered(app) })
const draftOf = (app) => drafts.value.get(app) || currentOf(app)
function setDraft(app, patch) {
  const next = { ...draftOf(app), ...patch }
  if (!PASS.has(next.status)) next.register = false
  if (!['wait', 'chuga', 'fail'].includes(next.status)) next.rank = ''
  drafts.value.set(app, next)
}
const isDirty = (app) => {
  const d = drafts.value.get(app)
  if (!d) return false
  const c = currentOf(app)
  return d.status !== c.status || String(d.rank || '') !== String(c.rank || '') || !!d.register !== !!c.register
}
const cancelDraft = (app) => drafts.value.delete(app)
const busyKey = ref('')

// 화면 선택 → 학생 입력 화면(KcueResultPanel.cleanedValues)과 같은 규칙의 저장 값
function toValues(status, rankRaw, register, prevStage1) {
  const rank = cleanRank(rankRaw).trim()   // 예비번호는 글자·기호도 그대로
  const v = { stage1: prevStage1 === '합격' ? '합격' : '', final: '', fail_reason: '', wait_type: '', wait_rank: '', register: '' }
  if (status === 'stage1Pass') v.stage1 = '합격'
  else if (status === 'wait') { v.wait_type = '직접입력'; v.wait_rank = rank }
  else if (status === 'first') { v.final = '합격'; v.register = register ? 'Y' : '' }
  else if (status === 'chuga') {
    v.final = '충원합격'; v.register = register ? 'Y' : ''
    if (rank) { v.wait_type = '직접입력'; v.wait_rank = rank }
  } else if (status === 'fail') {
    v.final = '불합격'; v.fail_reason = '불합격'
    if (rank) { v.wait_type = '직접입력'; v.wait_rank = rank } else v.wait_type = '후보순위없음'
  } else if (status === 'stage1Fail') {
    v.stage1 = '불합격'; v.final = '불합격'; v.fail_reason = '1단계 불합격'; v.wait_type = '후보순위없음'
  } else if (status === 'absent') {
    v.final = '불합격'; v.fail_reason = '미응시'; v.wait_type = '후보순위없음'
  }
  return v
}

// 저장 후 화면의 행도 서버 통계 행과 같은 모양으로 바로 고침 (result_to_sheet 와 같은 대응)
function applyLocally(app, v) {
  app.stage1 = v.stage1
  app.finalStage = v.final
  app.failReason = v.fail_reason
  app.candidateRank = v.wait_type === '직접입력' && v.wait_rank ? v.wait_rank : v.wait_type
  app.registerStatus = v.register
  app.hasResult = Object.values(v).some((x) => x !== '')
  app.rawRow = { ...(app.rawRow || {}), col_25: v.wait_rank }
}

// 행별 저장 상태 (저장 버튼 없이 바로 저장)
const rowError = ref({})
const savedKey = ref('')
let savedTimer = null

// 바뀐 행을 바로 저장. 예비인데 번호가 없으면 저장하지 않고 기다림('입력 중')
async function saveRow(row) {
  const app = row.app
  const d = draftOf(app)
  if (!isDirty(app) || busyKey.value === row.id) return
  if (d.status === 'wait' && !String(d.rank || '').trim()) return
  if (PASS.has(d.status) && minWarnOnPass(minOf(row.st, app))) {
    const m = minOf(row.st, app)
    if (!window.confirm(`시스템 판단(참고용)으로는 수능최저 미충족입니다.\n${m.detail || ''}\n\n그래도 합격으로 저장할까요?`)) {
      cancelDraft(app)
      return
    }
  }
  const vals = toValues(d.status, d.rank, d.register, String(app.stage1 || '').trim())
  if (!Object.values(vals).some((x) => x !== '')) {
    // '발표 전'으로 바꿈 = 입력된 결과 지우기
    if (!(statusOf(app) !== 'pending' || app.hasResult)) { cancelDraft(app); return }
    await clearRow(row)
    if (drafts.value.has(app)) cancelDraft(app)
    return
  }
  busyKey.value = row.id
  delete rowError.value[row.id]
  try {
    const res = await staffSubmitResult(appKeyOf(app), vals, true)
    if (res?.status !== 'saved') throw new Error('저장하지 못했습니다. 잠시 후 다시 시도하세요.')
    applyLocally(app, vals)
    markTouched(app)
    drafts.value.delete(app)
    savedKey.value = row.id
    clearTimeout(savedTimer)
    savedTimer = setTimeout(() => { savedKey.value = '' }, 2000)
  } catch (e) {
    rowError.value = { ...rowError.value, [row.id]: e.message || '저장 중 오류가 발생했습니다.' }
  } finally {
    busyKey.value = ''
  }
}

// 결과를 고르면 바로 저장. 예비·충원·불합격은 예비번호 칸으로 이동 (예비는 번호까지 넣어야 저장)
function onStatusChange(row, ri, status) {
  setDraft(row.app, { status })
  if (status === 'wait') { nextTick(() => focusCell(ri, 1)); return }
  saveRow(row)
  // 충원은 예비번호 칸으로, 불합격은 예비번호가 이미 있을 때만 (없으면 칸 자체가 없음)
  if (status === 'chuga' || (status === 'fail' && showRank(row.app))) nextTick(() => focusCell(ri, 1))
}

// 표 안 칸 이동: 방향키 ↑↓←→, Enter(아래 칸). 칸을 떠나면 그 줄은 바로 저장
function focusCell(r, c) {
  const el = document.querySelector(`[data-r="${r}"][data-c="${c}"]`)
  if (el) { el.focus(); if (el.select) el.select(); return true }
  return false
}
function onGridKey(e, row, ri, c) {
  const k = e.key
  let dr = 0
  let dc = 0
  if (k === 'ArrowUp') dr = -1
  else if (k === 'ArrowDown' || k === 'Enter') dr = 1
  else if (k === 'ArrowLeft') dc = -1
  else if (k === 'ArrowRight') dc = 1
  else return
  // 글자 칸에서 ←→ 는 커서가 끝에 있을 때만 칸 이동
  if (dc && e.target.tagName === 'INPUT' && e.target.type === 'text') {
    const { selectionStart: s, selectionEnd: en, value } = e.target
    if (s !== en || (dc < 0 && s > 0) || (dc > 0 && s < value.length)) return
  }
  e.preventDefault()
  saveRow(row)
  const total = tableRows.value.length
  if (dc) {
    for (let cc = c + dc; cc >= 0 && cc <= 2; cc += dc) if (focusCell(ri, cc)) return
    return
  }
  // 위·아래: 같은 칸이 있는 가장 가까운 줄로, 없으면 그 줄의 '결과' 칸으로
  for (let r = ri + dr; r >= 0 && r < total; r += dr) {
    if (focusCell(r, c) || focusCell(r, 0)) return
  }
}

// [삭제]: 입력된 합불 결과를 지워 '발표 전'으로
async function clearRow(row) {
  const app = row.app
  if (!window.confirm(`${maskName(row.st.name)} · ${app.univName}\n입력된 합불 결과를 지울까요? ('발표 전'으로 돌아갑니다)`)) return
  busyKey.value = row.id
  try {
    const res = await staffClearResult(appKeyOf(app))
    if (res?.status !== 'saved') throw new Error('지우지 못했습니다.')
    applyLocally(app, { stage1: '', final: '', fail_reason: '', wait_type: '', wait_rank: '', register: '' })
    markTouched(app)
    drafts.value.delete(app)
  } catch (e) {
    const msg = String(e.message || '')
    window.alert(/kcue_staff_clear_result|function|Could not find/.test(msg)
      ? '서버에 지우기 기능이 아직 없습니다. 관리자에게 서버 SQL 설치를 요청하세요.'
      : (msg || '지우는 중 오류가 발생했습니다.'))
  } finally {
    busyKey.value = ''
  }
}
// ── 추가입력 (대교협 자료에 없는 지원: 종이 원서 등) ──
const isManualApp = (a) => a?.dataOrigin === 'manual' || a?.rawRow?._origin === 'manual'
const manual = ref({ open: false, busy: false, error: '', studentType: '재학생', classNo: '', studentNo: '', gradYear: '', hakbun: '', name: '', univ: '', track: '', dept: '' })
const manualClassOptions = computed(() => [...new Set([...classList.value.map(Number).filter(Boolean), ...Array.from({ length: 11 }, (_, i) => i + 1)])].sort((x, y) => x - y))
// 자료에 있는 재학생 이름 (학급·번호로 찾기)
const rosterName = (classNo, no) => {
  if (!classNo || !no) return ''
  const hit = rows.value.find((a) => !isGrad(a) && String(a.classNum) === String(classNo) && String(a.studentNum) === String(no))
  return hit ? hit.name : ''
}
const manualNameOptions = computed(() => {
  const m = manual.value
  const list = rows.value.filter((a) => (m.studentType === '재학생'
    ? !isGrad(a) && (!m.classNo || String(a.classNum) === String(m.classNo))
    : isGrad(a)))
  return [...new Set(list.map((a) => a.name))].sort((x, y) => x.localeCompare(y, 'ko'))
})
const univOptions = computed(() => [...new Set(rows.value.map((a) => a.univName).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'ko')))
// 학급·번호를 고르면 이름을 자동으로 채움 (자료에 있을 때)
watch(() => [manual.value.classNo, manual.value.studentNo], ([c, n]) => {
  if (manual.value.studentType !== '재학생') return
  const nm = rosterName(c, n)
  if (nm) manual.value.name = nm
})

function openManual() {
  const [c, n] = String(selectedClass.value).match(/^\d+$/) ? [String(selectedClass.value), ''] : ['', '']
  manual.value = { open: true, busy: false, error: '', studentType: '재학생', classNo: c, studentNo: n, gradYear: '', hakbun: '', name: '', univ: '', track: '', dept: '' }
}

async function saveManual() {
  const m = manual.value
  m.error = ''
  const p = { student_type: m.studentType, name: m.name.trim(), univ_name: m.univ.trim(), track: m.track.trim(), dept: m.dept.trim() }
  if (m.studentType === '재학생') {
    if (!m.classNo || !m.studentNo) { m.error = '학급과 번호를 고르세요.'; return }
    p.class_no = m.classNo; p.student_no = m.studentNo
  } else {
    if (!/^\d{4}$/.test(m.gradYear) || !/^\d{5}$/.test(m.hakbun)) { m.error = '졸업 연도(4자리)와 졸업 당시 학번(5자리)을 입력하세요.'; return }
    p.grad_year = m.gradYear; p.hakbun = m.hakbun
  }
  if (!p.name) { m.error = '이름을 입력하세요.'; return }
  if (!p.univ_name) { m.error = '대학명을 입력하세요.'; return }
  m.busy = true
  try {
    const res = await staffManualAdd(p)
    if (res?.status !== 'saved') throw new Error('추가하지 못했습니다.')
    // 통계 다시 계산(1분)을 기다리지 않고 표에 바로 넣음
    const grad = m.studentType === '졸업생'
    const classNum = grad ? `${m.gradYear}졸업` : String(Number(m.classNo))
    const studentNum = grad ? String(Number(m.hakbun.slice(3, 5))) : String(Number(m.studentNo))
    const same = rows.value.find((a) => a.name === p.name && String(a.classNum) === classNum && String(a.studentNum) === studentNum)
    applications.value.push({
      id: `manual_${res.app_key}`, grade: 3, classNum, studentNum, name: p.name,
      studentKey: same?.studentKey || `3-${classNum}-${studentNum}_${p.name}`,
      isGraduate: grad, studentType: m.studentType, schoolType: /전문대|보건대|기능대|폴리텍/.test(p.univ_name) ? '전문대' : '일반대',
      univName: p.univ_name, period: '수시', admissionType: p.track, admissionMajorType: p.track, admissionDetailType: p.track,
      field: same?.field || '', dept: p.dept, region: '', minScoreReq: '',
      stage1: '', finalStage: '', failReason: '', candidateRank: '', registerStatus: '', hasResult: false,
      dataOrigin: 'manual', rawRow: { _app_key: res.app_key, _origin: 'manual' },
    })
    m.open = false
  } catch (e) {
    const msg = String(e.message || '')
    m.error = /kcue_staff_manual_add|Could not find|function/.test(msg)
      ? '서버에 추가입력 기능이 아직 없습니다. 관리자에게 서버 SQL 설치를 요청하세요.'
      : (msg || '추가하는 중 오류가 발생했습니다.')
  } finally {
    m.busy = false
  }
}

async function deleteManual(row) {
  const app = row.app
  if (!window.confirm(`${maskName(row.st.name)} · ${app.univName}\n추가입력한 이 지원을 지울까요?`)) return
  try {
    await staffManualDelete(appKeyOf(app))
    const i = applications.value.indexOf(app)
    if (i >= 0) applications.value.splice(i, 1)
  } catch (e) {
    window.alert(e.message || '지우는 중 오류가 발생했습니다.')
  }
}

</script>
