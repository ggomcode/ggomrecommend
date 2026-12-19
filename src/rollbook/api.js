import { supabase } from '../utils/supabaseClient.js';
import { decryptText } from '../utils/cryptoUtils.js';
import { fetchSchoolEventRows, schoolEventsToCsv } from '../api/scheduleApi.js';
import { fetchRollbookAttendanceCsv } from '../api/rollbookRosterApi.js';

function getRollbookSecretToken() {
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
 * ─────────────────────────────────────────────────────────────────────────────
 * [통합 환경 설정] 선택교과 출석관리 및 결석계 관리 시스템
 * 구글 스크립트 속성에 일일이 들어갈 필요 없이, 모든 시트 ID, GID, GAS 웹앱 URL,
 * 드라이브 폴더 ID를 이 파일 상단에서 모두 일괄 관리합니다.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * 학교별(ggom/pogok) 값은 코드에 두지 않고 각 학교 Supabase 의 config 테이블에서 읽습니다.
 *  - google_sheet_rollbook_id            : 출석부 구글 스프레드시트 ID
 *  - google_sheet_rollbook_gas_url       : 출석부 시트에 바인딩된 GAS 웹앱 URL
 *  - rollbook_drive_folder_id            : 결석계 PDF 저장 폴더
 *  - rollbook_drive_parent_folder_id     : 학부모 서명 이미지 폴더
 *  - rollbook_drive_student_folder_id    : 학생 서명 이미지 폴더
 * 시트를 '사본 만들기'로 복제하면 탭 GID 가 그대로 유지되므로 GIDS 는 공통으로 둡니다.
 */
export const ROLLBOOK_CONFIG_KEYS = {
  SHEET_ID: 'google_sheet_rollbook_id',
  GAS_URL: 'google_sheet_rollbook_gas_url',
  FOLDER_ID: 'rollbook_drive_folder_id',
  PARENT_FOLDER_ID: 'rollbook_drive_parent_folder_id',
  STUDENT_FOLDER_ID: 'rollbook_drive_student_folder_id'
};

export const ROLLBOOK_CONFIG = {
  // 1. 구글 스프레드시트 ID — loadSchoolConfig() 가 config 에서 채움
  SHEET_ID: '',

  // 2. 스프레드시트 각 탭 GID 및 시트명 (gviz로 0초 만에 실시간 조회)
  GIDS: {
    ATTENDANCE: '923106420',   // 출결사항 (학생·시간표)
    HOLIDAYS: '969683114',     // 행사및휴일
    REGISTRY: '334191447',     // 결석계 접수 대장
    PRINT: '256444665',        // 공식 결석계 인쇄 양식
    RECORDS_NAME: '출결기록'   // 실시간 출결 오버라이드 기록 시트명
  },

  // 3. 구글 드라이브 폴더 ID — loadSchoolConfig() 가 config 에서 채움
  DRIVE_FOLDERS: {
    FOLDER_ID: '',          // 결석계 PDF 저장 폴더
    PARENT_FOLDER_ID: '',   // 학부모 서명 이미지 저장 폴더
    STUDENT_FOLDER_ID: '',  // 학생 서명 이미지 저장 폴더
    TARGET_ROW: ''
  },

  // 4. 시스템 기본값 (학년, 반 구성)
  SYSTEM_DEFAULTS: {
    TARGET_GRADE: 3,  // 기본 대상 학년
    MAX_GRADE: 3,     // 최대 학년
    MAX_CLASS: 11,    // 최대 반 수 (1~11반)
    MAX_NUMBER: 35    // 최대 학생 번호
  },

  // 5. GAS 웹앱 연동 URL (미사용 시 빈 문자열로 유지)
  GAS_WEBAPP_URL: ''
};

const SHEET_ID = ROLLBOOK_CONFIG.SHEET_ID;
const GID_ATTENDANCE = ROLLBOOK_CONFIG.GIDS.ATTENDANCE;
const GID_HOLIDAYS = ROLLBOOK_CONFIG.GIDS.HOLIDAYS;
const SHEET_NAME_RECORDS = ROLLBOOK_CONFIG.GIDS.RECORDS_NAME;
const GID_PRINT = ROLLBOOK_CONFIG.GIDS.PRINT;
const GID_REGISTRY = ROLLBOOK_CONFIG.GIDS.REGISTRY;
const DEFAULT_GAS_URL = ROLLBOOK_CONFIG.GAS_WEBAPP_URL;

let _configuredGasUrl = localStorage.getItem('ggom_gas_webapp_url') || DEFAULT_GAS_URL;

export const SheetAPI = {
  config: ROLLBOOK_CONFIG,
  sheetId: SHEET_ID,

  gidAttendance: GID_ATTENDANCE,
  gidHolidays: GID_HOLIDAYS,
  sheetNameRecords: SHEET_NAME_RECORDS,
  gidPrint: GID_PRINT,
  gidRegistry: GID_REGISTRY,
  driveFolders: ROLLBOOK_CONFIG.DRIVE_FOLDERS,
  systemDefaults: ROLLBOOK_CONFIG.SYSTEM_DEFAULTS,
  defaultGasUrl: DEFAULT_GAS_URL,

  // 시트 바로가기 URL 생성 헬퍼
  getRegistrySheetUrl() {
    return `https://docs.google.com/spreadsheets/d/${this.sheetId}/edit?gid=${this.gidRegistry}#gid=${this.gidRegistry}`;
  },
  getPrintSheetUrl() {
    return `https://docs.google.com/spreadsheets/d/${this.sheetId}/edit?gid=${this.gidPrint}#gid=${this.gidPrint}`;
  },
  getHolidaysSheetUrl() {
    return `https://docs.google.com/spreadsheets/d/${this.sheetId}/edit?gid=${this.gidHolidays}#gid=${this.gidHolidays}`;
  },

  /**
   * 이 학교 Supabase config 에서 시트 ID·GAS URL·드라이브 폴더를 읽어 적용.
   * 출석부 앱 init() 전에 한 번 호출합니다. 반환: 시트 ID 설정 여부
   */
  async loadSchoolConfig() {
    if (!supabase) return !!this.sheetId;
    const K = ROLLBOOK_CONFIG_KEYS;
    try {
      const { data, error } = await supabase
        .from('config')
        .select('key, value')
        .in('key', Object.values(K));
      if (error) throw error;
      const map = {};
      (data || []).forEach(r => { map[r.key] = String(r.value || '').trim(); });

      const rawId = map[K.SHEET_ID] || '';
      const idMatch = rawId.match(/\/d\/([a-zA-Z0-9-_]+)/);
      const sheetId = idMatch ? idMatch[1] : rawId;
      ROLLBOOK_CONFIG.SHEET_ID = sheetId;
      this.sheetId = sheetId;

      ROLLBOOK_CONFIG.DRIVE_FOLDERS.FOLDER_ID = map[K.FOLDER_ID] || '';
      ROLLBOOK_CONFIG.DRIVE_FOLDERS.PARENT_FOLDER_ID = map[K.PARENT_FOLDER_ID] || '';
      ROLLBOOK_CONFIG.DRIVE_FOLDERS.STUDENT_FOLDER_ID = map[K.STUDENT_FOLDER_ID] || '';

      // DB 값을 우선 (다른 학교·이전 설정이 브라우저에 남아 있어도 덮어씀)
      if (map[K.GAS_URL]) {
        this.setGasUrl(map[K.GAS_URL]);
      }
    } catch (e) {
      console.warn('출석부 학교 설정(config) 조회 실패:', e);
    }
    if (!this.sheetId) {
      console.warn('출석부 구글 시트 ID가 설정되지 않았습니다. 관리자 설정 > 5) 학년 출석관리 시트 ID를 등록하세요.');
    }
    return !!this.sheetId;
  },

  getGasUrl() {
    return _configuredGasUrl || localStorage.getItem('ggom_gas_webapp_url') || DEFAULT_GAS_URL;
  },

  setGasUrl(url) {
    _configuredGasUrl = (url || '').trim() || DEFAULT_GAS_URL;
    if (_configuredGasUrl && _configuredGasUrl !== DEFAULT_GAS_URL) {
      localStorage.setItem('ggom_gas_webapp_url', _configuredGasUrl);
    } else {
      localStorage.removeItem('ggom_gas_webapp_url');
    }
  },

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
   * 학급 현황 설정(profiles role='teacher' 및 config 'rollbook_homeroom_teachers')에서 담임교사 성함 맵 조회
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
    return `rollbook_sheet_cache_${this.sheetId}`;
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

  _writeSheetCache(attendanceCsv, holidaysCsv) {
    try {
      localStorage.setItem(this._getSheetCacheKey(), JSON.stringify({
        attendanceCsv,
        holidaysCsv,
        savedAt: Date.now()
      }));
    } catch (e) {}
  },

  /**
   * 학사일정(행사및휴일): Supabase school_events 를 예전 시트와 같은 모양의 CSV 로.
   * 표가 없거나(설치 전) 비어 있으면 null → 예전 '행사및휴일' 시트 탭을 읽음
   */
  async fetchSchoolEventsCsv() {
    try {
      const rows = await fetchSchoolEventRows();
      return rows.length > 0 ? schoolEventsToCsv(rows) : null;
    } catch (e) {
      console.warn('학사일정(school_events) 조회 실패 → 시트 사용:', e);
      return null;
    }
  },

  /**
   * 명단·개인별 시간표·개인별 출결특기사항: Supabase 에서 예전 '출결사항' 탭과 같은 모양의 CSV 로.
   * 시간표를 아직 안 올렸거나 조회 실패면 null → 예전 '출결사항' 시트 탭을 읽음
   */
  async fetchRosterCsv() {
    try {
      return await fetchRollbookAttendanceCsv(getRollbookSecretToken() || null);
    } catch (e) {
      console.warn('명단·시간표(rollbook_timetables) 조회 실패 → 시트 사용:', e);
      return null;
    }
  },

  async fetchFreshSheetsAndUpdateCache() {
    const [attData, holData] = await Promise.all([
      this.fetchRosterCsv().then(csv => csv ?? this.fetchSheetCsv(this.gidAttendance)),
      this.fetchSchoolEventsCsv().then(csv => csv ?? this.fetchSheetCsv(this.gidHolidays))
    ]);
    this._writeSheetCache(attData, holData);
    return { attendanceCsv: attData, holidaysCsv: holData };
  },

  /**
   * Fetch sheet data (출결사항, 행사및휴일) from Google Sheets (with SWR cache) + 출결기록 from Supabase (range-limited)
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

    const cachedSheets = !forceRefresh ? this._readSheetCache() : null;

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
          this.fetchFreshSheetsAndUpdateCache(),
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
   * Fetch CSV from Google Sheets with JSONP fallback
   */
  async fetchSheetCsv(gid) {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${this.sheetId}/export?format=csv&gid=${gid}`;
    try {
      const response = await fetch(csvUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (fetchErr) {
      // Try gviz JSONP approach if direct fetch is blocked by CORS
      return await this.fetchViaGvizJsonp(gid);
    }
  },

  /**
   * Fetch sheet by tab name (e.g. '출결기록')
   */
  async fetchSheetByName(sheetName) {
    const encName = encodeURIComponent(sheetName);
    const csvUrl = `https://docs.google.com/spreadsheets/d/${this.sheetId}/gviz/tq?tqx=out:csv&sheet=${encName}`;
    try {
      const response = await fetch(csvUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (err) {
      return await this.fetchViaGvizJsonpByName(sheetName);
    }
  },

  fetchViaGvizJsonpByName(sheetName) {
    return new Promise((resolve, reject) => {
      const callbackName = `gvizNameCallback_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const script = document.createElement('script');
      const encName = encodeURIComponent(sheetName);
      script.src = `https://docs.google.com/spreadsheets/d/${this.sheetId}/gviz/tq?tqx=responseHandler:${callbackName}&sheet=${encName}`;

      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout fetching sheet ${sheetName}`));
      }, 10000);

      const cleanup = () => {
        clearTimeout(timeout);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      window[callbackName] = (json) => {
        cleanup();
        try {
          const csv = this.convertGvizJsonToCsv(json);
          resolve(csv);
        } catch (e) {
          reject(e);
        }
      };

      script.onerror = () => {
        cleanup();
        reject(new Error(`Script error loading sheet ${sheetName}`));
      };

      document.head.appendChild(script);
    });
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
   * Fetch submitted absence reports from GAS Web App
   */
  async fetchSubmittedReports() {
    const gasUrl = this.getGasUrl();
    if (!gasUrl) return [];
    const teacherKey = localStorage.getItem('teacher_auth_key') || 'teacher2026';
    const sep = gasUrl.includes('?') ? '&' : '?';
    const url = `${gasUrl}${sep}action=get_submitted_reports&key=${encodeURIComponent(teacherKey)}`;

    try {
      const response = await fetch(url);
      if (!response.ok) return [];
      const json = await response.json();
      if (json && json.status === 'success' && Array.isArray(json.reports)) {
        return json.reports;
      }
      return [];
    } catch (e) {
      console.warn('Failed to fetch submitted reports from GAS:', e);
      return [];
    }
  },

  /**
   * Fetch sheet data using Google Visualization API (JSONP callback)
   */
  /**
   * Common helper to POST JSON payload to GAS Web App
   */
  async postToGas(payload) {
    const url = this.getGasUrl();
    if (!url) {
      console.warn('Google Apps Script Web App URL이 설정되지 않았습니다.');
      return { status: 'no_gas_url', message: 'GAS URL 미설정' };
    }

    // api.js 상단 설정값 자동 주입
    const enrichedPayload = {
      folderConfig: {
        folderId: ROLLBOOK_CONFIG.DRIVE_FOLDERS.FOLDER_ID,
        parentFolderId: ROLLBOOK_CONFIG.DRIVE_FOLDERS.PARENT_FOLDER_ID,
        studentFolderId: ROLLBOOK_CONFIG.DRIVE_FOLDERS.STUDENT_FOLDER_ID,
        targetRow: ROLLBOOK_CONFIG.DRIVE_FOLDERS.TARGET_ROW
      },
      systemConfig: ROLLBOOK_CONFIG.SYSTEM_DEFAULTS,
      ...payload
    };

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(enrichedPayload)
      });

      if (!response.ok) {
        throw new Error(`GAS POST failed with HTTP ${response.status}`);
      }

      try {
        return await response.json();
      } catch (e) {
        return { status: 'success', raw: true };
      }
    } catch (err) {
      console.error('GAS 요청 실패:', err);
      throw err;
    }
  },

  /**
   * Submit absence report to GAS (Maps to '인쇄' sheet, creates PDF, saves to '대장')
   */
  async submitAbsenceReport(reportData) {
    return await this.postToGas({
      action: 'submitReport',
      data: reportData
    });
  },

  /**
   * Map to '인쇄' sheet and generate PDF without adding a new row to '대장'
   */
  async printReportOnly(reportData) {
    return await this.postToGas({
      action: 'printReport',
      data: reportData
    });
  },

  /**
   * Recreate PDF for a specific row in '대장' sheet
   */
  async recreateAbsencePdf(rowNo) {
    return await this.postToGas({
      action: 'recreatePdf',
      rowNo
    });
  },

  /**
   * Generate merged single PDF for multiple selected rows
   */
  async generateMergedAbsencePdf(rowNos) {
    return await this.postToGas({
      action: 'generateMergedPdf',
      rowNos
    });
  },

  fetchViaGvizJsonp(gid) {
    return new Promise((resolve, reject) => {
      const callbackName = `gvizCallback_${gid}_${Date.now()}`;
      const script = document.createElement('script');
      script.src = `https://docs.google.com/spreadsheets/d/${this.sheetId}/gviz/tq?tqx=responseHandler:${callbackName}&gid=${gid}`;

      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout fetching GID ${gid} via JSONP`));
      }, 10000);

      const cleanup = () => {
        clearTimeout(timeout);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      window[callbackName] = (json) => {
        cleanup();
        try {
          const csv = this.convertGvizJsonToCsv(json);
          resolve(csv);
        } catch (e) {
          reject(e);
        }
      };

      script.onerror = () => {
        cleanup();
        reject(new Error(`Script load error for GID ${gid}`));
      };

      document.head.appendChild(script);
    });
  },

  /**
   * Convert gviz JSON table format to CSV string
   */
  convertGvizJsonToCsv(json) {
    if (!json || !json.table || !json.table.rows) return '';
    const lines = [];

    // Include header row from cols if present
    if (json.table.cols && json.table.cols.some(c => c && c.label)) {
      const headerLine = json.table.cols.map(c => {
        let val = c ? (c.label || '') : '';
        if (val.includes(',') || val.includes('"') || val.includes('\n')) {
          val = '"' + val.replace(/"/g, '""') + '"';
        }
        return val;
      }).join(',');
      lines.push(headerLine);
    }

    const rows = json.table.rows;
    rows.forEach(r => {
      const cells = r.c || [];
      const line = cells.map(cell => {
        if (!cell || cell.v === null || cell.v === undefined) return '';
        let val = String(cell.v);
        if (val.includes(',') || val.includes('"') || val.includes('\n')) {
          val = '"' + val.replace(/"/g, '""') + '"';
        }
        return val;
      }).join(',');
      lines.push(line);
    });

    return lines.join('\n');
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
