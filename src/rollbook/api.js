import { supabase } from '../utils/supabaseClient.js';
import { decryptText } from '../utils/cryptoUtils.js';
import { fetchSchoolEventRows, schoolEventsToCsv } from '../api/scheduleApi.js';
import { fetchRollbookAttendanceCsv } from '../api/rollbookRosterApi.js';

export function getRollbookSecretToken() {
  try {
    const ticketStr = sessionStorage.getItem('pcm_guest_ticket');
    if (ticketStr) {
      const t = JSON.parse(ticketStr);
      if (t && (t.moduleId === 'rollbook' || t.moduleId === 'rollbook_teacher') && t.token) {
        return String(t.token).trim();
      }
    }
  } catch (e) {}
  try {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const sec = sp.get('sec') || sp.get('token');
      if (sec) return String(sec).trim();
    }
  } catch (e) {}
  return '';
}

/**
 * 출석부 자료는 모두 Supabase 에서 읽음 (구글 스프레드시트·Apps Script·드라이브 연결 없음)
 *  - 명단·개인별 시간표·개인별 출결특기사항: rollbook_timetables · rollbook_student_notes · enrolled_students
 *  - 학사일정: school_events
 *  - 출결기록: get_rollbook_records / save_rollbook_records
 */
export const ROLLBOOK_CONFIG = {
  // 시스템 기본값 (학년, 반 구성)
  SYSTEM_DEFAULTS: {
    TARGET_GRADE: 3,  // 기본 대상 학년
    MAX_GRADE: 3,     // 최대 학년
    MAX_CLASS: 11,    // 최대 반 수 (1~11반)
    MAX_NUMBER: 35    // 최대 학생 번호
  }
};

export const SheetAPI = {
  config: ROLLBOOK_CONFIG,
  systemDefaults: ROLLBOOK_CONFIG.SYSTEM_DEFAULTS,

  /**
   * Fetch rollbook attendance records for a specific date range (YYYY-MM-DD ~ YYYY-MM-DD) with pagination
   * - SECURITY DEFINER RPC(get_rollbook_records)를 사용해 로그인/시크릿토큰 모든 환경에서 일관되게 조회
   * - options.ban / options.studentIds: 특정 반 선택 시 해당 반(ban 또는 student_id) 행만 필터
   * - options.statusMode: 전체 반 조회에서 'experience'면 체험·사유 행만 필터
   */
  async fetchAttendanceRecordsByRange(startDate, endDate, options = {}) {
    if (!supabase) {
      throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
    }
    const sDate = String(startDate || '').trim();
    const eDate = String(endDate || '').trim();
    if (!sDate || !eDate) return [];

    const banFilter = (options.ban && String(options.ban) !== 'all') ? String(options.ban).trim() : '';
    const studentIds = Array.isArray(options.studentIds)
      ? Array.from(new Set(options.studentIds.map(id => String(id || '').trim()).filter(Boolean)))
      : [];
    const statusMode = options.statusMode || 'all';
    const secretToken = getRollbookSecretToken() || null;

    const quoteOrVal = (v) => `"${String(v).replace(/"/g, '')}"`;
    const isAuthError = (err) => !!(
      err && (err.code === '42501' || String(err.message || '').includes('rollbook_unauthorized'))
    );

    const runWithConcurrency = async (items, concurrency, worker) => {
      if (!items.length) return [];
      const results = new Array(items.length);
      let cursor = 0;
      const workerCount = Math.min(Math.max(1, concurrency), items.length);
      await Promise.all(Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          results[idx] = await worker(items[idx], idx);
        }
      }));
      return results.flat();
    };

    const splitDateRangeByMonth = (fromStr, toStr) => {
      const mFrom = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromStr);
      const mTo = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toStr);
      if (!mFrom || !mTo || fromStr >= toStr) return [[fromStr, toStr]];

      const chunks = [];
      let y = Number(mFrom[1]);
      let m = Number(mFrom[2]);
      const endY = Number(mTo[1]);
      const endM = Number(mTo[2]);
      const pad2 = (n) => String(n).padStart(2, '0');

      while (y < endY || (y === endY && m <= endM)) {
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const monthStart = `${y}-${pad2(m)}-01`;
        const monthEnd = `${y}-${pad2(m)}-${pad2(lastDay)}`;
        const chunkStart = monthStart < fromStr ? fromStr : monthStart;
        const chunkEnd = monthEnd > toStr ? toStr : monthEnd;
        if (chunkStart <= chunkEnd) {
          chunks.push([chunkStart, chunkEnd]);
        }
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
      return chunks.length > 0 ? chunks : [[fromStr, toStr]];
    };

    const runRpcQuery = async (rangeStart, rangeEnd, buildFilter = null) => {
      const rows = [];
      const PAGE_SIZE = 1000;
      let offset = 0;

      while (true) {
        let query = supabase
          .rpc('get_rollbook_records', {
            p_start_date: rangeStart,
            p_end_date: rangeEnd,
            p_secret_token: secretToken
          });

        if (typeof buildFilter === 'function') {
          query = buildFilter(query);
        }

        const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
        if (error) {
          const err = new Error(`출결기록 조회 실패: ${error.message || '권한 또는 네트워크 오류'}`);
          err.code = error.code;
          throw err;
        }

        const batch = Array.isArray(data) ? data : [];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
      }

      return rows;
    };

    const fetchRangeByMonthChunks = (buildFilter = null) => {
      const chunks = splitDateRangeByMonth(sDate, eDate);
      if (chunks.length <= 1) {
        return runRpcQuery(sDate, eDate, buildFilter);
      }
      return runWithConcurrency(chunks, 4, ([cs, ce]) => runRpcQuery(cs, ce, buildFilter));
    };

    const filterRowsInJs = (rows) => {
      if (!banFilter) return rows;
      const idSet = new Set(studentIds);
      const targetBanNum = Number(banFilter);
      return rows.filter((r) => {
        const sid = String(r.student_id || '').trim();
        if (sid && idSet.has(sid)) return true;
        const rawBan = String(r.ban || '').trim();
        if (rawBan === banFilter || rawBan === `${banFilter}반`) return true;
        const parsedBan = parseInt(rawBan, 10);
        if (!isNaN(parsedBan) && !isNaN(targetBanNum) && parsedBan === targetBanNum) return true;
        const keyParts = String(r.record_key || '').split('_');
        if (keyParts.length >= 3 && idSet.has(keyParts.slice(2).join('_'))) return true;
        return false;
      });
    };

    const dedupeRows = (rows) => {
      const byKey = new Map();
      rows.forEach((r) => {
        if (!r) return;
        const key = r.record_key || `${r.record_date || ''}_${r.period || ''}_${r.student_id || ''}`;
        if (key) byKey.set(key, r);
      });
      return Array.from(byKey.values());
    };

    const extractCandidateIds = (rows, seedIds = [], rowFilter = null) => {
      const idSet = new Set(seedIds);
      rows.forEach((r) => {
        if (!r || (typeof rowFilter === 'function' && !rowFilter(r))) return;
        const sid = String(r.student_id || '').trim();
        if (sid) {
          idSet.add(sid);
          return;
        }
        const keyParts = String(r.record_key || '').split('_');
        if (keyParts.length >= 3) {
          const parsedId = keyParts.slice(2).join('_').trim();
          if (parsedId) idSet.add(parsedId);
        }
      });
      return Array.from(idSet);
    };

    const applyBanOrFilter = banFilter
      ? (query) => {
          const banVariants = [banFilter, `${banFilter}반`];
          const parts = [`ban.in.(${banVariants.map(quoteOrVal).join(',')})`];
          if (studentIds.length > 0) {
            parts.push(`student_id.in.(${studentIds.map(quoteOrVal).join(',')})`);
          }
          return query.or(parts.join(','));
        }
      : null;

    const combineFilters = (extraFilter) => {
      if (!applyBanOrFilter && !extraFilter) return null;
      return (query) => {
        let q = applyBanOrFilter ? applyBanOrFilter(query) : query;
        if (extraFilter) q = extraFilter(q);
        return q;
      };
    };

    const fetchStudentChunks = async (ids) => {
      const ID_CHUNK_SIZE = 40;
      const idChunks = [];
      for (let i = 0; i < ids.length; i += ID_CHUNK_SIZE) {
        idChunks.push(ids.slice(i, i + ID_CHUNK_SIZE));
      }
      return runWithConcurrency(
        idChunks,
        4,
        (chunk) => runRpcQuery(sDate, eDate, (query) => query.in('student_id', chunk))
      );
    };

    const fetchTwoStepCandidates = async (step1Filter, seedIds = [], step1RowKeep = null) => {
      const combinedStep1 = combineFilters(step1Filter);
      const step1Rows = banFilter
        ? await runRpcQuery(sDate, eDate, combinedStep1)
        : await fetchRangeByMonthChunks(combinedStep1);

      const candidateIds = extractCandidateIds(step1Rows, seedIds, step1RowKeep);
      if (candidateIds.length === 0) return [];

      if (candidateIds.length > 120) {
        const allRows = banFilter
          ? await runRpcQuery(sDate, eDate, applyBanOrFilter)
          : await fetchRangeByMonthChunks(null);
        return filterRowsInJs(allRows);
      }

      const studentRows = await fetchStudentChunks(candidateIds);
      return dedupeRows([...step1Rows, ...studentRows]);
    };

    if (!banFilter && statusMode === 'unexcused') {
      try {
        // 1단계: 미인정('미', '미인정', '무단') 출결이 1건이라도 있는 학생 ID만 전체 기간에서 추출
        // 2단계: 같은 날짜 내 다른 사유(병·인·기 등)와 합산 판정하기 위해 해당 학생들의 전체 출결만 조회
        return await fetchTwoStepCandidates(
          (query) => query.or('status.eq.미,status.ilike.*미인정*,status.ilike.*무단*'),
          studentIds
        );
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Unexcused 2-step RPC query failed, falling back to full RPC:', err);
      }
    }

    if (statusMode === 'audit_missing_reason') {
      try {
        // 1단계: 구분은 체크되어 있는데('' / '출석' 아님) 사유가 비어 있는 후보 행만 서버 필터링
        // 2단계: 같은 날짜 다른 교시('조' 등)에 사유가 있는지 확인하기 위해 후보 학생 기록만 재조회
        return await fetchTwoStepCandidates(
          (query) => query
            .or(`reason.is.null,reason.eq.${quoteOrVal('')},reason.eq.${quoteOrVal('-')}`)
            .neq('period', '구분')
            .neq('status', '')
            .neq('status', '출석')
            .neq('status', '미(미입력)')
            .neq('status', '미입력'),
          [],
          (r) => {
            if (String(r.period || '').trim() === '구분') return false;
            const st = String(r.status || '').replace(/\s+/g, '').trim();
            return st !== '미(미입력)' && st !== '미입력' && !/^(창|자|동|봉|진|현)$/.test(st);
          }
        );
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Audit missing-reason 2-step RPC query failed, falling back to full RPC:', err);
      }
    }

    if (statusMode === 'audit_full_day_non_absence') {
      try {
        // 1단계: period='구분' 행 중 지각·조퇴·결과가 포함된 후보 학생 추출
        // 2단계: 해당 학생들의 전체 교시 기록을 조회해 전교시 결시 여부 판별
        return await fetchTwoStepCandidates(
          (query) => query
            .eq('period', '구분')
            .or('status.ilike.*지각*,status.ilike.*조퇴*,status.ilike.*결과*'),
          [],
          (r) => {
            const st = String(r.status || '').replace(/\s+/g, '').trim();
            return /(지각|조퇴|결과)/.test(st) && !st.includes('결석');
          }
        );
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Audit full-day non-absence 2-step RPC query failed, falling back to full RPC:', err);
      }
    }

    if (statusMode === 'audit_withdrawn_after') {
      if (studentIds.length === 0) return [];
      try {
        return await fetchStudentChunks(studentIds);
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Audit withdrawn-after RPC query failed, falling back to full RPC:', err);
      }
    }

    if (!banFilter && statusMode === 'experience') {
      try {
        const expFilter = (query) => query.or(
          'status.ilike.*체험*,status.eq.체,period.eq.사유,' +
          'reason.ilike.*체험*,reason.ilike.*교외*,reason.ilike.*가족*,reason.ilike.*탐방*,' +
          'reason.ilike.*견학*,reason.ilike.*투어*,reason.ilike.*답사*,reason.ilike.*여행*,' +
          'reason.ilike.*현장학습*,reason.ilike.*친척방문*,reason.ilike.*고향방문*'
        );
        const step1Rows = await fetchRangeByMonthChunks(expFilter);
        // '인(생리)' 등으로 체크되고 사유('조' 등)만 체험학습인 학생이 있으면 해당 학생의 전체 교시만 추가 조회
        const reasonCandidateIds = extractCandidateIds(step1Rows, [], (r) => {
          const st = String(r.status || '').replace(/\s+/g, '').trim();
          return !st.includes('체험') && st !== '체';
        });
        if (reasonCandidateIds.length === 0) return step1Rows;
        if (reasonCandidateIds.length > 120) {
          return await fetchRangeByMonthChunks(null);
        }
        const extraRows = await fetchStudentChunks(reasonCandidateIds);
        return dedupeRows([...step1Rows, ...extraRows]);
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Experience filtered RPC query failed, falling back to full RPC:', err);
      }
    }

    const singleStatusFilterMap = {
      audit_pending_missing: (query) => query.or('status.ilike.*미입력*'),
      audit_approved_review: (query) => query.or('status.ilike.*인(*,status.ilike.*체험*,status.ilike.*공결*,status.eq.체,status.eq.인')
    };

    const targetStatusFilter = banFilter && statusMode === 'experience'
      ? null
      : (singleStatusFilterMap[statusMode] || null);
    const serverFilter = combineFilters(targetStatusFilter);

    if (serverFilter) {
      try {
        return banFilter
          ? await runRpcQuery(sDate, eDate, serverFilter)
          : await fetchRangeByMonthChunks(serverFilter);
      } catch (err) {
        if (isAuthError(err)) throw err;
        console.warn('Filtered RPC query failed, falling back to full RPC + JS filter:', err);
      }
    }

    const allRows = await fetchRangeByMonthChunks(null);
    return filterRowsInJs(allRows);
  },

  /**
   * Fetch rollbook attendance records for an academic year (March ~ Feb) from Supabase RPC with pagination
   */
  async fetchAttendanceRecordsByYear(academicYear = 2026) {
    const y = Number(academicYear) || 2026;
    const isLeap = ((y + 1) % 4 === 0 && ((y + 1) % 100 !== 0 || (y + 1) % 400 === 0));
    return this.fetchAttendanceRecordsByRange(`${y}-03-01`, `${y + 1}-02-${isLeap ? '29' : '28'}`);
  },

  async _fetchNumberConfig(configKey, localKey, defaultValue) {
    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('config')
          .select('value')
          .eq('key', configKey)
          .maybeSingle();
        if (!error && data && data.value !== undefined && data.value !== null) {
          const n = Number(data.value);
          if (!isNaN(n) && n > 0) {
            localStorage.setItem(localKey, String(n));
            return n;
          }
        }
      }
    } catch (e) {
      console.warn(`Failed to fetch ${configKey} from config:`, e);
    }
    const cached = Number(localStorage.getItem(localKey));
    return (!isNaN(cached) && cached > 0) ? cached : defaultValue;
  },

  /**
   * Fetch annual field-trip (교외체험학습) allowed limit days from Supabase config (default 20)
   */
  fetchExperienceLimitDays() {
    return this._fetchNumberConfig('rollbook_experience_limit_days', 'pcm_rollbook_experience_limit_days', 20);
  },

  /**
   * Fetch annual academic days (학사일정 수업일수) from Supabase config (default 190)
   */
  fetchAcademicDays() {
    return this._fetchNumberConfig('rollbook_academic_days', 'pcm_rollbook_academic_days', 190);
  },

  /**
   * 결석계 본문의 학업성적관리규정 조항 (예: '24조 및 25조'). 비어 있으면 조항 없이 '학업성적관리규정'만 씀
   */
  async fetchAbsenceRuleArticles() {
    const localKey = 'pcm_rollbook_absence_rule_articles';
    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('config')
          .select('value')
          .eq('key', 'rollbook_absence_rule_articles')
          .maybeSingle();
        if (!error) {
          const v = String(data?.value ?? '').trim();
          localStorage.setItem(localKey, v);
          return v;
        }
      }
    } catch (e) {
      console.warn('Failed to fetch rollbook_absence_rule_articles from config:', e);
    }
    return localStorage.getItem(localKey) || '';
  },

  /**
   * 학교 설정(profiles role='teacher' 및 config 'rollbook_homeroom_teachers')에서 담임교사 성함 맵 조회
   */
  async fetchHomeroomTeachers() {
    const teacherMap = {};
    const isPlaceholder = (name) => {
      const s = String(name || '').trim();
      return !s || s === '담임교사' || s === '관리자' || s === '미배정' || /^\d+학년\s*\d+반\s*담임$/.test(s);
    };

    try {
      if (supabase) {
        const [{ data: cfgData }, { data: profData }] = await Promise.all([
          supabase.from('config').select('value').eq('key', 'rollbook_homeroom_teachers').maybeSingle(),
          supabase.from('profiles').select('grade, class_no, name').eq('role', 'teacher')
        ]);

        if (cfgData && cfgData.value) {
          try {
            const parsed = JSON.parse(cfgData.value);
            if (parsed && typeof parsed === 'object') {
              Object.entries(parsed).forEach(([k, v]) => {
                if (!isPlaceholder(v)) teacherMap[k] = String(v).trim();
              });
            }
          } catch {}
        }

        if (Array.isArray(profData) && profData.length > 0) {
          await Promise.all(profData.map(async (t) => {
            const g = Number(t?.grade);
            const b = Number(t?.class_no);
            if (!g || !b) return;
            try {
              const dec = t.name === '관리자' ? '관리자' : await decryptText(t.name);
              if (!isPlaceholder(dec)) {
                teacherMap[`${g}-${b}`] = String(dec).trim();
              }
            } catch {}
          }));
        }
      }
    } catch (e) {
      console.warn('Failed to fetch homeroom teachers:', e);
    }

    if (Object.keys(teacherMap).length > 0) {
      try {
        localStorage.setItem('pcm_rollbook_homeroom_teachers', JSON.stringify(teacherMap));
      } catch {}
      return teacherMap;
    }

    try {
      const cached = JSON.parse(localStorage.getItem('pcm_rollbook_homeroom_teachers') || 'null');
      if (cached && typeof cached === 'object') return cached;
    } catch {}
    return {};
  },

  _getSheetCacheKey() {
    return 'rollbook_data_cache_v2'; // 명단·시간표·특기사항·학사일정 (Supabase)
  },

  _readSheetCache() {
    try {
      const raw = localStorage.getItem(this._getSheetCacheKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.attendanceCsv && parsed.holidaysCsv !== undefined) {
        return parsed;
      }
    } catch (e) {}
    return null;
  },

  _writeSheetCache(attendanceCsv, holidaysCsv, schoolYear = null) {
    try {
      localStorage.setItem(this._getSheetCacheKey(), JSON.stringify({
        attendanceCsv,
        holidaysCsv,
        schoolYear,
        savedAt: Date.now()
      }));
    } catch (e) {}
  },

  /**
   * 학사일정(행사및휴일): Supabase school_events 를 예전 시트와 같은 모양의 CSV 로.
   * 구글 시트 '행사및휴일' 탭은 더 이상 읽지 않음. 비어 있으면 휴일·행사 없이 (머리 줄만)
   */
  async fetchSchoolEventsCsv() {
    try {
      return schoolEventsToCsv(await fetchSchoolEventRows());
    } catch (e) {
      throw new Error(`학사일정(school_events)을 읽지 못했습니다: ${e?.message || e}`);
    }
  },

  /**
   * 명단·개인별 시간표·개인별 출결특기사항: Supabase 에서 예전 '출결사항' 탭과 같은 모양의 CSV 로.
   * 구글 시트 '출결사항' 탭은 더 이상 읽지 않음 (시간표가 없으면 재학생 명단 + 특기사항만)
   */
  async fetchRosterCsv(schoolYear) {
    return await fetchRollbookAttendanceCsv(getRollbookSecretToken() || null, schoolYear);
  },

  async fetchFreshSheetsAndUpdateCache(schoolYear) {
    const [attData, holData] = await Promise.all([
      this.fetchRosterCsv(schoolYear),
      this.fetchSchoolEventsCsv()
    ]);
    this._writeSheetCache(attData, holData, schoolYear);
    return { attendanceCsv: attData, holidaysCsv: holData };
  },

  /**
   * 명단·시간표·특기사항·학사일정 (Supabase, 브라우저 캐시 후 백그라운드 갱신) + 출결기록 (Supabase, 기간 한정)
   */
  async loadAllData(options = {}) {
    const opts = (typeof options === 'object' && options !== null) ? options : { academicYear: options };
    const forceRefresh = !!opts.forceRefresh;
    let attendanceCsv = '';
    let holidaysCsv = '';
    let attendanceRecords = [];
    let experienceLimitDays = 20;
    let academicDays = 190;
    let homeroomTeachers = {};
    let fromSheetCache = false;
    let isLive = false;

    const targetYear = Number(opts.academicYear) || (() => {
      const now = new Date();
      return (now.getMonth() + 1) >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    })();
    const startDate = opts.startDate || `${targetYear}-03-01`;
    const endDate = opts.endDate || `${targetYear + 1}-02-28`;

    // 학년도가 다른 캐시(또는 예전 시트에서 읽은 캐시)는 쓰지 않음
    const rawCache = !forceRefresh ? this._readSheetCache() : null;
    const cachedSheets = rawCache && Number(rawCache.schoolYear) === targetYear ? rawCache : null;

    try {
      if (cachedSheets) {
        const [supaRecords, expLimit, acadDays, hrTeachers] = await Promise.all([
          this.fetchAttendanceRecordsByRange(startDate, endDate),
          this.fetchExperienceLimitDays(),
          this.fetchAcademicDays(),
          this.fetchHomeroomTeachers()
        ]);
        attendanceCsv = cachedSheets.attendanceCsv;
        holidaysCsv = cachedSheets.holidaysCsv;
        attendanceRecords = supaRecords;
        experienceLimitDays = expLimit;
        academicDays = acadDays;
        homeroomTeachers = hrTeachers || {};
        fromSheetCache = true;
        isLive = true;
      } else {
        const [sheetRes, supaRecords, expLimit, acadDays, hrTeachers] = await Promise.all([
          this.fetchFreshSheetsAndUpdateCache(targetYear),
          this.fetchAttendanceRecordsByRange(startDate, endDate),
          this.fetchExperienceLimitDays(),
          this.fetchAcademicDays(),
          this.fetchHomeroomTeachers()
        ]);
        attendanceCsv = sheetRes.attendanceCsv;
        holidaysCsv = sheetRes.holidaysCsv;
        attendanceRecords = supaRecords;
        experienceLimitDays = expLimit;
        academicDays = acadDays;
        homeroomTeachers = hrTeachers || {};
        isLive = true;
      }
    } catch (err) {
      console.error('Data load failed:', err);
      throw err;
    }

    return {
      attendanceCsv,
      holidaysCsv,
      attendanceRecords,
      experienceLimitDays,
      academicDays,
      homeroomTeachers,
      fromSheetCache,
      isLive,
      timestamp: new Date()
    };
  },

  /**
   * Save attendance override records to Supabase via secure RPC (deduplicated, chunked & auto-retried)
   * @param {Array|Object} records [{ key, date, period, studentId, ban, num, name, room, status, reason, docSubmitted, action }]
   * @param {Object} [options] { maxRetries=2, retryDelayMs=600, onRetry }
   */
  async saveAttendanceRecords(records, options = {}) {
    if (!supabase) {
      throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
    }
    const rawList = Array.isArray(records) ? records : [records];
    if (rawList.length === 0) return { status: 'success', upserted: 0, deleted: 0 };

    const dedupMap = new Map();
    rawList.forEach(rec => {
      if (!rec) return;
      const key = String(rec.key || `${rec.date}_${rec.period}_${rec.studentId}`).trim();
      if (!key) return;
      dedupMap.set(key, { ...rec, key });
    });
    const list = Array.from(dedupMap.values());
    if (list.length === 0) return { status: 'success', upserted: 0, deleted: 0 };

    const secretToken = getRollbookSecretToken() || null;
    const CHUNK_SIZE = 200;
    const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries) : 2;
    const retryDelayMs = Number.isFinite(options.retryDelayMs) ? Math.max(0, options.retryDelayMs) : 600;
    const onRetry = typeof options.onRetry === 'function' ? options.onRetry : null;
    const totalChunks = Math.ceil(list.length / CHUNK_SIZE);

    const saveChunkWithRetry = async (chunk, chunkIndex) => {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        let caughtErr = null;
        let rpcResult = null;
        try {
          rpcResult = await supabase.rpc('save_rollbook_records', {
            p_records: chunk,
            p_secret_token: secretToken
          });
          if (rpcResult && rpcResult.error) {
            caughtErr = rpcResult.error;
          }
        } catch (err) {
          caughtErr = err;
        }

        if (!caughtErr) {
          return rpcResult?.data || null;
        }

        const rawMsg = String(caughtErr.message || caughtErr || '').trim();
        const isAuthError = caughtErr.code === '42501' || rawMsg.includes('rollbook_unauthorized');
        const finalError = new Error(`출결기록 저장 실패: ${rawMsg || '권한 또는 네트워크 오류'}`);
        finalError.code = caughtErr.code;

        if (isAuthError || attempt >= maxRetries) {
          throw finalError;
        }

        const retryAttempt = attempt + 1;
        console.warn(`saveAttendanceRecords chunk ${chunkIndex + 1}/${totalChunks} failed (retrying ${retryAttempt}/${maxRetries}):`, rawMsg);
        if (onRetry) {
          onRetry({ retryAttempt, maxRetries, chunkIndex, totalChunks, error: finalError });
        }
        if (retryDelayMs > 0) {
          await new Promise(resolve => setTimeout(resolve, retryDelayMs * retryAttempt));
        }
      }
      return null;
    };

    let totalUpserted = 0;
    let totalDeleted = 0;

    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const chunkIndex = Math.floor(i / CHUNK_SIZE);
      const data = await saveChunkWithRetry(chunk, chunkIndex);
      if (data && typeof data === 'object') {
        totalUpserted += Number(data.upserted || 0);
        totalDeleted += Number(data.deleted || 0);
      }
    }

    return { status: 'success', upserted: totalUpserted, deleted: totalDeleted };
  },

  /**
   * Standard robust CSV parser handling quoted values with commas
   */
  parseCsv(text) {
    const lines = [];
    let row = [''];
    let inQuotes = false;
    let i = 0;

    while (i < text.length) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          row[row.length - 1] += '"';
          i += 2;
          continue;
        }
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        row.push('');
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') i++;
        lines.push(row);
        row = [''];
      } else {
        row[row.length - 1] += char;
      }
      i++;
    }

    if (row.length > 1 || row[0] !== '') {
      lines.push(row);
    }

    return lines;
  }
};
