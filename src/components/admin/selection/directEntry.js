// 관리자가 학교장추천을 직접 넣는 창의 규칙 (화면 없이 시험할 수 있게 따로 둔다)

/** 대학·전형 이름을 공백 없이 맞춰 보는 열쇠 */
export const trackKey = (univ, track) =>
  `${(univ || '').trim().replace(/\s+/g, '')}__${(track || '').trim().replace(/\s+/g, '')}`

const NOT_TARGET = /[×Xx✕✖]|불가/

/** 재학생 명단에 프로필의 졸업생을 더한다 (같은 id 는 한 번만) */
export function mergeStudentPool(enrolled, profiles, isGraduate) {
  const pool = [...(enrolled || [])]
  const ids = new Set(pool.map((s) => s.id))
  for (const p of profiles || []) {
    if (ids.has(p.id)) continue
    if (p.is_enrolled === false || !p.grade || p.grade === 0 || isGraduate(p)) {
      ids.add(p.id)
      pool.push({ ...p, is_enrolled: false, is_graduated: true })
    }
  }
  return pool
}

/** 요강 '추천 인원' 글에서 숫자 정원 (없음·무제한이면 null) */
export function quotaFromText(raw) {
  const text = String(raw || '').trim()
  const n = text.match(/\d+/)
  if (!n || text.includes('없음') || text.includes('무제한')) return null
  return parseInt(n[0], 10)
}

/** 요강 줄의 비고 꼬리표 (비고가 없고 대상이 X/불가면 '지원불가') */
export function remarkTag(reg) {
  return String(reg.remarks || '').trim() || (NOT_TARGET.test(String(reg.target_students || '')) ? '지원불가' : '')
}

/** 요강에는 있는데 대학 목록에 없는 전형 → 새로 넣을 대학 줄 */
export function missingUniversityRows(regRows, univs, term, categoryOf) {
  const have = new Set(univs.map((u) => trackKey(u.univ_name, u.track_name)))
  const rows = []
  for (const r of regRows) {
    const univ = (r.univ_name || '').trim()
    const track = (r.track_name || '').trim()
    if (!univ || !track || have.has(trackKey(univ, track))) continue
    const rawQuota = String(r.quota_limit || '').trim()
    const quota = quotaFromText(rawQuota)
    const target = String(r.target_students || '').trim()
    rows.push({
      univ_name: univ,
      track_name: track,
      track_type: categoryOf(r) || '기타',
      grad_allowed: !String(r.grad_condition || '').trim().includes('지원불가'),
      csat_min: r.csat_min || 'X',
      has_quota: quota !== null,
      quota_limit: quota,
      remarks: JSON.stringify({
        college_cap: quota,
        enrolled_first: target.includes('재학생'),
        raw_quota_limit: rawQuota || null,
        remarks_tag: r.remarks || (NOT_TARGET.test(target) ? '지원불가' : null),
      }),
      ...(term === '정시' ? { term_type: '정시' } : {}),
    })
  }
  return rows
}

/** 대학별 추천 확정 수 */
export function recommendedCountByUniv(apps) {
  const counts = {}
  for (const a of apps || []) {
    if (a.univ_id) counts[a.univ_id] = (counts[a.univ_id] || 0) + 1
  }
  return counts
}

/** 고르기 목록용 대학 줄: 꼬리표와 확정 수를 붙이고 가나다순 */
export function univChoices(univs, regRows, counts) {
  const tags = new Map()
  for (const r of regRows) {
    const tag = remarkTag(r)
    if (tag) tags.set(trackKey(r.univ_name, r.track_name), tag)
  }
  return univs
    .map((u) => {
      let meta = {}
      try { meta = JSON.parse(u.remarks || '{}') } catch { /* 비고가 JSON 이 아님 */ }
      return {
        ...u,
        remarks_tag: tags.get(trackKey(u.univ_name, u.track_name)) || meta?.remarks_tag || null,
        currentRecCount: counts[u.id] || 0,
      }
    })
    .sort((a, b) =>
      (a.univ_name || '').localeCompare(b.univ_name || '', 'ko')
      || (a.track_name || '').localeCompare(b.track_name || '', 'ko'))
}

const SHOW_MAX = 40

/** 학번·이름으로 학생 찾기 (최대 40명) */
export function findStudents(list, query) {
  const q = query.trim().toLowerCase()
  const hit = q
    ? list.filter((s) =>
      String(s.student_code || '').toLowerCase().includes(q)
      || String(s.decryptedName || '').toLowerCase().includes(q))
    : list
  return hit.slice(0, SHOW_MAX)
}

/** 대학명·전형명·꼬리표로 대학 찾기 */
export function findUnivs(list, query) {
  const q = query.trim().toLowerCase()
  if (!q) return list
  return list.filter((u) =>
    [u.univ_name, u.track_name, u.remarks_tag].some((v) => String(v || '').toLowerCase().includes(q)))
}

/** 직권 입력 지원서 내용 */
export function directApplication({ studentId, univId, round, dept, recommend }) {
  return {
    student_id: studentId,
    univ_id: univId,
    round,
    department_name: dept,
    is_recommended: recommend,
    is_abandoned: false,
    is_excluded: false,
    exclude_note: null,
    parent_name: '관리자 직권입력',
    parent_phone: '',
    student_signature_url: 'ADMIN_DIRECT_ASSIGNED',
    parent_signature_url: 'ADMIN_DIRECT_ASSIGNED',
  }
}
