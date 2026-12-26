// 학교장 추천 선발 화면의 규칙 (화면 없이 시험할 수 있게 따로 둔다)
import { roundLabel } from '../../../utils/principalTerm.js'
import { checkIsGraduate } from '../../../utils/ruralGraduationHelper.js'
import { showScore } from '../../../utils/scoreFormat.js'

// ── 일정 ──────────────────────────────────────────────

/** 차수 일정의 세 기간. dateField 는 날짜만 적는 칸 */
export const PERIODS = [
  { kind: 'apply', title: '희망자 접수 기간', endWord: '마감', tone: 'blue', dateField: null },
  { kind: 'eval', title: '대상자 선정 협의 기간', endWord: '종료', tone: 'indigo', dateField: 'eval_date' },
  { kind: 'announce', title: '선정 결과 공지 기간', endWord: '종료', tone: 'purple', dateField: 'announce_date' },
]

const SCHEDULE_FIELDS = [
  'apply_start', 'apply_end',
  'eval_start', 'eval_end', 'eval_date',
  'announce_start', 'announce_end', 'announce_date',
]

export const blankSchedule = () => Object.fromEntries(SCHEDULE_FIELDS.map((f) => [f, '']))

/** 시작 일시가 있으면 그 날짜를 '날짜만' 칸에도 적는다 */
export function copyStartDate(sched, kind) {
  const p = PERIODS.find((x) => x.kind === kind)
  if (!sched || !p?.dateField) return
  const start = sched[`${kind}_start`]
  if (start) sched[p.dateField] = start.slice(0, 10)
}

export function copyAllStartDates(sched) {
  copyStartDate(sched, 'eval')
  copyStartDate(sched, 'announce')
}

/** 기간을 시작 09:00, 끝 18:00 으로 맞춘다. 날짜가 비었으면 today(YYYY-MM-DD) */
export function snapToOfficeHours(sched, kind, today) {
  const p = PERIODS.find((x) => x.kind === kind)
  if (!sched || !p) return
  const day = (v) => (v || '').slice(0, 10)
  const from = day(sched[`${kind}_start`]) || (p.dateField ? day(sched[p.dateField]) : '') || today
  const to = day(sched[`${kind}_end`]) || from
  sched[`${kind}_start`] = `${from}T09:00`
  sched[`${kind}_end`] = `${to}T18:00`
  copyStartDate(sched, kind)
}

/** 오늘 날짜 (한국 시간, YYYY-MM-DD) */
export const todayInSeoul = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })

/** 화면 상태 → DB 에 적을 상태 (대기중은 DB 에 taking 으로 둔다) */
export const storedStatus = (displayStatus) => (displayStatus === 'DRAFT' ? 'taking' : displayStatus)

/** 'YYYY-MM-DD HH:MM:SS' (브라우저 시간대) */
export function stamp(value) {
  if (!value) return ''
  const d = new Date(value)
  const two = (n) => String(n).padStart(2, '0')
  const date = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
  const time = [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(':')
  return `${date} ${time}`
}

/** 접수가 이미 시작된 차수 중 가장 늦은 것 (없으면 첫 차수) */
export function latestStartedRound(rounds, scheduleOf, today) {
  if (!rounds.length) return null
  let pick = null
  for (const r of rounds) {
    const start = scheduleOf(r.id)?.apply_start
    if (start && today >= start && (!pick || r.id > pick.id)) pick = r
  }
  return pick || rounds[0]
}

// ── 지원자 묶음 ─────────────────────────────────────────

export const rowKey = (r) => `${r.student_id}-${r.track_id}`

/** 자리 현황 목록 → 모집단위 id 로 정원을 바로 찾는 표 */
export function quotaByTrack(stats) {
  const pairs = (stats?.univs || []).flatMap((college) =>
    college.tracks.map((tr) => [String(tr.track_id), { collegeId: college.univ_id, trackSeats: tr.unit_cap, collegeSeats: college.college_cap }]))
  return new Map(pairs)
}

/** 재학생 먼저(학년·반·번호), 그다음 학번 */
export function byStudentOrder(a, b) {
  const aIn = !checkIsGraduate(a)
  const bIn = !checkIsGraduate(b)
  if (aIn !== bIn) return aIn ? -1 : 1
  if (aIn) {
    for (const f of ['grade', 'class_no', 'seq_no']) {
      const d = (Number(a[f]) || 0) - (Number(b[f]) || 0)
      if (d) return d
    }
  }
  return String(a.student_code || '').localeCompare(String(b.student_code || ''), 'ko', { numeric: true })
}

/**
 * 결과를 '대학 모집단위' 이름으로 묶는다.
 * univApplied 는 거르기 전 전체 결과에서 그 대학 지원 수.
 */
export function bundleByUnit(results, quotaIndex, onlyRow = null) {
  const univApplied = new Map()
  for (const r of results) univApplied.set(r.univ_name, (univApplied.get(r.univ_name) || 0) + 1)

  const groups = new Map()
  for (const r of results) {
    if (onlyRow && !onlyRow(r)) continue
    const key = `${r.univ_name}|${r.track_name}`
    let g = groups.get(key)
    if (!g) {
      const q = quotaIndex.get(String(r.track_id))
      g = {
        key,
        collegeId: q?.collegeId ?? null,
        college: r.univ_name,
        track: r.track_name,
        trackSeats: q?.trackSeats ?? null,
        collegeSeats: q?.collegeSeats ?? null,
        univApplied: univApplied.get(r.univ_name) || 0,
        gradAllowed: r.grad_allowed,
        rows: [],
      }
      groups.set(key, g)
    }
    g.rows.push(r)
  }

  const list = [...groups.values()]
  for (const g of list) g.rows.sort(byStudentOrder)
  return list.sort((a, b) =>
    (a.college || '').localeCompare(b.college || '', 'ko')
    || (a.track || '').localeCompare(b.track || '', 'ko'))
}

/** 대학 단위 자동 추천 버튼은 그 대학의 첫 묶음에만 둔다 */
export function firstGroupOfEachUniv(groups) {
  const firstByCollege = new Map()
  groups.forEach((g) => {
    if (g.collegeId != null && !firstByCollege.has(g.collegeId)) firstByCollege.set(g.collegeId, g.key)
  })
  return new Set(firstByCollege.values())
}

/** 한 모집단위·차수 안에서 등수가 겹치는 줄 (동점 표시용) */
export function tiedRows(results) {
  const buckets = new Map()
  for (const r of results) {
    if (r.unit_place == null) continue
    const k = `${r.track_id}-${r.round_id}-${r.unit_place}`
    buckets.set(k, [...(buckets.get(k) || []), r])
  }
  const tied = new Set()
  for (const rows of buckets.values()) {
    if (rows.length > 1) rows.forEach((r) => tied.add(rowKey(r)))
  }
  return tied
}

/** 지원 수와 정원 비교 문구 */
export function seatLine(applied, quota) {
  if (quota == null) return { quota: null, over: false, note: '정원 제한 없음' }
  const left = quota - applied
  if (left > 0) return { quota, over: false, state: 'left', note: `${left}자리 남음` }
  if (left === 0) return { quota, over: false, state: 'full', note: '정원 충족' }
  return { quota, over: true, state: 'over', note: `${-left}명 초과` }
}

/** 줄 바탕색 구분: lost(마감 뒤 미추천·포기) / won(마감 뒤 추천) / tie(동점) */
export function rowTone(r, roundStatus, tied) {
  if (roundStatus === 'sealed') return r.abandoned || !r.recommended ? 'lost' : 'won'
  return tied ? 'tie' : ''
}

/** 순위 칸: 정원이 있는 모집단위만 순위를 보인다 */
export const rankCell = (r, trackSeats) => (trackSeats != null ? (r.unit_place ?? r.ranking ?? '-') : '-')

/** 총점 칸: '3위 (85점)' / '(2.10등급)' */
export function scoreCell(r, trackSeats) {
  let score = '-'
  if (r.manual_score != null && Number(r.manual_score) > 0) score = `${showScore(r.manual_score)}점`
  else if (r.gpa_overall != null) score = `${Number(r.gpa_overall).toFixed(2)}등급`
  const rank = trackSeats != null && r.ranking != null ? `${r.ranking}위 ` : ''
  return `${rank}(${score})`
}

// ── 차수 표기 ───────────────────────────────────────────
// 지원 줄에는 지원·추천·포기 차수가 따로 있다. 0 은 '사전' 단계.

const WHEN = {
  applied: (r) => ({ pre: r.round === 0 || r.round_id === 0, id: r.round || r.round_id }),
  abandon: (r) => ({ pre: r.abandoned_round === 0 || r.round === 0, id: r.abandoned_round || r.round || r.round_id }),
  recommend: (r) => ({ pre: r.recommended_round === 0 || r.round === 0, id: r.recommended_round || r.round || r.round_id }),
}

/**
 * 차수를 붙인 문구.
 *  pre    사전 단계일 때 문구 (null 이면 사전 구분 없이)
 *  multi  주면 여러 차수일 때만 차수를 붙이고, 아니면 plain(없으면 word)
 */
export function roundPhrase(r, when, fallbackId, word, { pre = null, multi, plain } = {}) {
  const w = WHEN[when](r)
  if (pre != null && w.pre) return pre
  const id = w.id || fallbackId
  const labeled = word ? `${roundLabel(id)} ${word}` : roundLabel(id)
  if (multi === undefined) return labeled
  return multi && id ? labeled : (plain ?? word)
}

/** 이름 앞 '○차 지원' 꼬리표를 붙일지 */
export function showsAppliedTag(r, multi, fallbackId) {
  const pre = r.round === 0 || r.round_id === 0
  return !!((multi || pre) && (r.round !== undefined || r.round_id !== undefined || fallbackId))
}

/** 마감을 막은 정원 초과 목록을 한 줄씩 (sealRound 의 blocked.over) */
export function sealBlockedText(e) {
  const over = e?.blocked?.over
  const head = e?.message || '알 수 없는 문제로 마감하지 못했습니다.'
  if (!Array.isArray(over) || !over.length) return head
  return [head, ...over.map((o) => `· ${o.univ_name} ${o.track_name}: 정원 ${o.cap}명 / 확정 ${o.picked}명`)].join('\n')
}

/** 고르기 상자에 넣을 모집단위 목록 (대학 이름, 그다음 모집단위 이름 순) */
export function trackChoices(results) {
  const seen = new Set()
  const list = []
  for (const r of results) {
    if (seen.has(r.track_id)) continue
    seen.add(r.track_id)
    list.push({ id: r.track_id, univ_name: r.univ_name, track_name: r.track_name })
  }
  return list.sort((a, b) =>
    (a.univ_name || '').localeCompare(b.univ_name || '', 'ko')
    || (a.track_name || '').localeCompare(b.track_name || '', 'ko'))
}

// ── 포기원 판독 ─────────────────────────────────────────

/** AI 판독 결과와 지원자 정보를 맞춰 보고 어긋난 점을 문장으로 */
export function ocrMismatches(analysis, target) {
  const out = []
  if (analysis.document_type !== '포기원') out.push('- 업로드된 문서가 "포기원" 양식이 아닌 것으로 판독되었습니다.')
  const nameOk = analysis.student_name ? analysis.student_name.includes(target.name) : false
  if (!nameOk) out.push(`- 문서의 학생 이름(${analysis.student_name || '인식불가'})이 신청자 이름(${target.name})과 일치하지 않습니다.`)
  const codeOk = analysis.student_code ? String(analysis.student_code).includes(target.student_code) : false
  if (!codeOk) out.push(`- 문서의 학번(${analysis.student_code || '인식불가'})이 신청자 학번(${target.student_code})과 일치하지 않습니다.`)
  if (analysis.is_signed === false) out.push('- 문서 내에 날인 혹은 자필 서명이 확인되지 않았습니다.')
  return out
}
