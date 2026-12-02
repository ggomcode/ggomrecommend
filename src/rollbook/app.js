/**
 * Main Application Controller for ggomrollbook
 */

import { SheetAPI } from './api.js';
import { RollbookModel, AcademicConfig, escapeHtml } from './models.js';
import { fetchAdmissionCalendarData } from '../services/admissionCalendarService.js';
import defaultCalendarData from '../data/admissionCalendarDefault.json';
import { MovingRollbookView } from './views/movingRollbook.js';
import { HomeroomRollbookView } from './views/homeroomRollbook.js';
import { LunchCalendarView } from './views/lunchCalendar.js';
import { StudentFinderView } from './views/studentFinder.js';
import { TodayDashboardView } from './views/todayDashboard.js';
import { AbsenceRegistryView } from './views/absenceRegistry.js';
import { AttendanceStatsView } from './views/attendanceStats.js';

class App {
  constructor() {
    const autoMonth = RollbookModel.getCurrentLunchMonth();
    const detectedYear = RollbookModel.getAcademicYearForDate();
    const autoAcademicYear = [2026, 2027, 2028].includes(detectedYear) ? detectedYear : 2026;
    let initialCalendarEvents = Array.isArray(defaultCalendarData?.academicEvents) ? defaultCalendarData.academicEvents : [];
    try {
      const cachedCal = JSON.parse(localStorage.getItem('pcm_admission_calendar_cache_v10') || 'null');
      if (cachedCal && Array.isArray(cachedCal.academicEvents) && cachedCal.academicEvents.length > 0) {
        initialCalendarEvents = cachedCal.academicEvents;
      }
    } catch {}
    const initialWeeks = RollbookModel.getAcademicWeeksForYear(autoAcademicYear, null, initialCalendarEvents);
    const todayWeekObj = initialWeeks.find(w => w.isCurrent) || initialWeeks[0];

    this.autoAcademicYear = autoAcademicYear;
    this.autoSemester = todayWeekObj ? todayWeekObj.semester : '1';
    this.autoWeekId = todayWeekObj ? todayWeekObj.weekId : '';
    this.autoWeek = todayWeekObj ? todayWeekObj.weekNum : RollbookModel.getCurrentWeekNum();
    this.todayInfo = RollbookModel.getTodayInfo(null, null, initialCalendarEvents);

    this.loadedAcademicYears = new Set();
    this.loadedDateRanges = [];
    this._loadedBanQueries = new Set();
    this._queriedStatsKeys = new Set();
    this.state = {
      view: 'homeroom', // 'moving' | 'homeroom' | 'lunch' | 'finder' | 'today' | 'absence'
      absenceFilters: { grade: '3', ban: '', num: '', name: '', month: '', printStatus: 'all' },
      absenceRegistryRecords: [],
      registryMap: new Map(),
      allStudents: [],
      homeroomTeachers: {},
      holidaysMap: {
        fullDayEvents: {},
        schoolEvents: {},
        nonSchoolHolidays: {},
        fullDayClassRules: {},
        lunchOverrides: {},
        periodOverrides: {},
        hasExplicitHolidayCol: false
      },
      calendarEvents: initialCalendarEvents,
      selectedAcademicYear: autoAcademicYear,
      selectedSemester: this.autoSemester,
      selectedWeekId: this.autoWeekId,
      weeks: initialWeeks,
      currentWeekNum: this.autoWeek,
      selectedDayIdx: 'all', // 'all' or 0 (월), 1 (화), 2 (수), 3 (목), 4 (금)
      selectedRooms: [...AcademicConfig.allRooms],
      selectedBans: [...AcademicConfig.allBans],
      selectedLunchYear: autoMonth.year,
      selectedLunchMonth: autoMonth.month,
      showSpecialStudents: false, // 디폴트: 특수학생 표시하지 않음
      experienceLimitDays: 20,
      academicDays: 190,
      statsSubTab: 'experience',
      statsAcademicYear: autoAcademicYear,
      statsGrade: 'all',
      statsBan: 'all',
      statsStartDate: `${autoAcademicYear}-03-01`,
      statsEndDate: `${autoAcademicYear + 1}-02-28`,
      statsStatusFilter: 'all',
      unexcusedStatusFilter: 'all',
      auditMonth: 'all',
      auditTarget: 'missing_reason',
      auditErrorTypeFilter: 'all',
      statsIncludeWithdrawn: false,
      expandedStatsStudentIds: new Set(),
      expandedUnexcusedStudentIds: new Set(),
      attendanceOverrides: new Map(), // key -> override record
      finderQuery: '',
      isLive: false,
      lastUpdated: null
    };

    this.allRooms = AcademicConfig.allRooms;
    this.allBans = AcademicConfig.allBans;

    // Undo stack for attendance edits
    this.undoStack = [];
    this.activeContextMenuCell = null;
    this._saveQueue = [];
    this._saveTimer = null;
    this._cachedViewBeforePrint = null;

    // AbortController for dynamic event listeners (prevents memory leak)
    this._dynamicAbort = null;
    // Global listeners that only need to be attached once
    this._globalAbort = new AbortController();
  }

  async init() {
    this.state.weeks = RollbookModel.getAcademicWeeksForYear(this.state.selectedAcademicYear);
    this.updateStatusIndicator();
    this.restoreHashState();
    this.updatePrintOrientation();
    this.setupEventListeners();
    await this.loadData();
    this.renderControls();
    this.renderContent();
  }

  async loadData(forceRefresh = false) {
    this.showLoading(true);
    try {
      const targetYear = this.state.selectedAcademicYear;
      const weekObj = this.state.weeks.find(w => w.weekId === this.state.selectedWeekId)
        || this.state.weeks.find(w => w.weekId === this.autoWeekId)
        || this.state.weeks[0];

      let initStart = weekObj && weekObj.days && weekObj.days[0] ? weekObj.days[0].dateStr : this.todayInfo.dateStr;
      let initEnd = weekObj && weekObj.days && weekObj.days[4] ? weekObj.days[4].dateStr : this.todayInfo.dateStr;

      if (this.state.view === 'today') {
        initStart = this.todayInfo.dateStr;
        initEnd = this.todayInfo.dateStr;
      }

      const [{ attendanceCsv, holidaysCsv, attendanceRecords, experienceLimitDays, academicDays, homeroomTeachers, fromSheetCache, registryCsv, isLive, timestamp }, calData] = await Promise.all([
        SheetAPI.loadAllData({
          academicYear: targetYear,
          startDate: initStart,
          endDate: initEnd,
          forceRefresh
        }),
        fetchAdmissionCalendarData({ forceRefresh }).catch(() => null)
      ]);
      this.state.homeroomTeachers = homeroomTeachers || {};

      if (calData && Array.isArray(calData.academicEvents) && calData.academicEvents.length > 0) {
        this.state.calendarEvents = calData.academicEvents;
      }

      this._lastAttendanceCsv = attendanceCsv;
      this._lastHolidaysCsv = holidaysCsv;

      const attRows = SheetAPI.parseCsv(attendanceCsv);
      const holRows = SheetAPI.parseCsv(holidaysCsv);

      this.state.allStudents = RollbookModel.parseAttendanceData(attRows);
      const detectedGrades = Array.from(new Set((this.state.allStudents || []).map(st => RollbookModel.getStudentGrade(st))));
      const activeGrade = detectedGrades.length === 1 ? detectedGrades[0] : '3';
      this.state.holidaysMap = RollbookModel.parseHolidaysData(holRows, activeGrade);
      this.syncWeeksWithHolidays();
      this.state.attendanceOverrides = RollbookModel.parseSupabaseRecords(attendanceRecords || []);
      if (Number(experienceLimitDays) > 0) {
        this.state.experienceLimitDays = Number(experienceLimitDays);
      }
      if (Number(academicDays) > 0) {
        this.state.academicDays = Math.round(Number(academicDays));
      }
      this.loadedAcademicYears.clear();
      this.loadedDateRanges = [];
      this._loadedBanQueries.clear();
      this._queriedStatsKeys.clear();
      this.recordLoadedDateRange(initStart, initEnd);

      // 캐시로 즉시 화면을 띄운 경우 백그라운드에서 최신 시트(명단·시간표·휴일) 동기화
      if (fromSheetCache) {
        SheetAPI.fetchFreshSheetsAndUpdateCache().then(fresh => {
          if (fresh.attendanceCsv !== this._lastAttendanceCsv || fresh.holidaysCsv !== this._lastHolidaysCsv) {
            this._lastAttendanceCsv = fresh.attendanceCsv;
            this._lastHolidaysCsv = fresh.holidaysCsv;
            this.state.allStudents = RollbookModel.parseAttendanceData(SheetAPI.parseCsv(fresh.attendanceCsv));
            const bgGrades = Array.from(new Set((this.state.allStudents || []).map(st => RollbookModel.getStudentGrade(st))));
            const bgActiveGrade = bgGrades.length === 1 ? bgGrades[0] : '3';
            this.state.holidaysMap = RollbookModel.parseHolidaysData(SheetAPI.parseCsv(fresh.holidaysCsv), bgActiveGrade);
            this.syncWeeksWithHolidays();
            this.updateStatusIndicator();
            this.renderControls();
            this.renderContent();
          }
        }).catch(err => {
          console.warn('백그라운드 시트 갱신 경고:', err);
        });
      }
      if (registryCsv) {
        this.state.absenceRegistryRecords = AbsenceRegistryView.parseRegistryCsv(registryCsv);
        this.state.registryMap = RollbookModel.parseRegistryData(this.state.absenceRegistryRecords, this.state.allStudents);
      } else {
        this.state.absenceRegistryRecords = [];
        this.state.registryMap = new Map();
      }
      this.state.isLive = isLive;
      this.state.lastUpdated = timestamp;

      // 결석계 대장 연동 데이터 (백그라운드 비동기 조회)
      SheetAPI.fetchSubmittedReports().then(reports => {
        this.state.submittedReports = reports || [];
        if (this.state.submittedReports.length > 0) {
          this.applyAbsenceReportBadges();
        }
      }).catch(err => {
        console.warn('결석계 대장 연동 조회 경고:', err);
      });

      this.updateStatusIndicator();
    } catch (err) {
      console.error('Error loading data:', err);
      const msg = (err && err.message) ? err.message : '구글 시트 데이터를 불러오는 중 오류가 발생했습니다. 인터넷 연결 또는 구글 시트 권한을 확인해 주세요.';
      alert(msg);
      this.updateStatusIndicator();
    } finally {
      this.showLoading(false);
    }
  }

  syncWeeksWithHolidays() {
    const holidaysMap = this.state.holidaysMap;
    const calendarEvents = this.state.calendarEvents;
    this.todayInfo = RollbookModel.getTodayInfo(null, holidaysMap, calendarEvents);

    const autoWeeks = RollbookModel.getAcademicWeeksForYear(this.autoAcademicYear, holidaysMap, calendarEvents);
    const todayWeekObj = autoWeeks.find(w => w.isCurrent) || autoWeeks[autoWeeks.length - 1] || autoWeeks[0];
    if (todayWeekObj) {
      this.autoSemester = todayWeekObj.semester;
      this.autoWeekId = todayWeekObj.weekId;
      this.autoWeek = todayWeekObj.weekNum;
    }

    const weeks = RollbookModel.getAcademicWeeksForYear(this.state.selectedAcademicYear, holidaysMap, calendarEvents);
    this.state.weeks = weeks;
    const matched = weeks.find(w => w.weekId === this.state.selectedWeekId)
      || (this.state.selectedAcademicYear === this.autoAcademicYear ? weeks.find(w => w.isCurrent) : null)
      || weeks.find(w => String(w.semester) === String(this.state.selectedSemester))
      || weeks[0];

    if (matched) {
      this.state.selectedWeekId = matched.weekId;
      this.state.selectedSemester = matched.semester;
      this.state.currentWeekNum = matched.weekNum;
    }
  }

  updateStatusIndicator() {
    const todayEl = document.getElementById('todayBadge');
    if (todayEl) {
      const todayW = this.state.weeks.find(w => w.weekId === this.autoWeekId);
      const todayWeekLabel = todayW ? `${todayW.semester}학기 ${todayW.weekNum}주차` : `${this.autoSemester}학기 ${this.autoWeek}주차`;
      todayEl.innerHTML = `<span>📅</span> 오늘: <strong>${this.todayInfo.display}</strong> <span class="badge-sub">(${todayWeekLabel} 자동 선택)</span>`;
    }
  }

  setupEventListeners() {
    const signal = this._globalAbort.signal;

    // Header Action Buttons (CSV Batch Upload & Future Schedule)
    document.getElementById('openCsvUploadModalBtn')?.addEventListener('click', () => this.openCsvUploadModal(), { signal });
    document.getElementById('openFutureScheduleBtn')?.addEventListener('click', () => this.openDailyReasonModal({ mode: 'future' }), { signal });

    // View Switcher Buttons
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const view = e.currentTarget.dataset.view;
        this.switchView(view);
      }, { signal });
    });

    // Quick Tip Banner (초보 교사용 직관 안내)
    const tipBanner = document.getElementById('quickTipBanner');
    const closeTipBtn = document.getElementById('closeQuickTipBtn');
    if (tipBanner) {
      if (localStorage.getItem('ggom_hide_quick_tip') === '1') {
        tipBanner.style.display = 'none';
      }
      if (closeTipBtn) {
        closeTipBtn.addEventListener('click', () => {
          tipBanner.style.display = 'none';
          localStorage.setItem('ggom_hide_quick_tip', '1');
        }, { signal });
      }
    }

    // Event delegation for dynamically rendered buttons (e.g., btnGoHomeroomRollbook)
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest('#btnGoHomeroomRollbook')) {
        this.switchView('homeroom');
      }
    }, { signal });

    // Refresh Data Button
    const refreshBtn = document.getElementById('refreshBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.classList.add('spinning');
        await this.loadData(true);
        refreshBtn.classList.remove('spinning');
        this.renderContent();
      }, { signal });
    }

    // Print Button -> Open Custom Print Modal
    const printBtn = document.getElementById('printBtn');
    if (printBtn) {
      printBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.openPrintModal();
      }, { signal });
    }



    // NEIS Report Button
    const neisReportBtn = document.getElementById('neisReportBtn');
    if (neisReportBtn) {
      neisReportBtn.addEventListener('click', () => {
        this.openNeisReportModal();
      }, { signal });
    }

    // Absence Report Button (결석계 대장 조회 및 인쇄)
    const absenceReportBtn = document.getElementById('absenceReportBtn');
    if (absenceReportBtn) {
      absenceReportBtn.addEventListener('click', () => {
        this.switchView('absence');
      }, { signal });
    }

    // Global Keydown: Ctrl+P (Print modal), Ctrl+Z (Undo), Esc (Close modal/menu)
    window.addEventListener('keydown', (e) => {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (isCtrlOrMeta && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        this.openPrintModal();
      } else if (isCtrlOrMeta && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.handleUndo();
      } else if (e.key === 'Escape') {
        this.closeAllModals();
        this.closeContextMenu();
      }
    }, { signal });

    // Document click to close context menu
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('attendanceContextMenu');
      if (menu && !menu.contains(e.target)) {
        this.closeContextMenu();
      }
    }, { signal });

    // Hash change listener for browser back/forward
    window.addEventListener('hashchange', () => {
      this.restoreHashState();
      this.renderControls();
      this.renderContent();
    }, { signal });

    // Attendance Interactive Cell Listeners
    this.setupAttendanceInteractionListeners();
    // Modal Listeners
    this.setupPrintModalListeners();
    this.setupNeisReportListeners();
    this.setupDailyReasonAndCsvListeners();
  }

  updatePrintOrientation() {
    let styleEl = document.getElementById('printPageOrientationStyle');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'printPageOrientationStyle';
      document.head.appendChild(styleEl);
    }
    if (this.state.view === 'absence') {
      styleEl.textContent = `@page { size: A4 portrait; margin: 15mm; }`;
    } else {
      styleEl.textContent = `@page { size: A4 landscape; margin: 10mm 15mm; }`;
    }
  }

  switchView(view) {
    this.state.view = view;
    document.querySelectorAll('.nav-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.view === view);
    });

    if (view === 'absence' && (!this.state.absenceRegistryRecords || this.state.absenceRegistryRecords.length === 0)) {
      this.loadAbsenceRegistryData();
    }

    this.updatePrintOrientation();
    this.pushHashState();
    this.renderControls();
    this.renderContent();

    if (view === 'today') {
      this.ensureDateRangeLoaded(this.todayInfo.dateStr, this.todayInfo.dateStr);
    } else if (view === 'homeroom' || view === 'moving') {
      this.ensureCurrentWeekLoaded();
    }
  }

  // ── URL Hash State ──────────────────────────────────────────────────────
  pushHashState() {
    const { view, currentWeekNum, selectedDayIdx, selectedRooms, selectedBans, selectedLunchYear, selectedLunchMonth } = this.state;
    const params = new URLSearchParams();
    params.set('v', view);

    if (view === 'moving') {
      if (this.state.selectedWeekId) params.set('wid', this.state.selectedWeekId);
      params.set('ay', this.state.selectedAcademicYear);
      if (selectedDayIdx !== 'all') params.set('d', selectedDayIdx);
      if (selectedRooms.length !== this.allRooms.length) {
        params.set('r', selectedRooms.join(','));
      }
      if (this.state.showSpecialStudents) params.set('sp', '1');
    } else if (view === 'homeroom') {
      if (this.state.selectedWeekId) params.set('wid', this.state.selectedWeekId);
      params.set('ay', this.state.selectedAcademicYear);
      if (selectedBans.length !== this.allBans.length) {
        params.set('b', selectedBans.join(','));
      }
      if (this.state.showSpecialStudents) params.set('sp', '1');
    } else if (view === 'lunch') {
      params.set('y', selectedLunchYear);
      params.set('m', selectedLunchMonth);
    }

    const hash = '#' + params.toString();
    if (window.location.hash !== hash) {
      history.replaceState(null, '', hash);
    }
  }

  restoreHashState() {
    const hash = window.location.hash.slice(1);
    if (!hash) return;

    try {
      const params = new URLSearchParams(hash);
      const view = params.get('v');
      if (view && ['moving', 'homeroom', 'lunch', 'finder', 'today', 'absence', 'stats', 'unexcused'].includes(view)) {
        this.state.view = view;
        document.querySelectorAll('.nav-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.view === view);
        });
      }

      const ay = parseInt(params.get('ay'), 10);
      if ([2026, 2027, 2028].includes(ay)) {
        this.state.selectedAcademicYear = ay;
        this.state.weeks = RollbookModel.getAcademicWeeksForYear(ay, this.state.holidaysMap, this.state.calendarEvents);
      }

      const wid = params.get('wid');
      if (wid) {
        const matchedWeek = this.state.weeks.find(wk => wk.weekId === wid);
        if (matchedWeek) {
          this.state.selectedWeekId = matchedWeek.weekId;
          this.state.selectedSemester = matchedWeek.semester;
          this.state.currentWeekNum = matchedWeek.weekNum;
        }
      } else {
        const w = parseInt(params.get('w'), 10);
        if (!isNaN(w)) {
          const matchedWeek = this.state.weeks.find(wk => wk.weekNum === w);
          if (matchedWeek) {
            this.state.selectedWeekId = matchedWeek.weekId;
            this.state.selectedSemester = matchedWeek.semester;
            this.state.currentWeekNum = matchedWeek.weekNum;
          }
        }
      }

      const d = params.get('d');
      if (d !== null) {
        this.state.selectedDayIdx = d === 'all' ? 'all' : parseInt(d, 10);
      }

      const r = params.get('r');
      if (r) this.state.selectedRooms = r.split(',').filter(v => this.allRooms.includes(v));

      const b = params.get('b');
      if (b) this.state.selectedBans = b.split(',').map(Number).filter(v => this.allBans.includes(v));

      const ly = parseInt(params.get('y'), 10);
      const lm = parseInt(params.get('m'), 10);
      if (!isNaN(ly)) this.state.selectedLunchYear = ly;
      if (!isNaN(lm)) this.state.selectedLunchMonth = lm;

      const sp = params.get('sp');
      if (sp !== null) {
        this.state.showSpecialStudents = (sp === '1');
      }
    } catch (e) {
      console.warn('Failed to restore hash state:', e);
    }
  }

  // ── Print Modal & Custom Print Execution ──────────────────────────────
  openPrintModal() {
    const modal = document.getElementById('printModal');
    if (!modal) return;

    const { view, weeks, currentWeekNum, selectedDayIdx } = this.state;
    const weekObj = weeks.find(w => w.weekNum === currentWeekNum) || weeks[0];

    // 1. View select dropdown (defaults to the currently displayed rollbook on screen)
    const viewSelect = document.getElementById('printModalViewSelect');
    const defaultPrintView = (view === 'moving') ? 'moving' : 'homeroom';
    if (viewSelect) {
      viewSelect.value = defaultPrintView;
    }

    // 2. Week select
    const weekSelect = document.getElementById('printModalWeekSelect');
    if (weekSelect) {
      weekSelect.innerHTML = weeks.map(w =>
        `<option value="${w.weekId}" ${w.weekId === this.state.selectedWeekId ? 'selected' : ''}>${escapeHtml(w.title)} (${w.rangeStr})</option>`
      ).join('');
    }

    // 3. Day checkboxes (Mon~Fri)
    const dayContainer = document.getElementById('printModalDayCheckboxes');
    if (dayContainer && weekObj) {
      const days = ['월', '화', '수', '목', '금'];
      dayContainer.innerHTML = days.map((d, idx) => {
        const isChecked = (selectedDayIdx === 'all' || selectedDayIdx === idx);
        const dayInfo = weekObj.days[idx];
        return `
          <label class="day-pill-check">
            <input type="checkbox" class="print-day-cb" value="${idx}" ${isChecked ? 'checked' : ''} />
            <span>${d}요일 (${dayInfo ? dayInfo.displayDate : ''})</span>
          </label>
        `;
      }).join('');
    }

    // 4. Target classes / rooms grid
    this.updatePrintModalTargets(defaultPrintView);

    this.calculatePrintModalEstimate();
    modal.style.display = 'flex';
  }

  updatePrintModalTargets(targetView) {
    const targetLabel = document.getElementById('printModalTargetLabel');
    const targetGrid = document.getElementById('printModalTargetGrid');
    const selectAllTargets = document.getElementById('printModalSelectAllTargets');
    const dayContainer = document.getElementById('printModalDayCheckboxes');
    const periodLabel = document.getElementById('printModalPeriodLabel');
    const homeroomNote = document.getElementById('printModalHomeroomDayNote');

    if (!targetGrid) return;

    if (targetView === 'moving') {
      if (periodLabel) periodLabel.textContent = '주차 및 요일 범위:';
      if (dayContainer) dayContainer.style.display = 'flex';
      if (homeroomNote) homeroomNote.style.display = 'none';

      if (targetLabel) targetLabel.textContent = '인쇄 대상 교실 선택 (1~12반):';
      targetGrid.innerHTML = this.allRooms.map(r => `
        <label class="target-check-card">
          <input type="checkbox" class="print-target-cb" value="${r}" checked />
          <span>${r}</span>
        </label>
      `).join('');
    } else if (targetView === 'homeroom') {
      if (periodLabel) periodLabel.textContent = '인쇄 대상 주차 선택:';
      if (dayContainer) dayContainer.style.display = 'none';
      if (homeroomNote) homeroomNote.style.display = 'block';

      if (targetLabel) targetLabel.textContent = '인쇄 대상 학급 선택 (1~11반):';
      targetGrid.innerHTML = this.allBans.map(b => `
        <label class="target-check-card">
          <input type="checkbox" class="print-target-cb" value="${b}" checked />
          <span>${b}반</span>
        </label>
      `).join('');
    } else {
      if (periodLabel) periodLabel.textContent = '주차 및 요일:';
      if (dayContainer) dayContainer.style.display = 'flex';
      if (homeroomNote) homeroomNote.style.display = 'none';
      if (targetLabel) targetLabel.textContent = '인쇄 대상:';
      targetGrid.innerHTML = `<div style="grid-column: 1/-1; padding: 10px; color: var(--text-muted); font-size: 13px;">현재 화면(1페이지)이 인쇄됩니다.</div>`;
    }

    if (selectAllTargets) {
      selectAllTargets.checked = true;
    }
  }

  setupPrintModalListeners() {
    const modal = document.getElementById('printModal');
    if (!modal) return;

    const closeBtn = document.getElementById('closePrintModalBtn');
    const cancelBtn = document.getElementById('cancelPrintModalBtn');
    const confirmBtn = document.getElementById('confirmPrintModalBtn');
    const selectAllTargets = document.getElementById('printModalSelectAllTargets');
    const weekSelect = document.getElementById('printModalWeekSelect');
    const viewSelect = document.getElementById('printModalViewSelect');

    const closeModal = () => { modal.style.display = 'none'; };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    if (viewSelect) {
      viewSelect.addEventListener('change', () => {
        this.updatePrintModalTargets(viewSelect.value);
        this.calculatePrintModalEstimate();
      });
    }

    if (weekSelect) {
      weekSelect.addEventListener('change', () => {
        this.updatePrintModalDayLabels();
        this.calculatePrintModalEstimate();
      });
    }

    if (selectAllTargets) {
      selectAllTargets.addEventListener('change', (e) => {
        modal.querySelectorAll('.print-target-cb').forEach(cb => {
          cb.checked = e.target.checked;
        });
        this.calculatePrintModalEstimate();
      });
    }

    modal.addEventListener('change', (e) => {
      if (e.target.classList.contains('print-day-cb') || e.target.classList.contains('print-target-cb')) {
        if (e.target.classList.contains('print-target-cb') && selectAllTargets) {
          const allTargets = modal.querySelectorAll('.print-target-cb');
          const checkedTargets = modal.querySelectorAll('.print-target-cb:checked');
          selectAllTargets.checked = (allTargets.length > 0 && allTargets.length === checkedTargets.length);
        }
        this.calculatePrintModalEstimate();
      }
    });

    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        this.executeModalPrint();
      });
    }
  }

  updatePrintModalDayLabels() {
    const weekSelect = document.getElementById('printModalWeekSelect');
    if (!weekSelect) return;
    const weekId = weekSelect.value;
    const weekObj = this.state.weeks.find(w => w.weekId === weekId);
    if (!weekObj) return;

    const days = ['월', '화', '수', '목', '금'];
    document.querySelectorAll('.day-pill-check').forEach((label, idx) => {
      const span = label.querySelector('span');
      const dayInfo = weekObj.days[idx];
      if (span && dayInfo) {
        span.textContent = `${days[idx]}요일 (${dayInfo.displayDate})`;
      }
    });
  }

  calculatePrintModalEstimate() {
    const viewSelect = document.getElementById('printModalViewSelect');
    const targetPrintView = viewSelect ? viewSelect.value : ((this.state.view === 'moving') ? 'moving' : 'homeroom');

    const countEl = document.getElementById('printModalPageCount');
    const summaryEl = document.getElementById('printModalSummary');
    if (!countEl) return;

    const checkedDays = Array.from(document.querySelectorAll('.print-day-cb:checked')).map(el => parseInt(el.value, 10));
    const checkedTargets = Array.from(document.querySelectorAll('.print-target-cb:checked')).map(el => el.value);

    let estimate = 0;
    let summaryText = '';

    if (targetPrintView === 'moving') {
      estimate = checkedTargets.length * checkedDays.length * 2;
      summaryText = `교실 ${checkedTargets.length}개 × 선택 요일 ${checkedDays.length}일 × 오전/오후 2장 = 약 ${estimate}장`;
    } else if (targetPrintView === 'homeroom') {
      estimate = checkedTargets.length;
      summaryText = `선택 학급 ${checkedTargets.length}개 × 주간 출석부 1장 = 약 ${estimate}장`;
    } else {
      estimate = 1;
      summaryText = `A4 가로 1장`;
    }

    countEl.textContent = `${estimate}장`;
    if (summaryEl) summaryEl.textContent = summaryText;
  }

  executeModalPrint() {
    const modal = document.getElementById('printModal');
    if (modal) modal.style.display = 'none';

    const { allStudents, holidaysMap, weeks, showSpecialStudents, attendanceOverrides } = this.state;
    const container = document.getElementById('appOutput') || document.getElementById('contentContainer');
    if (!container) return;

    const viewSelect = document.getElementById('printModalViewSelect');
    const targetPrintView = viewSelect ? viewSelect.value : ((this.state.view === 'moving') ? 'moving' : 'homeroom');

    const weekSelect = document.getElementById('printModalWeekSelect');
    const targetWeekId = weekSelect ? weekSelect.value : this.state.selectedWeekId;
    const weekObj = weeks.find(w => w.weekId === targetWeekId) || weeks[0];

    const checkedDayIdxs = Array.from(document.querySelectorAll('.print-day-cb:checked')).map(el => parseInt(el.value, 10));
    const targetDays = checkedDayIdxs.map(idx => weekObj.days[idx]).filter(Boolean);

    const checkedTargets = Array.from(document.querySelectorAll('.print-target-cb:checked')).map(el => el.value);

    // Save current screen view HTML to restore after printing
    this._cachedViewBeforePrint = container.innerHTML;

    // Render print view based on selected dropdown rollbook
    let printHtml = '';
    if (targetPrintView === 'moving') {
      printHtml = MovingRollbookView.render(allStudents, holidaysMap, checkedTargets, targetDays, {
        showSpecialStudents,
        overridesMap: attendanceOverrides,
        registryMap: this.state.registryMap,
        homeroomTeachers: this.state.homeroomTeachers
      });
    } else if (targetPrintView === 'homeroom') {
      const bansToPrint = checkedTargets.map(Number);
      printHtml = HomeroomRollbookView.render(allStudents, holidaysMap, bansToPrint, weekObj, {
        showSpecialStudents,
        overridesMap: attendanceOverrides
      });
    } else {
      printHtml = container.innerHTML;
    }

    container.innerHTML = printHtml;
    this.updatePrintOrientation();

    // Trigger print dialog
    setTimeout(() => {
      // Cleanly restore screen view after print dialog closes
      let restored = false;
      const restoreScreen = () => {
        if (restored) return;
        restored = true;
        if (this._cachedViewBeforePrint) {
          container.innerHTML = this._cachedViewBeforePrint;
          this._cachedViewBeforePrint = null;
        }
        window.removeEventListener('afterprint', restoreScreen);
      };

      window.addEventListener('afterprint', restoreScreen, { once: true });
      // Generous fallback timer (60s) in case afterprint does not fire, preventing premature truncation
      setTimeout(restoreScreen, 60000);

      window.print();
    }, 250);
  }



  // ── NEIS Monthly Attendance Summary Report Modal ─────────────────────────
  openNeisReportModal() {
    const modal = document.getElementById('neisReportModal');
    if (!modal) return;

    // 1. Populate Ban Select (1~11반)
    const banSelect = document.getElementById('neisBanSelect');
    if (banSelect && banSelect.children.length === 0) {
      banSelect.innerHTML = this.allBans.map(b => `<option value="${b}">${b}반</option>`).join('');
      if (this.state.view === 'homeroom' && this.state.selectedBans.length > 0) {
        banSelect.value = String(this.state.selectedBans[0]);
      }
    }

    // 2. Populate Month Select (3월 ~ 8월 1학기)
    const monthSelect = document.getElementById('neisMonthSelect');
    if (monthSelect && monthSelect.children.length === 0) {
      const currentYear = this.todayInfo.year || 2026;
      const currentMonth = this.todayInfo.month || 3;
      const months = [3, 4, 5, 6, 7, 8];
      monthSelect.innerHTML = months.map(m =>
        `<option value="${currentYear}-${m}" ${m === currentMonth ? 'selected' : ''}>${currentYear}년 ${m}월</option>`
      ).join('');
    }

    this.renderNeisReportTable();
    modal.style.display = 'flex';
  }

  setupNeisReportListeners() {
    const modal = document.getElementById('neisReportModal');
    if (!modal) return;

    const closeBtn = document.getElementById('closeNeisReportBtn');
    const footerCloseBtn = document.getElementById('closeNeisReportFooterBtn');
    const banSelect = document.getElementById('neisBanSelect');
    const monthSelect = document.getElementById('neisMonthSelect');
    const copyBtn = document.getElementById('copyNeisClipboardBtn');
    const downloadCsvBtn = document.getElementById('downloadNeisCsvBtn');
    const printBtn = document.getElementById('printNeisReportBtn');

    const closeModal = () => { modal.style.display = 'none'; };
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (footerCloseBtn) footerCloseBtn.addEventListener('click', closeModal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    if (banSelect) banSelect.addEventListener('change', () => this.renderNeisReportTable());
    if (monthSelect) monthSelect.addEventListener('change', () => this.renderNeisReportTable());

    if (copyBtn) copyBtn.addEventListener('click', () => this.copyNeisClipboard());
    if (downloadCsvBtn) downloadCsvBtn.addEventListener('click', () => this.downloadNeisCsv());
    if (printBtn) printBtn.addEventListener('click', () => this.printNeisReport());
  }

  renderNeisReportTable() {
    const container = document.getElementById('neisTableContainer');
    const badgesContainer = document.getElementById('neisSummaryBadges');
    const banSelect = document.getElementById('neisBanSelect');
    const monthSelect = document.getElementById('neisMonthSelect');
    if (!container || !banSelect || !monthSelect) return;

    const banNum = parseInt(banSelect.value, 10) || 1;
    const [yearStr, monthStr] = monthSelect.value.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);

    const mm = String(month).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    const mStart = `${year}-${mm}-01`;
    const mEnd = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
    if (!this.isDateRangeLoaded(mStart, mEnd)) {
      this.ensureDateRangeLoaded(mStart, mEnd).then(() => {
        const modal = document.getElementById('neisReportModal');
        if (modal && modal.style.display !== 'none') {
          this.renderNeisReportTable();
        }
      });
    }

    const report = RollbookModel.calculateNeisMonthlySummary(
      this.state.allStudents,
      banNum,
      year,
      month,
      this.state.attendanceOverrides,
      this.state.showSpecialStudents,
      this.state.holidaysMap
    );

    this._lastNeisReport = report;

    // Badges summary
    if (badgesContainer) {
      const totAbs = report.totals.absence.total;
      const totLate = report.totals.late.total;
      const totEarly = report.totals.earlyLeave.total;
      const totSkip = report.totals.classSkipped.total;
      badgesContainer.innerHTML = `
        <span class="badge-item">재적: <strong>${report.studentCount}명</strong></span>
        <span class="badge-item">수업일수(평일): <strong>${report.datesCount}일</strong></span>
        <span class="badge-item ${totAbs > 0 ? 'badge-highlight' : ''}">총 결석: <strong>${totAbs}건</strong></span>
        <span class="badge-item ${totLate > 0 ? 'badge-highlight' : ''}">총 지각: <strong>${totLate}건</strong></span>
        <span class="badge-item ${totEarly > 0 ? 'badge-highlight' : ''}">총 조퇴: <strong>${totEarly}건</strong></span>
        <span class="badge-item ${totSkip > 0 ? 'badge-highlight' : ''}">총 결과: <strong>${totSkip}건</strong></span>
      `;
    }

    // Render Table
    const rowsHtml = report.studentsData.map(s => {
      const hasAny = s.absence.total > 0 || s.late.total > 0 || s.earlyLeave.total > 0 || s.classSkipped.total > 0;
      const rowClass = hasAny ? 'neis-row-active' : '';
      const detailsText = s.details.join(', ');

      return `
        <tr class="${rowClass}">
          <td class="col-num">${s.num}</td>
          <td class="col-id">${escapeHtml(s.studentId)}</td>
          <td class="col-name">${escapeHtml(s.name)}</td>
          <!-- 결석 -->
          <td class="col-val ${s.absence.ill ? 'num-active' : ''}">${s.absence.ill || ''}</td>
          <td class="col-val ${s.absence.unrec ? 'num-active unrec' : ''}">${s.absence.unrec || ''}</td>
          <td class="col-val ${s.absence.rec ? 'num-active rec' : ''}">${s.absence.rec || ''}</td>
          <td class="col-val ${s.absence.etc ? 'num-active' : ''}">${s.absence.etc || ''}</td>
          <td class="col-val subtotal ${s.absence.total ? 'subtotal-active' : ''}">${s.absence.total || '0'}</td>
          <!-- 지각 -->
          <td class="col-val ${s.late.ill ? 'num-active' : ''}">${s.late.ill || ''}</td>
          <td class="col-val ${s.late.unrec ? 'num-active unrec' : ''}">${s.late.unrec || ''}</td>
          <td class="col-val ${s.late.rec ? 'num-active rec' : ''}">${s.late.rec || ''}</td>
          <td class="col-val ${s.late.etc ? 'num-active' : ''}">${s.late.etc || ''}</td>
          <td class="col-val subtotal ${s.late.total ? 'subtotal-active' : ''}">${s.late.total || '0'}</td>
          <!-- 조퇴 -->
          <td class="col-val ${s.earlyLeave.ill ? 'num-active' : ''}">${s.earlyLeave.ill || ''}</td>
          <td class="col-val ${s.earlyLeave.unrec ? 'num-active unrec' : ''}">${s.earlyLeave.unrec || ''}</td>
          <td class="col-val ${s.earlyLeave.rec ? 'num-active rec' : ''}">${s.earlyLeave.rec || ''}</td>
          <td class="col-val ${s.earlyLeave.etc ? 'num-active' : ''}">${s.earlyLeave.etc || ''}</td>
          <td class="col-val subtotal ${s.earlyLeave.total ? 'subtotal-active' : ''}">${s.earlyLeave.total || '0'}</td>
          <!-- 결과 -->
          <td class="col-val ${s.classSkipped.ill ? 'num-active' : ''}">${s.classSkipped.ill || ''}</td>
          <td class="col-val ${s.classSkipped.unrec ? 'num-active unrec' : ''}">${s.classSkipped.unrec || ''}</td>
          <td class="col-val ${s.classSkipped.rec ? 'num-active rec' : ''}">${s.classSkipped.rec || ''}</td>
          <td class="col-val ${s.classSkipped.etc ? 'num-active' : ''}">${s.classSkipped.etc || ''}</td>
          <td class="col-val subtotal ${s.classSkipped.total ? 'subtotal-active' : ''}">${s.classSkipped.total || '0'}</td>
          <!-- 상세 사유 요약 (NEIS 출결 특기사항 참고용) -->
          <td class="col-details" title="${escapeHtml(detailsText)}">${escapeHtml(detailsText) || '-'}</td>
        </tr>
      `;
    }).join('');

    const t = report.totals;

    container.innerHTML = `
      <table class="neis-report-table">
        <thead>
          <tr>
            <th rowspan="2" class="th-fixed">번호</th>
            <th rowspan="2" class="th-fixed">학번</th>
            <th rowspan="2" class="th-fixed">이름</th>
            <th colspan="5" class="th-group th-abs">결석</th>
            <th colspan="5" class="th-group th-late">지각</th>
            <th colspan="5" class="th-group th-early">조퇴</th>
            <th colspan="5" class="th-group th-skip">결과</th>
            <th rowspan="2" class="th-fixed th-details">상세 일자 및 사유 (특기사항 참고)</th>
          </tr>
          <tr class="th-sub">
            <!-- 결석 -->
            <th>질병</th><th>미인정</th><th>인정</th><th>기타</th><th class="th-subtotal">계</th>
            <!-- 지각 -->
            <th>질병</th><th>미인정</th><th>인정</th><th>기타</th><th class="th-subtotal">계</th>
            <!-- 조퇴 -->
            <th>질병</th><th>미인정</th><th>인정</th><th>기타</th><th class="th-subtotal">계</th>
            <!-- 결과 -->
            <th>질병</th><th>미인정</th><th>인정</th><th>기타</th><th class="th-subtotal">계</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr class="neis-total-row">
            <th colspan="3">학급 합계</th>
            <td>${t.absence.ill || '0'}</td><td>${t.absence.unrec || '0'}</td><td>${t.absence.rec || '0'}</td><td>${t.absence.etc || '0'}</td><td class="subtotal">${t.absence.total}</td>
            <td>${t.late.ill || '0'}</td><td>${t.late.unrec || '0'}</td><td>${t.late.rec || '0'}</td><td>${t.late.etc || '0'}</td><td class="subtotal">${t.late.total}</td>
            <td>${t.earlyLeave.ill || '0'}</td><td>${t.earlyLeave.unrec || '0'}</td><td>${t.earlyLeave.rec || '0'}</td><td>${t.earlyLeave.etc || '0'}</td><td class="subtotal">${t.earlyLeave.total}</td>
            <td>${t.classSkipped.ill || '0'}</td><td>${t.classSkipped.unrec || '0'}</td><td>${t.classSkipped.rec || '0'}</td><td>${t.classSkipped.etc || '0'}</td><td class="subtotal">${t.classSkipped.total}</td>
            <td>-</td>
          </tr>
        </tfoot>
      </table>
    `;
  }

  copyNeisClipboard() {
    if (!this._lastNeisReport) return;
    const r = this._lastNeisReport;
    const header = ['번호', '학번', '이름', '결석(질병)', '결석(미인정)', '결석(인정)', '결석(기타)', '결석(계)', '지각(질병)', '지각(미인정)', '지각(인정)', '지각(기타)', '지각(계)', '조퇴(질병)', '조퇴(미인정)', '조퇴(인정)', '조퇴(기타)', '조퇴(계)', '결과(질병)', '결과(미인정)', '결과(인정)', '결과(기타)', '결과(계)', '특기사항'];
    const lines = [header.join('\t')];

    r.studentsData.forEach(s => {
      const row = [
        s.num, s.studentId, s.name,
        s.absence.ill, s.absence.unrec, s.absence.rec, s.absence.etc, s.absence.total,
        s.late.ill, s.late.unrec, s.late.rec, s.late.etc, s.late.total,
        s.earlyLeave.ill, s.earlyLeave.unrec, s.earlyLeave.rec, s.earlyLeave.etc, s.earlyLeave.total,
        s.classSkipped.ill, s.classSkipped.unrec, s.classSkipped.rec, s.classSkipped.etc, s.classSkipped.total,
        s.details.join(', ')
      ];
      lines.push(row.join('\t'));
    });

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      alert('클립보드에 복사되었습니다! 엑셀(Excel)에 [붙여넣기]하시면 표로 바로 들어갑니다.');
    }).catch(err => {
      console.error('Clipboard copy failed:', err);
      alert('클립보드 복사에 실패했습니다.');
    });
  }

  downloadNeisCsv() {
    if (!this._lastNeisReport) return;
    const r = this._lastNeisReport;
    const header = ['번호', '학번', '이름', '결석(질병)', '결석(미인정)', '결석(인정)', '결석(기타)', '결석(계)', '지각(질병)', '지각(미인정)', '지각(인정)', '지각(기타)', '지각(계)', '조퇴(질병)', '조퇴(미인정)', '조퇴(인정)', '조퇴(기타)', '조퇴(계)', '결과(질병)', '결과(미인정)', '결과(인정)', '결과(기타)', '결과(계)', '특기사항'];
    const lines = [header.join(',')];

    r.studentsData.forEach(s => {
      const detailsEscaped = `"${s.details.join(', ').replace(/"/g, '""')}"`;
      const row = [
        s.num, s.studentId, `"${s.name}"`,
        s.absence.ill, s.absence.unrec, s.absence.rec, s.absence.etc, s.absence.total,
        s.late.ill, s.late.unrec, s.late.rec, s.late.etc, s.late.total,
        s.earlyLeave.ill, s.earlyLeave.unrec, s.earlyLeave.rec, s.earlyLeave.etc, s.earlyLeave.total,
        s.classSkipped.ill, s.classSkipped.unrec, s.classSkipped.rec, s.classSkipped.etc, s.classSkipped.total,
        detailsEscaped
      ];
      lines.push(row.join(','));
    });

    // Add UTF-8 BOM for Korean Excel compatibility
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NEIS_출결마감_3학년${r.banNum}반_${r.year}년${r.month}월.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  printNeisReport() {
    if (!this._lastNeisReport) return;
    const r = this._lastNeisReport;
    const container = document.getElementById('appOutput') || document.getElementById('contentContainer');
    const tableContainer = document.getElementById('neisTableContainer');
    const modal = document.getElementById('neisReportModal');
    if (!container || !tableContainer || !modal) return;

    modal.style.display = 'none';
    this._cachedViewBeforePrint = container.innerHTML;

    container.innerHTML = `
      <div class="print-page a4-landscape neis-print-page">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">[3학년 ${r.banNum}반] NEIS 출결 마감 집계표 (${r.year}년 ${r.month}월)</h2>
            <span class="page-period-tag">수업일수: ${r.datesCount}일 / 재적: ${r.studentCount}명</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">담임 확인: _______ (인)</span>
          </div>
        </div>
        ${tableContainer.innerHTML}
      </div>
    `;

    setTimeout(() => {
      let restored = false;
      const restore = () => {
        if (restored) return;
        restored = true;
        if (this._cachedViewBeforePrint) {
          container.innerHTML = this._cachedViewBeforePrint;
          this._cachedViewBeforePrint = null;
        }
        window.removeEventListener('afterprint', restore);
      };
      window.addEventListener('afterprint', restore, { once: true });
      setTimeout(restore, 60000);

      window.print();
    }, 250);
  }

  closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach(m => {
      m.style.display = 'none';
    });
  }

  // ── Attendance Interactive Cells (Click, Right-Click, Undo) ──────────────
  setupAttendanceInteractionListeners() {
    const container = document.getElementById('appOutput') || document.getElementById('contentContainer');
    if (!container) return;

    // 1. Left Click: Cycle Attendance Status, Mark All Present, or Daily Reason Cell
    container.addEventListener('click', (e) => {
      // Button: Mark All Present in Column
      const allPresentBtn = e.target.closest('.btn-all-present');
      if (allPresentBtn) {
        const col = allPresentBtn.closest('.period-column');
        if (col) this.markAllPresentInColumn(col);
        return;
      }

      const reasonCell = e.target.closest('.interactive-reason-cell');
      if (reasonCell) {
        this.openDailyReasonModal({ ...reasonCell.dataset });
        return;
      }

      const cell = e.target.closest('.interactive-cell');
      if (!cell) return;

      const currentStatus = cell.dataset.currentStatus || '';
      const originalStatus = cell.dataset.originalStatus || '';

      const nextStatus = e.shiftKey
        ? RollbookModel.getPrevAttendanceStatus(currentStatus, originalStatus)
        : RollbookModel.getNextAttendanceStatus(currentStatus, originalStatus);

      this.applyAttendanceChange(cell, nextStatus);
    });

    // 2. Right Click: Context Menu
    container.addEventListener('contextmenu', (e) => {
      const cell = e.target.closest('.interactive-cell');
      if (!cell) return;

      e.preventDefault();
      this.openContextMenu(e, cell);
    });

    // 3. Context Menu Actions
    const menu = document.getElementById('attendanceContextMenu');
    if (menu) {
      menu.addEventListener('click', (e) => {
        const item = e.target.closest('.context-menu-item');
        if (!item || !this.activeContextMenuCell) return;

        if (item.id === 'toggleDocSubmittedItem') {
          this.toggleDocSubmitted(this.activeContextMenuCell);
        } else if (item.id === 'applyAllPeriodsItem') {
          // Apply to all periods of the day for this student
          const targetStatus = this.activeContextMenuCell.dataset.currentStatus || '병';
          this.applyBatchAttendance(this.activeContextMenuCell, targetStatus);
        } else {
          const status = item.dataset.status !== undefined ? item.dataset.status : '';
          this.applyAttendanceChange(this.activeContextMenuCell, status);
        }

        this.closeContextMenu();
      });
    }
  }

  openContextMenu(e, cellEl) {
    const menu = document.getElementById('attendanceContextMenu');
    const title = document.getElementById('contextMenuTitle');
    if (!menu) return;

    this.activeContextMenuCell = cellEl;
    const name = cellEl.dataset.name || '';
    const num = cellEl.dataset.num || '';
    const ban = cellEl.dataset.ban || '';
    const period = cellEl.dataset.period || '';
    const date = cellEl.dataset.date || '';

    if (title) {
      title.textContent = `${ban}반 ${num}번 ${name} (${date} ${period}교시)`;
    }

    const docTextEl = document.getElementById('docSubmittedText');
    if (docTextEl) {
      const key = `${date}_${period}_${cellEl.dataset.studentId}`;
      const rec = this.state.attendanceOverrides.get(key);
      const isSub = rec && rec.docSubmitted;
      docTextEl.textContent = isSub ? '증빙서류 미제출로 변경 (취소)' : '증빙서류 제출 완료 체크 (📎)';
    }

    const reportItem = document.getElementById('viewAbsenceReportPdfItem');
    const report = this.findSubmittedReport(cellEl.dataset.studentId, date);
    if (reportItem) {
      if (report && report.pdfUrl) {
        reportItem.style.display = 'flex';
        const textEl = document.getElementById('viewAbsenceReportPdfText');
        if (textEl) {
          textEl.textContent = `결석계 원본 PDF 보기 (${report.cat}-${report.type})`;
        }
        reportItem.onclick = () => {
          window.open(report.pdfUrl, '_blank');
          this.closeContextMenu();
        };
      } else {
        reportItem.style.display = 'none';
      }
    }

    const genReportItem = document.getElementById('generateAbsenceReportItem');
    if (genReportItem) {
      genReportItem.style.display = 'flex';
      genReportItem.onclick = () => {
        this.openAbsenceQuickEditModal(cellEl);
        this.closeContextMenu();
      };
    }

    // Position menu within viewport
    let x = e.clientX;
    let y = e.clientY;
    const menuWidth = 220;
    const menuHeight = 340;

    if (x + menuWidth > window.innerWidth) x = window.innerWidth - menuWidth - 10;
    if (y + menuHeight > window.innerHeight) y = window.innerHeight - menuHeight - 10;

    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.style.display = 'block';
  }

  closeContextMenu() {
    const menu = document.getElementById('attendanceContextMenu');
    if (menu) menu.style.display = 'none';
    this.activeContextMenuCell = null;
  }

  openAbsenceQuickEditModal(cellEl) {
    const modal = document.getElementById('absenceQuickEditModal');
    if (!modal) return;

    const studentId = cellEl.dataset.studentId || '';
    const date = cellEl.dataset.date || '';
    const ban = cellEl.dataset.ban || '';
    const num = cellEl.dataset.num || '';
    const name = cellEl.dataset.name || '';

    const student = this.state.allStudents.find(s => String(s.studentId) === String(studentId)) || {
      studentId, ban, num, name
    };

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dObj = new Date(date);
    const dayOfWeek = isNaN(dObj.getDay()) ? '월' : dayNames[dObj.getDay()];

    const autoReport = RollbookModel.findContiguousAbsenceRange(
      student,
      date,
      this.state.attendanceOverrides,
      this.state.holidaysMap
    ) || RollbookModel.createAbsenceReportFromRollbook(
      student,
      dayOfWeek,
      date,
      this.state.attendanceOverrides,
      this.state.holidaysMap
    );

    const report = autoReport || {
      grade: '3',
      ban,
      num,
      name,
      studentId,
      cat: '결석',
      type: '질병',
      subType: '',
      startDate: date,
      endDate: date,
      startPeriod: 1,
      endPeriod: 6,
      totalDays: '1일간',
      reason: '건강상의 사유로 인한 결석',
      parentName: '학부모'
    };

    const streakNoticeEl = document.getElementById('aqeStreakNotice');
    const printModeWrapEl = document.getElementById('aqePrintModeWrap');
    const modeCombinedEl = document.getElementById('aqeModeCombined');
    const modeIndividualEl = document.getElementById('aqeModeIndividual');
    const modeCombinedLabel = document.getElementById('aqeModeCombinedLabel');
    const modeIndividualLabel = document.getElementById('aqeModeIndividualLabel');
    const modeCombinedDesc = document.getElementById('aqeModeCombinedDesc');
    const modeIndividualDesc = document.getElementById('aqeModeIndividualDesc');

    const studentInfoEl = document.getElementById('aqeStudentInfo');
    const catEl = document.getElementById('aqeCat');
    const typeEl = document.getElementById('aqeType');
    const subTypeEl = document.getElementById('aqeSubType');
    const startDateEl = document.getElementById('aqeStartDate');
    const endDateEl = document.getElementById('aqeEndDate');
    const totalDaysEl = document.getElementById('aqeTotalDays');
    const periodsEl = document.getElementById('aqePeriods');
    const reasonEl = document.getElementById('aqeReason');
    const parentNameEl = document.getElementById('aqeParentName');
    const printBtn = document.getElementById('printAqeBtn');

    if (studentInfoEl) studentInfoEl.value = `3학년 ${report.ban}반 ${report.num}번 ${report.name}`;
    if (catEl) catEl.value = report.cat;
    if (typeEl) typeEl.value = report.type;
    if (subTypeEl) subTypeEl.value = report.subType || '';
    if (startDateEl) {
      startDateEl.value = report.startDate || date;
      startDateEl.disabled = false;
    }
    if (endDateEl) {
      endDateEl.value = report.endDate || report.startDate || date;
      endDateEl.disabled = false;
    }
    if (totalDaysEl) {
      totalDaysEl.value = report.totalDays || '1일간';
      totalDaysEl.disabled = false;
    }

    const hasStreak = report.schoolDaysCount && report.schoolDaysCount > 1;

    const updateModeUI = () => {
      const isIndividual = modeIndividualEl && modeIndividualEl.checked;
      if (modeCombinedLabel) modeCombinedLabel.style.background = !isIndividual ? '#eff6ff' : 'transparent';
      if (modeIndividualLabel) modeIndividualLabel.style.background = isIndividual ? '#eff6ff' : 'transparent';

      if (isIndividual) {
        if (startDateEl) { startDateEl.value = `${report.schoolDays[0]} 외`; startDateEl.disabled = true; }
        if (endDateEl) { endDateEl.value = `${report.schoolDays[report.schoolDays.length - 1]}`; endDateEl.disabled = true; }
        if (totalDaysEl) { totalDaysEl.value = `각 1일간 (총 ${report.schoolDaysCount}장)`; totalDaysEl.disabled = true; }
        if (printBtn) printBtn.innerHTML = `🖨️ 결석계 총 ${report.schoolDaysCount}장 분할 인쇄`;
      } else {
        if (startDateEl) { startDateEl.value = report.startDate || date; startDateEl.disabled = false; }
        if (endDateEl) { endDateEl.value = report.endDate || report.startDate || date; endDateEl.disabled = false; }
        if (totalDaysEl) { totalDaysEl.value = report.totalDays || '1일간'; totalDaysEl.disabled = false; }
        if (printBtn) {
          printBtn.innerHTML = hasStreak
            ? `🖨️ 결석계 1장 통합 인쇄 (${report.totalDays || report.schoolDaysCount + '일간'})`
            : `🖨️ 결석계 인쇄`;
        }
      }
    };

    if (hasStreak) {
      if (streakNoticeEl) {
        streakNoticeEl.style.display = 'block';
        streakNoticeEl.innerHTML = `✨ <strong>연속 출결 감지:</strong> 주말 및 공휴일을 제외한 동일 사유 연속 출결(총 <strong>${report.schoolDaysCount}일간</strong>)이 감지되었습니다. 1장으로 통합 인쇄할지 여러 장으로 나눠서 인쇄할지 아래에서 선택해주세요.`;
      }
      if (printModeWrapEl) printModeWrapEl.style.display = 'block';
      if (modeCombinedEl) modeCombinedEl.checked = true;
      if (modeCombinedDesc) {
        modeCombinedDesc.textContent = `${report.startDate} ~ ${report.endDate} (${report.totalDays}) → 1장으로 묶어서 출력`;
      }
      if (modeIndividualDesc) {
        const daysPreview = (report.schoolDays && report.schoolDays.length <= 4)
          ? report.schoolDays.join(', ')
          : `${report.schoolDays[0]} ~ ${report.schoolDays[report.schoolDays.length - 1]} (${report.schoolDaysCount}일)`;
        modeIndividualDesc.textContent = `${daysPreview} → 날짜별로 1장씩 총 ${report.schoolDaysCount}장 분할 출력`;
      }

      if (modeCombinedEl) modeCombinedEl.onchange = updateModeUI;
      if (modeIndividualEl) modeIndividualEl.onchange = updateModeUI;
      updateModeUI();
    } else {
      if (streakNoticeEl) streakNoticeEl.style.display = 'none';
      if (printModeWrapEl) printModeWrapEl.style.display = 'none';
      if (modeCombinedEl) modeCombinedEl.checked = true;
      if (printBtn) printBtn.innerHTML = '🖨️ 결석계 인쇄';
    }

    if (periodsEl) {
      periodsEl.value = (report.startPeriod && report.endPeriod)
        ? `${report.startPeriod}교시 ~ ${report.endPeriod}교시`
        : (report.startPeriod ? `${report.startPeriod}교시` : '');
    }
    if (reasonEl) reasonEl.value = report.reason;
    if (parentNameEl) parentNameEl.value = report.parentName || '학부모';

    // SubType visibility sync
    const syncSubTypeWrap = () => {
      const wrap = document.getElementById('aqeSubTypeWrap');
      if (wrap) {
        wrap.style.display = (typeEl && typeEl.value === '출석인정') ? 'block' : 'none';
      }
    };
    syncSubTypeWrap();
    if (typeEl) {
      typeEl.onchange = syncSubTypeWrap;
    }

    const closeModal = () => {
      if (startDateEl) startDateEl.disabled = false;
      if (endDateEl) endDateEl.disabled = false;
      if (totalDaysEl) totalDaysEl.disabled = false;
      modal.style.display = 'none';
    };
    const closeBtn = document.getElementById('closeAqeModalBtn');
    const cancelBtn = document.getElementById('cancelAqeModalBtn');
    if (closeBtn) closeBtn.onclick = closeModal;
    if (cancelBtn) cancelBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    if (printBtn) {
      printBtn.onclick = () => {
        let sp = '';
        let ep = '';
        if (periodsEl && periodsEl.value) {
          const m = periodsEl.value.match(/(\d+)/g);
          if (m && m.length >= 2) {
            sp = m[0]; ep = m[1];
          } else if (m && m.length === 1) {
            sp = m[0]; ep = m[0];
          }
        }

        const isIndividual = hasStreak && modeIndividualEl && modeIndividualEl.checked;

        if (isIndividual) {
          // 날짜별로 1장씩 분할 인쇄
          const records = (report.schoolDays || [date]).map(dStr => ({
            grade: '3',
            ban: report.ban,
            num: report.num,
            name: report.name,
            cat: catEl ? catEl.value : report.cat,
            type: typeEl ? typeEl.value : report.type,
            subType: subTypeEl ? subTypeEl.value.trim() : '',
            startDate: dStr,
            endDate: dStr,
            startPeriod: sp,
            endPeriod: ep,
            totalDays: '1일간',
            reason: reasonEl ? reasonEl.value.trim() : '',
            parentName: parentNameEl ? (parentNameEl.value.trim() || '학부모') : '학부모',
            writeDate: dStr,
            studentSigUrl: '',
            parentSigUrl: ''
          }));

          closeModal();
          this.printAbsenceRecords(records);
        } else {
          // 1장으로 통합 인쇄
          const sDateVal = (startDateEl && !startDateEl.disabled) ? startDateEl.value : (report.startDate || date);
          const eDateVal = (endDateEl && !endDateEl.disabled) ? endDateEl.value : (report.endDate || sDateVal);

          const finalRecord = {
            grade: '3',
            ban: report.ban,
            num: report.num,
            name: report.name,
            cat: catEl ? catEl.value : report.cat,
            type: typeEl ? typeEl.value : report.type,
            subType: subTypeEl ? subTypeEl.value.trim() : '',
            startDate: sDateVal,
            endDate: eDateVal,
            startPeriod: sp,
            endPeriod: ep,
            totalDays: (totalDaysEl && !totalDaysEl.disabled) ? totalDaysEl.value.trim() : (report.totalDays || '1일간'),
            reason: reasonEl ? reasonEl.value.trim() : '',
            parentName: parentNameEl ? (parentNameEl.value.trim() || '학부모') : '학부모',
            writeDate: eDateVal || sDateVal || date,
            studentSigUrl: '',
            parentSigUrl: ''
          };

          closeModal();
          this.printAbsenceRecords([finalRecord]);
        }
      };
    }

    modal.style.display = 'flex';
  }

  toggleDocSubmitted(cellEl) {
    if (!cellEl) return;
    const { studentId, date, period, ban, num, name, room, originalStatus, currentStatus } = cellEl.dataset;
    const key = `${date}_${period}_${studentId}`;
    let rec = this.state.attendanceOverrides.get(key);

    if (!rec) {
      const statusToSet = currentStatus || originalStatus || '';
      if (!statusToSet || statusToSet === '출석') {
        alert('출석인정 또는 결석 사유가 있는 셀에만 증빙서류를 체크할 수 있습니다.');
        return;
      }
      rec = {
        key,
        date,
        period: parseInt(period, 10) || period,
        studentId,
        ban,
        num,
        name,
        room: room || '',
        status: statusToSet,
        docSubmitted: true,
        updatedAt: new Date().toISOString()
      };
      this.state.attendanceOverrides.set(key, rec);
    } else {
      rec.docSubmitted = !rec.docSubmitted;
      rec.updatedAt = new Date().toISOString();
    }

    cellEl.classList.toggle('doc-submitted', !!rec.docSubmitted);
    this.updateRemarkDom(studentId);
    this.scheduleSaveToGas(rec);
  }

  applyAttendanceChange(cellEl, nextStatus) {
    if (cellEl.dataset.isRegistry === '1') {
      const cur = cellEl.dataset.currentStatus || '';
      const msg = `[안내: 대장 공식 결석계 승인 건]\n\n이 학생은 결석계 대장에 [${cur}] 상태로 공식 승인되어 있습니다.\n\n현장 출결기록을 [${nextStatus || '출석'}](으)로 변경하시겠습니까?\n\n(※ 대장 공식 승인이 최우선 적용되므로, 현장 기록 변경 시 '상충(⚡)'으로 표시됩니다)`;
      if (!confirm(msg)) {
        return;
      }
    }
    const { studentId, date, period, ban, num, name, room, originalStatus, currentStatus } = cellEl.dataset;
    const key = `${date}_${period}_${studentId}`;

    // Push to undo stack
    this.undoStack.push({
      type: 'single',
      key,
      prevStatus: currentStatus || '',
      nextStatus: nextStatus || '',
      cellInfo: { studentId, date, period, ban, num, name, room, originalStatus }
    });
    if (this.undoStack.length > 50) this.undoStack.shift();

    const isBackToOriginal = RollbookModel.isStatusEquivalent(nextStatus, originalStatus);
    const existingRec = this.state.attendanceOverrides.get(key);
    const preservedReason = (existingRec && existingRec.reason) || RollbookModel.getDailyReason(studentId, date, this.state.attendanceOverrides, this.state.registryMap);

    // Update memory map
    if (isBackToOriginal) {
      this.state.attendanceOverrides.delete(key);
    } else {
      this.state.attendanceOverrides.set(key, {
        key,
        date,
        period: parseInt(period, 10) || period,
        studentId,
        ban,
        num,
        name,
        room: room || '',
        status: nextStatus,
        reason: preservedReason || '',
        updatedAt: new Date().toISOString()
      });
    }

    // Instant DOM update (zero lag)
    this.updateCellDom(cellEl, nextStatus, originalStatus);
    this.updateRemarkDom(studentId);
    this.updateStatsDom(cellEl);

    // Schedule background GAS save / delete
    if (isBackToOriginal) {
      const savePayload = [{
        key,
        date,
        period,
        studentId,
        ban,
        num,
        name,
        room,
        status: '',
        reason: '',
        action: 'delete'
      }];
      const gubunKey = `${date}_구분_${studentId}`;
      const hasRemainingPeriod = ['조', 1, 2, 3, 4, 5, 6, 7, '종']
        .some(p => this.state.attendanceOverrides.has(`${date}_${p}_${studentId}`));
      if (!hasRemainingPeriod && this.state.attendanceOverrides.has(gubunKey)) {
        const gubunRec = this.state.attendanceOverrides.get(gubunKey);
        this.state.attendanceOverrides.delete(gubunKey);
        savePayload.push({
          key: gubunKey,
          date,
          period: '구분',
          studentId,
          ban: gubunRec?.ban || ban,
          num: gubunRec?.num || num,
          name: gubunRec?.name || name,
          room: gubunRec?.room || room || '',
          status: '',
          reason: '',
          action: 'delete'
        });
      }
      this.scheduleSaveToGas(savePayload);
    } else {
      this.scheduleSaveToGas({
        key,
        date,
        period,
        studentId,
        ban,
        num,
        name,
        room,
        status: nextStatus,
        reason: preservedReason || ''
      });
    }
  }

  applyBatchAttendance(cellEl, targetStatus) {
    const { studentId, date, ban, num, name } = cellEl.dataset;
    if (!studentId || !date) return;

    // Find all cells for this student on this date currently rendered
    const cells = Array.from(document.querySelectorAll(`.interactive-cell[data-student-id="${studentId}"][data-date="${date}"]`));
    if (cells.length === 0) return;

    const undoBatch = [];
    const recordsToSave = [];

    cells.forEach(c => {
      const period = c.dataset.period;
      const key = `${date}_${period}_${studentId}`;
      const prevStatus = c.dataset.currentStatus || '';
      const origStatus = c.dataset.originalStatus || '';

      undoBatch.push({
        key,
        prevStatus,
        nextStatus: targetStatus,
        cellInfo: { ...c.dataset }
      });

      const isBackToOriginal = RollbookModel.isStatusEquivalent(targetStatus, origStatus);
      const existingRec = this.state.attendanceOverrides.get(key);
      const preservedReason = (existingRec && existingRec.reason) || RollbookModel.getDailyReason(studentId, date, this.state.attendanceOverrides, this.state.registryMap);

      if (isBackToOriginal) {
        this.state.attendanceOverrides.delete(key);
        recordsToSave.push({
          key,
          date,
          period,
          studentId,
          ban,
          num,
          name,
          room: c.dataset.room || '',
          status: '',
          reason: '',
          action: 'delete'
        });
      } else {
        this.state.attendanceOverrides.set(key, {
          key,
          date,
          period: parseInt(period, 10) || period,
          studentId,
          ban,
          num,
          name,
          room: c.dataset.room || '',
          status: targetStatus,
          reason: preservedReason || '',
          updatedAt: new Date().toISOString()
        });
        recordsToSave.push({
          key,
          date,
          period,
          studentId,
          ban,
          num,
          name,
          room: c.dataset.room || '',
          status: targetStatus,
          reason: preservedReason || ''
        });
      }

      this.updateCellDom(c, targetStatus, origStatus);
    });

    this.updateRemarkDom(studentId);
    this.updateStatsDom(cellEl);

    // 일괄 수동 변경 시 기존 NEIS 업로드 일일 구분 메타('구분')는 함께 정리
    const gubunKey = `${date}_구분_${studentId}`;
    if (this.state.attendanceOverrides.has(gubunKey)) {
      const gubunRec = this.state.attendanceOverrides.get(gubunKey);
      this.state.attendanceOverrides.delete(gubunKey);
      recordsToSave.push({
        key: gubunKey,
        date,
        period: '구분',
        studentId,
        ban: gubunRec?.ban || ban,
        num: gubunRec?.num || num,
        name: gubunRec?.name || name,
        room: gubunRec?.room || '',
        status: '',
        reason: '',
        action: 'delete'
      });
    }

    this.undoStack.push({ type: 'batch', records: undoBatch });
    if (this.undoStack.length > 50) this.undoStack.shift();

    this.scheduleSaveToGas(recordsToSave);
  }

  markAllPresentInColumn(columnEl) {
    if (!columnEl) return;
    const cells = Array.from(columnEl.querySelectorAll('.interactive-cell'));
    if (cells.length === 0) return;

    // Filter cells that are currently NOT present
    const cellsToChange = cells.filter(c => {
      const curr = (c.dataset.currentStatus || '').trim();
      return curr !== '' && curr !== '출석';
    });

    if (cellsToChange.length === 0) {
      alert('이미 이 교시의 모든 학생이 출석 상태입니다.');
      return;
    }

    const undoBatch = [];
    const recordsToSave = [];
    const changedStudentIds = new Set();

    cellsToChange.forEach(c => {
      const { studentId, date, period, ban, num, name, room, originalStatus, currentStatus } = c.dataset;
      const key = `${date}_${period}_${studentId}`;

      undoBatch.push({
        key,
        prevStatus: currentStatus || '',
        nextStatus: '',
        cellInfo: { ...c.dataset }
      });

      const isBackToOriginal = RollbookModel.isStatusEquivalent('', originalStatus);
      if (isBackToOriginal) {
        this.state.attendanceOverrides.delete(key);
        recordsToSave.push({
          key,
          date,
          period,
          studentId,
          ban,
          num,
          name,
          room: room || '',
          status: '',
          action: 'delete'
        });
      } else {
        this.state.attendanceOverrides.set(key, {
          key,
          date,
          period: parseInt(period, 10) || period,
          studentId,
          ban,
          num,
          name,
          room: room || '',
          status: '',
          updatedAt: new Date().toISOString()
        });
        recordsToSave.push({
          key,
          date,
          period,
          studentId,
          ban,
          num,
          name,
          room: room || '',
          status: ''
        });
      }

      this.updateCellDom(c, '', originalStatus);
      changedStudentIds.add(studentId);
    });

    // Update remarks for all changed students
    changedStudentIds.forEach(stId => this.updateRemarkDom(stId));

    // Update column footer stats
    this.updateStatsDom(cellsToChange[0]);

    // Push to undo stack
    this.undoStack.push({ type: 'batch', records: undoBatch });
    if (this.undoStack.length > 50) this.undoStack.shift();

    // Schedule save to GAS
    this.scheduleSaveToGas(recordsToSave);
  }

  updateCellDom(cellEl, statusText, originalStatus) {
    cellEl.dataset.currentStatus = statusText;
    const isOverridden = !RollbookModel.isStatusEquivalent(statusText, originalStatus);

    cellEl.classList.toggle('cell-overridden', isOverridden);

    // Remove all old category classes
    cellEl.classList.remove('status-jilbyeong', 'status-miinjeong', 'status-saenggyeol', 'status-cheheom', 'status-gyeongjosa', 'status-jeonyeom', 'status-gonggyeol', 'status-gita', 'status-present');

    if (isOverridden) {
      const cat = RollbookModel.getCategoryFromRawStatus(statusText);
      if (cat === 'jilbyeong') cellEl.classList.add('status-jilbyeong');
      else if (cat === 'miinjeong') cellEl.classList.add('status-miinjeong');
      else if (cat === 'saenggyeol') cellEl.classList.add('status-saenggyeol');
      else if (cat === 'cheheom') cellEl.classList.add('status-cheheom');
      else if (cat === 'gyeongjosa') cellEl.classList.add('status-gyeongjosa');
      else if (cat === 'jeonyeom') cellEl.classList.add('status-jeonyeom');
      else if (cat === 'gonggyeol') cellEl.classList.add('status-gonggyeol');
      else if (cat === 'gita') cellEl.classList.add('status-gita');
      else if (cat === 'present') cellEl.classList.add('status-present');
    }

    // Determine 10% tint shading
    const isPresent = (!statusText || statusText === '출석');
    const orig = (originalStatus || '').trim();
    const isOriginalShaded = !!(orig && orig !== '출석');
    const shouldBeShaded = isOverridden ? !isPresent : isOriginalShaded;
    cellEl.classList.toggle('cell-tint-10', shouldBeShaded);

    // Narrow cell displays 1 character (e.g. '인' for '인(생리)', '인(체험)', etc.)
    const displayText = RollbookModel.getStatusDisplayText(statusText);
    const isSm = cellEl.classList.contains('period-cell');
    const boxClass = isSm ? 'check-box-sm' : 'check-box';
    cellEl.innerHTML = displayText ? escapeHtml(displayText) : `<span class="${boxClass}"></span>`;

    const key = `${cellEl.dataset.date}_${cellEl.dataset.period}_${cellEl.dataset.studentId}`;
    const rec = this.state.attendanceOverrides.get(key);
    cellEl.classList.toggle('doc-submitted', !!(rec && rec.docSubmitted));

    // Update registry priority and conflict classes live
    if (this.state.registryMap && this.state.registryMap.has(key)) {
      const regRec = this.state.registryMap.get(key);
      const isReg = true;
      const hasConflict = !!(statusText && !RollbookModel.isStatusEquivalent(statusText, regRec.rawStatus) && statusText !== '異쒖꽍');
      cellEl.dataset.isRegistry = '1';
      cellEl.dataset.hasConflict = hasConflict ? '1' : '0';
      cellEl.dataset.conflictOverrideStatus = hasConflict ? statusText : '';
      cellEl.classList.add('is-registry-approved');
      cellEl.classList.toggle('has-conflict', hasConflict);
    }
  }

  updateRemarkDom(studentId) {
    if (!studentId) return;
    const student = this.state.allStudents.find(s => s.studentId === studentId);
    const remarkCells = document.querySelectorAll(`td.col-remark[data-student-id="${studentId}"]`);
    remarkCells.forEach(cell => {
      const baseRemark = cell.dataset.baseRemark || '';
      const tr = cell.closest('tr');

      // 1. Moving Rollbook view (single period column): keep it 4-char core keyword or '원적참조'
      const periodCol = cell.closest('.period-column');
      if (periodCol) {
        const periodCell = tr ? tr.querySelector('.interactive-cell[data-period]') : null;
        const currentStatus = periodCell ? (periodCell.dataset.currentStatus || '') : '';
        const dateStr = periodCell ? (periodCell.dataset.date || '') : '';
        const periodRemark = RollbookModel.getStatusRemarkText(currentStatus);
        const dailyReason = dateStr ? RollbookModel.getDailyReason(studentId, dateStr, this.state.attendanceOverrides, this.state.registryMap) : '';
        const fullTooltip = [baseRemark, periodRemark, dailyReason].filter(Boolean).join(' · ');
        cell.textContent = RollbookModel.formatMovingRemark(baseRemark, periodRemark, dailyReason);
        if (fullTooltip) cell.title = fullTooltip;
        return;
      }

      // 2. Multi-period / Homeroom view: keep only P-column baseRemark (daily reasons have dedicated columns)
      cell.textContent = baseRemark;
    });
  }

  updateStatsDom(cellEl) {
    if (!cellEl) return;

    // 1. Moving Rollbook View: Update footer stats of .period-column
    const columnEl = cellEl.closest('.period-column');
    if (columnEl) {
      const cells = Array.from(columnEl.querySelectorAll('.interactive-cell'));
      let presentCount = 0;
      const stats = {
        saenggyeol: 0,
        cheheom: 0,
        gyeongjosa: 0,
        jeonyeom: 0,
        jilbyeong: 0,
        gita: 0,
        miinjeong: 0
      };

      cells.forEach(c => {
        const curr = (c.dataset.currentStatus || '').trim();
        if (RollbookModel.isPendingMissingAttendanceStatus(curr)) {
          presentCount++;
          return;
        }
        const cat = RollbookModel.getCategoryFromRawStatus(curr);
        if (cat === 'present') {
          presentCount++;
        } else if (stats[cat] !== undefined) {
          stats[cat]++;
        }
      });

      const expEl = columnEl.querySelector('.stat-val.expected-count');
      if (expEl) expEl.textContent = `${presentCount}명`;

      const assignEl = columnEl.querySelector('.stat-total .assigned-count');
      if (assignEl) assignEl.textContent = `${cells.length}`;

      Object.keys(stats).forEach(k => {
        const itemEl = columnEl.querySelector(`.stat-grid-item[data-stat-key="${k}"]`);
        if (itemEl) {
          const valEl = itemEl.querySelector('.sg-val');
          const count = stats[k];
          if (valEl) valEl.textContent = `${count}명`;
          itemEl.classList.toggle('has-count', count > 0);
        }
      });
    }

    // 2. Homeroom Rollbook View: Update tfoot daily stats of .homeroom-table and pending-missing header badge
    const tableEl = cellEl.closest('.homeroom-table');
    const sheetEl = cellEl.closest('.homeroom-sheet');
    const dateStr = cellEl.dataset.date;
    if (tableEl && dateStr) {
      const banNum = parseInt(sheetEl?.dataset.ban || tableEl.dataset.ban, 10);
      const students = this.state.allStudents.filter(s => s.ban === banNum);
      const dayOfWeek = AcademicConfig.getDayOfWeek(dateStr);
      const stats = HomeroomRollbookView._calcDailyStats(
        students,
        dayOfWeek,
        dateStr,
        this.state.attendanceOverrides,
        this.state.showSpecialStudents,
        this.state.registryMap,
        this.state.holidaysMap
      );

      const presCell = tableEl.querySelector(`.stat-presence-cell[data-date="${dateStr}"]`);
      if (presCell) {
        presCell.innerHTML = `<span class="stat-main-num">${stats.present}명</span> <span class="stat-sub">/ ${students.length}명</span>`;
      }

      const absCell = tableEl.querySelector(`.stat-absence-cell[data-date="${dateStr}"]`);
      if (absCell) {
        const text = `결석 ${stats.absence} · 지각 ${stats.late} · 조퇴 ${stats.earlyLeave} · 결과 ${stats.classSkipped}`;
        const hasAny = (stats.absence + stats.late + stats.earlyLeave + stats.classSkipped) > 0;
        absCell.textContent = text;
        absCell.classList.toggle('has-absence', hasAny);
      }

      const weekObj = (this.state.weeks || []).find(w => w.id === this.state.selectedWeekId);
      const weekDays = weekObj?.days || [{ dateStr, dayOfWeek, displayDate: dateStr.slice(5) }];
      const newBadgeHtml = HomeroomRollbookView._buildPendingMissingWarningHtml(
        students,
        weekDays,
        this.state.holidaysMap,
        this.state.attendanceOverrides,
        this.state.registryMap,
        this.state.showSpecialStudents
      );
      document.querySelectorAll(`.homeroom-sheet[data-ban="${banNum}"] .sheet-title-group`).forEach(groupEl => {
        const existingBadge = groupEl.querySelector('.homeroom-pending-warning');
        if (existingBadge) existingBadge.remove();
        if (newBadgeHtml) {
          const titleEl = groupEl.querySelector('.sheet-title');
          if (titleEl) titleEl.insertAdjacentHTML('afterend', newBadgeHtml);
        }
      });
    }
  }

  handleUndo() {
    if (!this.undoStack.length) {
      alert('더 이상 되돌릴 변경 사항이 없습니다.');
      return;
    }

    const item = this.undoStack.pop();
    const recordsToRevert = [];

    if (item.type === 'single') {
      const { key, prevStatus, cellInfo } = item;
      const isBackToOriginal = RollbookModel.isStatusEquivalent(prevStatus, cellInfo.originalStatus);

      if (isBackToOriginal) {
        this.state.attendanceOverrides.delete(key);
        recordsToRevert.push({
          key,
          date: cellInfo.date,
          period: cellInfo.period,
          studentId: cellInfo.studentId,
          ban: cellInfo.ban,
          num: cellInfo.num,
          name: cellInfo.name,
          room: cellInfo.room,
          status: '',
          action: 'delete'
        });
      } else {
        this.state.attendanceOverrides.set(key, {
          key,
          date: cellInfo.date,
          period: parseInt(cellInfo.period, 10) || cellInfo.period,
          studentId: cellInfo.studentId,
          ban: cellInfo.ban,
          num: cellInfo.num,
          name: cellInfo.name,
          room: cellInfo.room,
          status: prevStatus,
          updatedAt: new Date().toISOString()
        });
        recordsToRevert.push({
          key,
          date: cellInfo.date,
          period: cellInfo.period,
          studentId: cellInfo.studentId,
          ban: cellInfo.ban,
          num: cellInfo.num,
          name: cellInfo.name,
          room: cellInfo.room,
          status: prevStatus
        });
      }

      // Update visible cell if currently rendered
      const cellEl = document.querySelector(`.interactive-cell[data-student-id="${cellInfo.studentId}"][data-date="${cellInfo.date}"][data-period="${cellInfo.period}"]`);
      if (cellEl) {
        this.updateCellDom(cellEl, prevStatus, cellInfo.originalStatus);
        this.updateStatsDom(cellEl);
      }
      this.updateRemarkDom(cellInfo.studentId);
    } else if (item.type === 'batch') {
      let studentIdToUpdate = null;
      let lastCell = null;
      item.records.forEach(rec => {
        const { key, prevStatus, cellInfo } = rec;
        studentIdToUpdate = cellInfo.studentId;
        const isBackToOriginal = RollbookModel.isStatusEquivalent(prevStatus, cellInfo.originalStatus);

        if (isBackToOriginal) {
          this.state.attendanceOverrides.delete(key);
          recordsToRevert.push({
            key,
            date: cellInfo.date,
            period: cellInfo.period,
            studentId: cellInfo.studentId,
            ban: cellInfo.ban,
            num: cellInfo.num,
            name: cellInfo.name,
            room: cellInfo.room,
            status: '',
            action: 'delete'
          });
        } else {
          this.state.attendanceOverrides.set(key, {
            key,
            date: cellInfo.date,
            period: parseInt(cellInfo.period, 10) || cellInfo.period,
            studentId: cellInfo.studentId,
            ban: cellInfo.ban,
            num: cellInfo.num,
            name: cellInfo.name,
            room: cellInfo.room,
            status: prevStatus,
            updatedAt: new Date().toISOString()
          });
          recordsToRevert.push({
            key,
            date: cellInfo.date,
            period: cellInfo.period,
            studentId: cellInfo.studentId,
            ban: cellInfo.ban,
            num: cellInfo.num,
            name: cellInfo.name,
            room: cellInfo.room,
            status: prevStatus
          });
        }

        const cellEl = document.querySelector(`.interactive-cell[data-student-id="${cellInfo.studentId}"][data-date="${cellInfo.date}"][data-period="${cellInfo.period}"]`);
        if (cellEl) {
          this.updateCellDom(cellEl, prevStatus, cellInfo.originalStatus);
          lastCell = cellEl;
        }
      });

      if (studentIdToUpdate) {
        this.updateRemarkDom(studentIdToUpdate);
      }
      if (lastCell) {
        this.updateStatsDom(lastCell);
      }
    }

    this.scheduleSaveToGas(recordsToRevert);
  }

  recordLoadedDateRange(startDate, endDate) {
    if (!startDate || !endDate) return;
    const intervals = [...(this.loadedDateRanges || []), [startDate, endDate]]
      .sort((a, b) => a[0].localeCompare(b[0]));
    const merged = [];
    for (const [s, e] of intervals) {
      if (merged.length === 0) {
        merged.push([s, e]);
      } else {
        const last = merged[merged.length - 1];
        const prevEndNext = new Date(`${last[1]}T00:00:00`);
        prevEndNext.setDate(prevEndNext.getDate() + 1);
        const yyyy = prevEndNext.getFullYear();
        const mm = String(prevEndNext.getMonth() + 1).padStart(2, '0');
        const dd = String(prevEndNext.getDate()).padStart(2, '0');
        const adjacentNext = `${yyyy}-${mm}-${dd}`;
        if (s <= last[1] || s <= adjacentNext) {
          if (e > last[1]) last[1] = e;
        } else {
          merged.push([s, e]);
        }
      }
    }
    this.loadedDateRanges = merged;
  }

  isDateRangeLoaded(startDate, endDate) {
    if (!startDate || !endDate) return true;
    return (this.loadedDateRanges || []).some(([s, e]) => s <= startDate && e >= endDate);
  }

  getAuditDateRange() {
    const ay = parseInt(this.state.statsAcademicYear, 10) || this.autoAcademicYear;
    const isLeap = ((ay + 1) % 4 === 0 && ((ay + 1) % 100 !== 0 || (ay + 1) % 400 === 0));
    const yearStart = `${ay}-03-01`;
    const yearEnd = `${ay + 1}-02-${isLeap ? '29' : '28'}`;
    const monthStr = String(this.state.auditMonth || 'all').trim();
    const mMatch = /^(\d{4})-(\d{2})$/.exec(monthStr);
    if (!mMatch) {
      return { startDate: yearStart, endDate: yearEnd, yearStart, yearEnd, month: 'all' };
    }
    const y = Number(mMatch[1]);
    const m = Number(mMatch[2]);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      startDate: `${monthStr}-01`,
      endDate: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
      yearStart,
      yearEnd,
      month: monthStr
    };
  }

  getActiveStatsBounds() {
    if (this.state.view === 'audit') {
      const { startDate, endDate, yearStart, yearEnd } = this.getAuditDateRange();
      return {
        startDate,
        endDate,
        fetchStart: startDate,
        fetchEnd: endDate,
        yearStart,
        yearEnd
      };
    }
    const startDate = this.state.statsStartDate;
    const endDate = this.state.statsEndDate;
    if (!startDate || !endDate) {
      return { startDate: '', endDate: '', fetchStart: '', fetchEnd: '', yearStart: '', yearEnd: '' };
    }
    const { yearStart, yearEnd } = RollbookModel.getAcademicYearBounds(startDate);
    return {
      startDate,
      endDate,
      fetchStart: startDate < yearStart ? startDate : yearStart,
      fetchEnd: endDate > yearEnd ? endDate : yearEnd,
      yearStart,
      yearEnd
    };
  }

  getAuditTargetSuffix() {
    return this.state.view === 'audit'
      ? `|${this.state.auditTarget || 'missing_reason'}`
      : '';
  }

  isCurrentStatsQueried() {
    const view = this.state.view;
    if (view !== 'stats' && view !== 'unexcused' && view !== 'audit') return false;
    const { startDate, endDate, yearStart, yearEnd } = this.getActiveStatsBounds();
    const ban = String(this.state.statsBan || 'all');
    if (!startDate || !endDate) return false;
    const scopeKey = `${view}${this.getAuditTargetSuffix()}`;
    return this._queriedStatsKeys.has(`${scopeKey}|${startDate}|${endDate}|${ban}`)
      || this._queriedStatsKeys.has(`${scopeKey}|${startDate}|${endDate}|all`)
      || (yearStart && yearEnd && (
        this._queriedStatsKeys.has(`${scopeKey}|${yearStart}|${yearEnd}|${ban}`)
        || this._queriedStatsKeys.has(`${scopeKey}|${yearStart}|${yearEnd}|all`)
      ));
  }

  async runStatsQuery() {
    const view = this.state.view;
    if (view !== 'stats' && view !== 'unexcused' && view !== 'audit') return;
    await this.ensureStatsDataLoaded({ markQueried: true });
  }

  async ensureStatsDataLoaded(options = {}) {
    const view = this.state.view;
    if (view !== 'stats' && view !== 'unexcused' && view !== 'audit') return;
    const { startDate, endDate, fetchStart, fetchEnd } = this.getActiveStatsBounds();
    const ban = String(this.state.statsBan || 'all');
    if (!startDate || !endDate || !fetchStart || !fetchEnd) return;

    const auditTarget = this.state.auditTarget || 'missing_reason';
    const hasWeeklyExp = view === 'stats' && (this.state.allStudents || []).some(st =>
      st.weeklyAtt && Object.values(st.weeklyAtt).some(w => w && w.type && w.type.includes('체험'))
    );
    const statusMode = view === 'audit'
      ? `audit_${auditTarget}`
      : ((view === 'stats' && !hasWeeklyExp) ? 'experience' : 'all');

    const queryKey = `${view}${this.getAuditTargetSuffix()}|${startDate}|${endDate}|${ban}`;
    const fullCacheKey = `${fetchStart}|${fetchEnd}|all|all`;
    const banAllCacheKey = `${fetchStart}|${fetchEnd}|${ban}|all`;
    const allModeCacheKey = `${fetchStart}|${fetchEnd}|all|${statusMode}`;
    const modeCacheKey = `${fetchStart}|${fetchEnd}|${ban}|${statusMode}`;

    const alreadyLoaded = this.isDateRangeLoaded(fetchStart, fetchEnd)
      || this._loadedBanQueries.has(fullCacheKey)
      || (!statusMode.startsWith('audit_') && this._loadedBanQueries.has(banAllCacheKey))
      || this._loadedBanQueries.has(allModeCacheKey)
      || this._loadedBanQueries.has(modeCacheKey);

    if (options.markQueried) {
      this._queriedStatsKeys.add(queryKey);
    }

    if (alreadyLoaded) {
      if (options.markQueried && (view === 'stats' || view === 'unexcused' || view === 'audit')) {
        this.renderContent();
      }
      return;
    }

    this._statsLoading = true;
    this._statsLoadingView = view;
    this._statsLoadError = '';
    if (view === 'stats' || view === 'unexcused' || view === 'audit') {
      this.renderContent();
    }

    let scopedStudentIds = [];
    if (statusMode === 'audit_withdrawn_after') {
      const gradeFilter = String(this.state.statsGrade || 'all');
      scopedStudentIds = (this.state.allStudents || [])
        .filter(st => {
          if (gradeFilter !== 'all' && RollbookModel.getStudentGrade(st) !== gradeFilter) return false;
          if (ban !== 'all' && Number(st.ban) !== Number(ban)) return false;
          return !!st.enrollmentChangeDate || !RollbookModel.isStudentEnrolledOnDate(st, fetchEnd);
        })
        .map(st => String(st.studentId || '').trim())
        .filter(Boolean);
    } else if (ban !== 'all') {
      scopedStudentIds = (this.state.allStudents || [])
        .filter(st => Number(st.ban) === Number(ban))
        .map(st => String(st.studentId || '').trim())
        .filter(Boolean);
    }

    try {
      this.updateSaveIndicator('출결기록 불러오는 중... ☁️', true);
      const rows = await SheetAPI.fetchAttendanceRecordsByRange(fetchStart, fetchEnd, {
        ban,
        studentIds: scopedStudentIds,
        statusMode
      });
      RollbookModel.parseSupabaseRecords(rows, this.state.attendanceOverrides);
      this._loadedBanQueries.add(modeCacheKey);
      if (ban !== 'all' && !statusMode.startsWith('audit_')) {
        this._loadedBanQueries.add(banAllCacheKey);
      }
      if (ban === 'all' && statusMode === 'all') {
        this.recordLoadedDateRange(fetchStart, fetchEnd);
      }
      this._queriedStatsKeys.add(queryKey);
      this.updateSaveIndicator('불러오기 완료 ✅', false);
      setTimeout(() => {
        const badge = document.getElementById('saveStatus');
        if (badge) badge.style.display = 'none';
      }, 1500);
    } catch (err) {
      this._statsLoadError = (err && err.message) ? err.message : '출결 기록 조회 실패';
    } finally {
      this._statsLoading = false;
      this._statsLoadingView = '';
      if (this.state.view === 'stats' || this.state.view === 'unexcused' || this.state.view === 'audit') {
        this.renderContent();
      }
    }
  }

  async ensureDateRangeLoaded(startDate, endDate, options = {}) {
    if (!startDate || !endDate) return;
    if (!options.force && this.isDateRangeLoaded(startDate, endDate)) return;
    try {
      this.updateSaveIndicator('출결기록 불러오는 중... ☁️', true);
      const rows = await SheetAPI.fetchAttendanceRecordsByRange(startDate, endDate);
      if (options.force || options.reconcile) {
        for (const [k, rec] of Array.from(this.state.attendanceOverrides.entries())) {
          if (rec && rec.date >= startDate && rec.date <= endDate) {
            this.state.attendanceOverrides.delete(k);
          }
        }
      }
      RollbookModel.parseSupabaseRecords(rows, this.state.attendanceOverrides);
      this.recordLoadedDateRange(startDate, endDate);
      this.updateSaveIndicator('불러오기 완료 ✅', false);
      setTimeout(() => {
        const badge = document.getElementById('saveStatus');
        if (badge) badge.style.display = 'none';
      }, 1500);
      if (!options.suppressRender) {
        this.renderContent();
      }
    } catch (err) {
      console.error('Failed to load date range records:', err);
      this.updateSaveIndicator('조회 실패 ⚠️ (권한/네트워크 확인)', false);
      if (options.throwOnError) throw err;
    }
  }

  ensureCurrentWeekLoaded() {
    const weekObj = (this.state.weeks || []).find(w => w.weekId === this.state.selectedWeekId) || (this.state.weeks || [])[0];
    if (weekObj && weekObj.days && weekObj.days.length > 0) {
      const s = weekObj.days[0].dateStr;
      const e = weekObj.days[weekObj.days.length - 1].dateStr;
      return this.ensureDateRangeLoaded(s, e);
    }
    return Promise.resolve();
  }

  async ensureAcademicYearRecordsLoaded(academicYear) {
    const y = Number(academicYear);
    if (!y || this.loadedAcademicYears.has(y)) return;
    const isLeap = ((y + 1) % 4 === 0 && ((y + 1) % 100 !== 0 || (y + 1) % 400 === 0));
    await this.ensureDateRangeLoaded(`${y}-03-01`, `${y + 1}-02-${isLeap ? '29' : '28'}`);
    this.loadedAcademicYears.add(y);
  }

  scheduleSaveToGas(recordOrRecords) {
    const list = Array.isArray(recordOrRecords) ? recordOrRecords : [recordOrRecords];
    this._saveQueue.push(...list);

    this.updateSaveIndicator('저장 중... ☁️', true);

    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      const rawQueue = [...this._saveQueue];
      this._saveQueue = [];

      // 동일 key 중복 변경 시 최신 항목만 전송
      const dedupMap = new Map();
      rawQueue.forEach(rec => {
        if (!rec) return;
        const k = String(rec.key || `${rec.date}_${rec.period}_${rec.studentId}`).trim();
        if (k) dedupMap.set(k, { ...rec, key: k });
      });
      const recordsToSend = Array.from(dedupMap.values());
      if (recordsToSend.length === 0) return;

      try {
        await SheetAPI.saveAttendanceRecords(recordsToSend);
        this.updateSaveIndicator('저장 완료 ✅', false);
        setTimeout(() => {
          const badge = document.getElementById('saveStatus');
          if (badge) badge.style.display = 'none';
        }, 3000);
      } catch (err) {
        console.error('Save to Supabase failed:', err);
        this._saveQueue.unshift(...recordsToSend);
        this.updateSaveIndicator('저장 실패 ⚠️ (다시 시도 필요)', false);
      }
    }, 600);
  }

  updateSaveIndicator(text, isSaving) {
    const badge = document.getElementById('saveStatus');
    const textEl = document.getElementById('saveStatusText');
    if (!badge || !textEl) return;

    badge.style.display = 'inline-flex';
    textEl.textContent = text;
    badge.className = `status-badge ${isSaving ? 'status-saving' : 'status-saved'}`;
  }

  renderWeekSelectorGroupHtml() {
    const { weeks, selectedAcademicYear, selectedSemester, selectedWeekId } = this.state;

    const academicYearOptions = [2026, 2027, 2028].map(y =>
      `<option value="${y}" ${y === selectedAcademicYear ? 'selected' : ''}>${y}학년도</option>`
    ).join('');

    const semesterOptions = ['1', '2'].map(s =>
      `<option value="${s}" ${s === String(selectedSemester) ? 'selected' : ''}>${s}학기</option>`
    ).join('');

    const semesterWeeks = weeks.filter(w => String(w.semester) === String(selectedSemester));
    const weekOptions = semesterWeeks.map(w =>
      `<option value="${w.weekId}" ${w.weekId === selectedWeekId ? 'selected' : ''}>${escapeHtml(w.label)}</option>`
    ).join('');

    const todayLabel = `${this.autoSemester}학기 ${this.autoWeek}주차`;

    return `
      <div class="control-group">
        <div class="week-select-container" style="flex-wrap: nowrap; gap: 6px;">
          <select id="academicYearSelect" class="styled-select" title="학년도 선택 (1·2학기 학사일정 기준)">${academicYearOptions}</select>
          <select id="semesterSelect" class="styled-select" title="학기 선택">${semesterOptions}</select>
          <select id="weekSelect" class="styled-select" title="주차 선택">${weekOptions}</select>
          <button type="button" id="resetTodayWeekBtn" class="pill-btn ${selectedWeekId === this.autoWeekId ? 'pill-today-active' : 'pill-today-jump'}" title="오늘에 해당하는 주차(${todayLabel})로 바로 이동">
            🎯 오늘 (${todayLabel})
          </button>
        </div>
      </div>
    `;
  }

  // ── Controls Rendering ──────────────────────────────────────────────────
  renderControls() {
    const container = document.getElementById('toolbarControls');
    if (!container) return;

    // Abort previous dynamic listeners
    if (this._dynamicAbort) this._dynamicAbort.abort();
    this._dynamicAbort = new AbortController();

    const { view, weeks, currentWeekNum, selectedDayIdx, selectedLunchYear, selectedLunchMonth } = this.state;
    let html = '';

    if (view === 'moving') {
      const weekSelectorHtml = this.renderWeekSelectorGroupHtml();

      // 2. Day selector
      const days = ['월', '화', '수', '목', '금'];
      const dayPills = `
        <button class="pill-btn ${selectedDayIdx === 'all' ? 'active' : ''}" data-day="all">한 주 전체(월~금)</button>
        ${days.map((d, idx) => `
          <button class="pill-btn ${selectedDayIdx === idx ? 'active' : ''}" data-day="${idx}">${d}요일</button>
        `).join('')}
      `;

      // 3. Room selector (학급/교실 드롭다운)
      const isCustomRoomMulti = this.state.selectedRooms.length > 1 && this.state.selectedRooms.length < this.allRooms.length;
      const currentRoomVal = (this.state.selectedRooms.length === 1 && this.allRooms.includes(this.state.selectedRooms[0]))
        ? this.state.selectedRooms[0]
        : (isCustomRoomMulti ? 'multi' : 'all');

      let roomOptions = '';
      if (isCustomRoomMulti) {
        roomOptions += `<option value="multi" disabled selected>선택된 학급 (${this.state.selectedRooms.length}개)</option>`;
      }
      roomOptions += `<option value="all" ${currentRoomVal === 'all' ? 'selected' : ''}>전체 학급 (3-1~3-12)</option>`;
      roomOptions += this.allRooms.map(r => {
        const banNum = r.replace('3-', '');
        return `<option value="${r}" ${currentRoomVal === r ? 'selected' : ''}>${r} (${banNum}반)</option>`;
      }).join('');

      const specialToggleHtml = `
        <div class="control-group toggle-group special-toggle-group">
          <label class="toggle-switch-label" for="specialStudentToggle" title="출석부 체크박스와 비고란에 특수학생 표시 여부를 전환합니다 (기본값: OFF)">
            <span class="toggle-title">특수학생 표시:</span>
            <span class="toggle-switch">
              <input type="checkbox" id="specialStudentToggle" class="toggle-input" ${this.state.showSpecialStudents ? 'checked' : ''} />
              <span class="toggle-slider"></span>
            </span>
            <span class="toggle-badge ${this.state.showSpecialStudents ? 'badge-on' : 'badge-off'}">
              ${this.state.showSpecialStudents ? 'ON' : 'OFF'}
            </span>
          </label>
        </div>
      `;

      html = `
        <div class="control-group">
          <select id="roomSelect" class="styled-select" title="학급/교실 선택">
            ${roomOptions}
          </select>
        </div>

        ${weekSelectorHtml}

        <div class="control-group">
          <div class="pill-group" id="dayPillGroup">${dayPills}</div>
        </div>

        ${specialToggleHtml}
      `;
    } else if (view === 'homeroom') {
      const weekSelectorHtml = this.renderWeekSelectorGroupHtml();

      // Ban selector (학급 드롭다운)
      const isCustomBanMulti = this.state.selectedBans.length > 1 && this.state.selectedBans.length < this.allBans.length;
      const currentBanVal = (this.state.selectedBans.length === 1 && this.allBans.includes(this.state.selectedBans[0]))
        ? String(this.state.selectedBans[0])
        : (isCustomBanMulti ? 'multi' : 'all');

      let banOptions = '';
      if (isCustomBanMulti) {
        banOptions += `<option value="multi" disabled selected>선택된 학급 (${this.state.selectedBans.length}개)</option>`;
      }
      banOptions += `<option value="all" ${currentBanVal === 'all' ? 'selected' : ''}>전체 학급 (1~11반)</option>`;
      banOptions += this.allBans.map(b =>
        `<option value="${b}" ${currentBanVal === String(b) ? 'selected' : ''}>${b}반</option>`
      ).join('');

      const specialToggleHtml = `
        <div class="control-group toggle-group special-toggle-group">
          <label class="toggle-switch-label" for="specialStudentToggle" title="출석부 체크박스와 비고란에 특수학생 표시 여부를 전환합니다 (기본값: OFF)">
            <span class="toggle-title">특수학생 표시:</span>
            <span class="toggle-switch">
              <input type="checkbox" id="specialStudentToggle" class="toggle-input" ${this.state.showSpecialStudents ? 'checked' : ''} />
              <span class="toggle-slider"></span>
            </span>
            <span class="toggle-badge ${this.state.showSpecialStudents ? 'badge-on' : 'badge-off'}">
              ${this.state.showSpecialStudents ? 'ON' : 'OFF'}
            </span>
          </label>
        </div>
      `;

      html = `
        <div class="control-group">
          <select id="banSelect" class="styled-select" title="학급 선택">
            ${banOptions}
          </select>
        </div>

        ${weekSelectorHtml}

        ${specialToggleHtml}
      `;
    } else if (view === 'lunch') {
      const monthOptions = LunchCalendarView.getAvailableMonths().map(m =>
        `<option value="${m.year}-${m.month}" ${m.year === selectedLunchYear && m.month === selectedLunchMonth ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
      ).join('');

      html = `
        <div class="control-group">
          <label class="control-label">월 선택:</label>
          <select id="monthSelect" class="styled-select">${monthOptions}</select>
        </div>
        <div class="control-hint">
          <span>※ A4 가로 1면에 월간 급식 인원 캘린더를 인쇄합니다.</span>
        </div>
      `;
    } else if (view === 'finder') {
      html = `
        <div class="control-hint">
          <span>※ 학생 또는 교사 이름을 검색하여 실시간 교실과 시간표를 조회합니다.</span>
        </div>
      `;
    } else if (view === 'today') {
      const specialToggleHtml = `
        <div class="control-group toggle-group special-toggle-group">
          <label class="toggle-switch-label" for="specialStudentToggle" title="출석부 체크박스와 비고란에 특수학생 표시 여부를 전환합니다 (기본값: OFF)">
            <span class="toggle-title">특수학생 표시:</span>
            <span class="toggle-switch">
              <input type="checkbox" id="specialStudentToggle" class="toggle-input" ${this.state.showSpecialStudents ? 'checked' : ''} />
              <span class="toggle-slider"></span>
            </span>
            <span class="toggle-badge ${this.state.showSpecialStudents ? 'badge-on' : 'badge-off'}">
              ${this.state.showSpecialStudents ? 'ON' : 'OFF'}
            </span>
          </label>
        </div>
      `;

      html = `
        <div class="control-hint">
          <span>※ 오늘 날짜(${this.todayInfo.display}) 기준 3학년 전체 교무실 출결 브리핑 및 학급별 현황판입니다.</span>
        </div>
        ${specialToggleHtml}
      `;
    } else if (view === 'stats' || view === 'unexcused' || view === 'audit') {
      const { statsAcademicYear, statsGrade, statsBan, statsStartDate, statsEndDate, auditMonth, auditTarget, allStudents } = this.state;
      const detectedGrades = Array.from(new Set((allStudents || []).map(st => RollbookModel.getStudentGrade(st)))).sort();
      const gradeList = detectedGrades.length > 0 ? detectedGrades : ['3'];

      const ayOptions = [2026, 2027, 2028].map(y =>
        `<option value="${y}" ${y === statsAcademicYear ? 'selected' : ''}>${y}학년도</option>`
      ).join('');
      const gradeOptions = `<option value="all" ${statsGrade === 'all' ? 'selected' : ''}>전체 학년</option>` +
        gradeList.map(g => `<option value="${g}" ${String(statsGrade) === String(g) ? 'selected' : ''}>${g}학년</option>`).join('');
      const banOptions = `<option value="all" ${statsBan === 'all' ? 'selected' : ''}>전체 학급</option>` +
        this.allBans.map(b => `<option value="${b}" ${String(statsBan) === String(b) ? 'selected' : ''}>${b}반</option>`).join('');

      let targetSelectHtml = '';
      let periodControlHtml = '';
      if (view === 'audit') {
        const auditTargets = [
          { val: 'missing_reason', label: '구분 있음 · 사유 누락 (체크됨·사유 공란)' },
          { val: 'pending_missing', label: "구분·사유 모두 미입력 ('미' 임시표시)" },
          { val: 'approved_review', label: '인(체험)·인(공결) 세부 분류 의심' },
          { val: 'full_day_non_absence', label: '조회~종례 전교시 결시 · 지각/조퇴/결과' },
          { val: 'withdrawn_after', label: '제적(자퇴·전출·유예)일 이후 출결 잔존' }
        ];
        const targetOptions = auditTargets.map(t =>
          `<option value="${t.val}" ${String(auditTarget || 'missing_reason') === t.val ? 'selected' : ''}>${t.label}</option>`
        ).join('');
        targetSelectHtml = `
          <div class="control-group">
            <label class="control-label">점검 항목:</label>
            <div class="week-select-container" style="flex-wrap: wrap; gap: 6px;">
              <select id="auditTargetSelect" class="styled-select" title="세부 점검 항목 선택" style="min-width: 245px; font-weight: 700;">${targetOptions}</select>
            </div>
          </div>
        `;

        const auditMonthItems = [];
        for (let m = 3; m <= 12; m++) {
          auditMonthItems.push({ val: `${statsAcademicYear}-${String(m).padStart(2, '0')}`, label: `${statsAcademicYear}년 ${m}월` });
        }
        for (let m = 1; m <= 2; m++) {
          auditMonthItems.push({ val: `${statsAcademicYear + 1}-${String(m).padStart(2, '0')}`, label: `${statsAcademicYear + 1}년 ${m}월` });
        }
        const monthOptions = `<option value="all" ${String(auditMonth || 'all') === 'all' ? 'selected' : ''}>전체 월</option>` +
          auditMonthItems.map(item => `<option value="${item.val}" ${String(auditMonth) === item.val ? 'selected' : ''}>${item.label}</option>`).join('');
        periodControlHtml = `
          <div class="control-group">
            <label class="control-label">조회 월:</label>
            <div class="week-select-container" style="flex-wrap: wrap; gap: 6px;">
              <select id="auditMonthSelect" class="styled-select" title="조회 월 선택">${monthOptions}</select>
            </div>
          </div>
        `;
      } else {
        periodControlHtml = `
          <div class="control-group">
            <label class="control-label">조회 기간:</label>
            <div class="week-select-container" style="flex-wrap: wrap; gap: 6px;">
              <input type="date" id="statsStartDateInput" class="styled-input" value="${escapeHtml(statsStartDate)}" style="width: auto; font-size: 12px; padding: 4px 8px;" />
              <span style="color:#64748b; font-weight:700;">~</span>
              <input type="date" id="statsEndDateInput" class="styled-input" value="${escapeHtml(statsEndDate)}" style="width: auto; font-size: 12px; padding: 4px 8px;" />
            </div>
          </div>
        `;
      }

      html = `
        ${targetSelectHtml}
        <div class="control-group">
          <label class="control-label">대상 선택:</label>
          <div class="week-select-container" style="flex-wrap: wrap; gap: 6px;">
            <select id="statsAcademicYearSelect" class="styled-select" title="학년도 선택">${ayOptions}</select>
            <select id="statsGradeSelect" class="styled-select" title="학년 선택">${gradeOptions}</select>
            <select id="statsBanSelect" class="styled-select" title="학급 선택">${banOptions}</select>
            <button type="button" id="statsSearchBtn" class="btn btn-primary" style="padding: 6px 14px; font-size: 12.5px; font-weight: 700;">🔍 조회</button>
          </div>
        </div>
        ${periodControlHtml}
      `;
    }

    container.innerHTML = html;
    this.attachDynamicControlEvents();
  }

  attachDynamicControlEvents() {
    const signal = this._dynamicAbort.signal;

    // Academic Year select
    const academicYearSelect = document.getElementById('academicYearSelect');
    if (academicYearSelect) {
      academicYearSelect.addEventListener('change', (e) => {
        const ay = parseInt(e.target.value, 10);
        this.state.selectedAcademicYear = ay;
        this.state.weeks = RollbookModel.getAcademicWeeksForYear(ay, this.state.holidaysMap, this.state.calendarEvents);
        const firstWeek = this.state.weeks.find(w => String(w.semester) === String(this.state.selectedSemester))
          || this.state.weeks[0];
        if (firstWeek) {
          this.state.selectedSemester = firstWeek.semester;
          this.state.selectedWeekId = firstWeek.weekId;
          this.state.currentWeekNum = firstWeek.weekNum;
        }
        this.pushHashState();
        this.renderControls();
        this.renderContent();
        this.ensureCurrentWeekLoaded();
      }, { signal });
    }

    // Semester select
    const semesterSelect = document.getElementById('semesterSelect');
    if (semesterSelect) {
      semesterSelect.addEventListener('change', (e) => {
        const sem = String(e.target.value);
        this.state.selectedSemester = sem;
        const firstWeek = this.state.weeks.find(w => String(w.semester) === sem) || this.state.weeks[0];
        if (firstWeek) {
          this.state.selectedWeekId = firstWeek.weekId;
          this.state.currentWeekNum = firstWeek.weekNum;
        }
        this.pushHashState();
        this.renderControls();
        this.renderContent();
        this.ensureCurrentWeekLoaded();
      }, { signal });
    }

    // Week select
    const weekSelect = document.getElementById('weekSelect');
    if (weekSelect) {
      weekSelect.addEventListener('change', (e) => {
        const wid = e.target.value;
        const matched = this.state.weeks.find(w => w.weekId === wid);
        if (matched) {
          this.state.selectedWeekId = matched.weekId;
          this.state.selectedSemester = matched.semester;
          this.state.currentWeekNum = matched.weekNum;
        }
        this.pushHashState();
        this.renderControls();
        this.renderContent();
        this.ensureCurrentWeekLoaded();
      }, { signal });
    }

    // Jump to today's week button
    const resetTodayBtn = document.getElementById('resetTodayWeekBtn');
    if (resetTodayBtn) {
      resetTodayBtn.addEventListener('click', () => {
        this.state.selectedAcademicYear = this.autoAcademicYear;
        this.state.weeks = RollbookModel.getAcademicWeeksForYear(this.autoAcademicYear, this.state.holidaysMap, this.state.calendarEvents);
        this.state.selectedSemester = this.autoSemester;
        this.state.selectedWeekId = this.autoWeekId;
        this.state.currentWeekNum = typeof this.autoWeek === 'object' ? (this.autoWeek?.weekNum || 1) : (this.autoWeek || 1);
        this.pushHashState();
        this.renderControls();
        this.renderContent();
        this.ensureCurrentWeekLoaded();
      }, { signal });
    }

    // Day pills
    const dayPillGroup = document.getElementById('dayPillGroup');
    if (dayPillGroup) {
      dayPillGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        const d = btn.dataset.day;
        this.state.selectedDayIdx = (d === 'all') ? 'all' : parseInt(d, 10);
        this.pushHashState();
        this.renderControls();
        this.renderContent();
      }, { signal });
    }

    // Room select (이동수업 학급 드롭다운)
    const roomSelect = document.getElementById('roomSelect');
    if (roomSelect) {
      roomSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        this.state.selectedRooms = (val === 'all') ? [...this.allRooms] : [val];
        this.pushHashState();
        this.renderControls();
        this.renderContent();
      }, { signal });
    }

    // Ban select (원적학급 학급 드롭다운)
    const banSelect = document.getElementById('banSelect');
    if (banSelect) {
      banSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        this.state.selectedBans = (val === 'all') ? [...this.allBans] : [parseInt(val, 10)];
        this.pushHashState();
        this.renderControls();
        this.renderContent();
      }, { signal });
    }

    // Special student toggle
    const specialToggle = document.getElementById('specialStudentToggle');
    if (specialToggle) {
      specialToggle.addEventListener('change', (e) => {
        this.state.showSpecialStudents = e.target.checked;
        this.pushHashState();
        this.renderControls();
        this.renderContent();
      }, { signal });
    }

    // Month select
    const monthSelect = document.getElementById('monthSelect');
    if (monthSelect) {
      monthSelect.addEventListener('change', (e) => {
        const [y, m] = e.target.value.split('-').map(Number);
        this.state.selectedLunchYear = y;
        this.state.selectedLunchMonth = m;
        this.pushHashState();
        this.renderContent();
      }, { signal });
    }

    // Attendance Stats controls
    document.getElementById('statsAcademicYearSelect')?.addEventListener('change', (e) => {
      const ay = parseInt(e.target.value, 10) || this.autoAcademicYear;
      this.state.statsAcademicYear = ay;
      this.state.statsStartDate = `${ay}-03-01`;
      const isLeap = ((ay + 1) % 4 === 0 && ((ay + 1) % 100 !== 0 || (ay + 1) % 400 === 0));
      this.state.statsEndDate = `${ay + 1}-02-${isLeap ? '29' : '28'}`;
      this.state.auditMonth = 'all';
      this.renderControls();
      this.renderContent();
    }, { signal });

    document.getElementById('statsGradeSelect')?.addEventListener('change', (e) => {
      this.state.statsGrade = e.target.value;
      this.renderContent();
    }, { signal });

    document.getElementById('statsBanSelect')?.addEventListener('change', (e) => {
      this.state.statsBan = e.target.value;
      this.renderContent();
    }, { signal });

    document.getElementById('auditTargetSelect')?.addEventListener('change', (e) => {
      this.state.auditTarget = e.target.value || 'missing_reason';
      this.renderContent();
    }, { signal });

    document.getElementById('auditMonthSelect')?.addEventListener('change', (e) => {
      this.state.auditMonth = e.target.value || 'all';
      this.renderContent();
    }, { signal });

    document.getElementById('statsStartDateInput')?.addEventListener('change', (e) => {
      if (!e.target.value) return;
      this.state.statsStartDate = e.target.value;
      if (this.state.statsStartDate > this.state.statsEndDate) {
        this.state.statsEndDate = this.state.statsStartDate;
      }
      this.renderControls();
      this.renderContent();
    }, { signal });

    document.getElementById('statsEndDateInput')?.addEventListener('change', (e) => {
      if (!e.target.value) return;
      this.state.statsEndDate = e.target.value;
      if (this.state.statsEndDate < this.state.statsStartDate) {
        this.state.statsStartDate = this.state.statsEndDate;
      }
      this.renderControls();
      this.renderContent();
    }, { signal });

    document.getElementById('statsSearchBtn')?.addEventListener('click', () => {
      this.runStatsQuery();
    }, { signal });
  }

  renderContent() {
    const container = document.getElementById('appOutput') || document.getElementById('contentContainer');
    if (!container) return;

    const { view, allStudents, holidaysMap, weeks, selectedWeekId, selectedDayIdx, selectedRooms, selectedBans, selectedLunchYear, selectedLunchMonth, finderQuery, showSpecialStudents } = this.state;
    const weekObj = weeks.find(w => w.weekId === selectedWeekId) || weeks[0];

    let html = '';

    if (view === 'moving') {
      // Determine days to render
      let targetDays = weekObj.days;
      if (selectedDayIdx !== 'all') {
        targetDays = [weekObj.days[selectedDayIdx]];
      }

      html = MovingRollbookView.render(allStudents, holidaysMap, selectedRooms, targetDays, {
        showSpecialStudents,
        overridesMap: this.state.attendanceOverrides,
        registryMap: this.state.registryMap,
        homeroomTeachers: this.state.homeroomTeachers
      });
    } else if (view === 'homeroom') {
      html = HomeroomRollbookView.render(allStudents, holidaysMap, selectedBans, weekObj, {
        showSpecialStudents,
        overridesMap: this.state.attendanceOverrides
      });
    } else if (view === 'lunch') {
      html = LunchCalendarView.render(allStudents, holidaysMap, selectedLunchYear, selectedLunchMonth);
    } else if (view === 'finder') {
      html = StudentFinderView.render(allStudents, finderQuery);
    } else if (view === 'today') {
      html = TodayDashboardView.render(allStudents, holidaysMap, this.state.attendanceOverrides, this.todayInfo, {
        showSpecialStudents
      });
    } else if (view === 'absence') {
      html = AbsenceRegistryView.render(this.state.absenceRegistryRecords || [], this.state.absenceFilters || {});
    } else if (view === 'stats') {
      const hasQueried = this.isCurrentStatsQueried();
      const isStatsLoading = !!(this._statsLoading && this._statsLoadingView === 'stats');
      this._latestStatsResult = (hasQueried || isStatsLoading)
        ? RollbookModel.calculateExperienceLearningStats(
            allStudents,
            holidaysMap,
            this.state.attendanceOverrides,
            null,
            {
              grade: this.state.statsGrade,
              ban: this.state.statsBan,
              startDate: this.state.statsStartDate,
              endDate: this.state.statsEndDate,
              limitDays: this.state.experienceLimitDays,
              todayStr: this.todayInfo.dateStr,
              includeWithdrawn: this.state.statsIncludeWithdrawn
            }
          )
        : {
            limitDays: this.state.experienceLimitDays || 20,
            academicYear: this.state.statsAcademicYear || this.autoAcademicYear,
            yearStart: `${this.state.statsAcademicYear || this.autoAcademicYear}-03-01`,
            yearEnd: `${(this.state.statsAcademicYear || this.autoAcademicYear) + 1}-02-28`,
            isPartialPeriod: false,
            startDate: this.state.statsStartDate,
            endDate: this.state.statsEndDate,
            includeWithdrawn: !!this.state.statsIncludeWithdrawn,
            summary: { totalStudentsCount: 0, currentEnrolledCount: 0, withdrawnCount: 0, totalWithWithdrawnCount: 0, overLimitCount: 0, nearLimitCount: 0, applicantCount: 0 },
            rows: []
          };
      html = AttendanceStatsView.render(this._latestStatsResult, {
        ban: this.state.statsBan,
        subTab: this.state.statsSubTab,
        statusFilter: this.state.statsStatusFilter,
        expandedStudentIds: this.state.expandedStatsStudentIds,
        isLoading: isStatsLoading,
        loadError: this._statsLoadError || '',
        hasQueried
      });
    } else if (view === 'unexcused') {
      const hasQueried = this.isCurrentStatsQueried();
      const isUnexcusedLoading = !!(this._statsLoading && this._statsLoadingView === 'unexcused');
      this._latestUnexcusedResult = (hasQueried || isUnexcusedLoading)
        ? RollbookModel.calculateUnexcusedAbsenceStats(
            allStudents,
            holidaysMap,
            this.state.attendanceOverrides,
            {
              grade: this.state.statsGrade,
              ban: this.state.statsBan,
              startDate: this.state.statsStartDate,
              endDate: this.state.statsEndDate,
              academicDays: this.state.academicDays,
              todayStr: this.todayInfo.dateStr,
              includeWithdrawn: this.state.statsIncludeWithdrawn
            }
          )
        : {
            academicYear: this.state.statsAcademicYear || this.autoAcademicYear,
            yearStart: `${this.state.statsAcademicYear || this.autoAcademicYear}-03-01`,
            yearEnd: `${(this.state.statsAcademicYear || this.autoAcademicYear) + 1}-02-28`,
            isPartialPeriod: false,
            startDate: this.state.statsStartDate,
            endDate: this.state.statsEndDate,
            academicDays: this.state.academicDays || 190,
            allowedDays: Math.floor((this.state.academicDays || 190) / 3),
            retentionDays: Math.floor((this.state.academicDays || 190) / 3) + 1,
            includeWithdrawn: !!this.state.statsIncludeWithdrawn,
            summary: { totalStudentsCount: 0, currentEnrolledCount: 0, withdrawnCount: 0, totalWithWithdrawnCount: 0, hasAbsenceCount: 0, retentionCount: 0, nearCount: 0, totalAbsenceDaysSum: 0, loadedOverridesInPeriod: 0 },
            rows: []
          };
      html = AttendanceStatsView.renderUnexcused(this._latestUnexcusedResult, {
        ban: this.state.statsBan,
        statusFilter: this.state.unexcusedStatusFilter,
        expandedStudentIds: this.state.expandedUnexcusedStudentIds,
        isLoading: isUnexcusedLoading,
        loadError: this._statsLoadError || '',
        hasQueried
      });
    } else if (view === 'audit') {
      const hasQueried = this.isCurrentStatsQueried();
      const isAuditLoading = !!(this._statsLoading && this._statsLoadingView === 'audit');
      const { startDate, endDate, month } = this.getAuditDateRange();
      this._latestAuditResult = (hasQueried || isAuditLoading)
        ? RollbookModel.calculateAttendanceAuditErrors(
            allStudents,
            holidaysMap,
            this.state.attendanceOverrides,
            this.state.registryMap,
            {
              target: this.state.auditTarget || 'missing_reason',
              grade: this.state.statsGrade,
              ban: this.state.statsBan,
              startDate,
              endDate,
              month,
              todayStr: this.todayInfo.dateStr,
              includeWithdrawn: this.state.statsIncludeWithdrawn
            }
          )
        : {
            target: this.state.auditTarget || 'missing_reason',
            startDate,
            endDate,
            monthFilter: month,
            todayStr: this.todayInfo.dateStr,
            includeWithdrawn: !!this.state.statsIncludeWithdrawn,
            summary: { totalErrors: 0, affectedStudentCount: 0, currentEnrolledCount: 0, withdrawnCount: 0, totalWithWithdrawnCount: 0, loadedOverridesInPeriod: 0 },
            rows: []
          };
      html = AttendanceStatsView.renderAudit(this._latestAuditResult, {
        ban: this.state.statsBan,
        isLoading: isAuditLoading,
        loadError: this._statsLoadError || '',
        hasQueried
      });
    }

    container.innerHTML = html;
    this.applyAbsenceReportBadges();

    // Attach student finder input event
    if (view === 'finder') {
      const searchInput = document.getElementById('finderSearchInput');
      if (searchInput) {
        searchInput.focus();
        searchInput.selectionStart = searchInput.selectionEnd = searchInput.value.length;
        searchInput.addEventListener('input', (e) => {
          this.state.finderQuery = e.target.value;
          this.renderContent();
        });
      }
    } else if (view === 'absence') {
      this.setupAbsenceRegistryEvents();
    } else if (view === 'stats' || view === 'unexcused' || view === 'audit') {
      this.setupAttendanceStatsEvents();
    }
  }

  setupAttendanceStatsEvents() {
    const container = document.getElementById('appOutput') || document.getElementById('contentContainer');
    if (!container) return;
    const view = this.state.view;
    const isUnexcused = view === 'unexcused';
    const isAudit = view === 'audit';
    const filterKey = isAudit ? 'auditErrorTypeFilter' : (isUnexcused ? 'unexcusedStatusFilter' : 'statsStatusFilter');
    const expandedSet = isUnexcused ? this.state.expandedUnexcusedStudentIds : this.state.expandedStatsStudentIds;
    const activeResult = isAudit ? this._latestAuditResult : (isUnexcused ? this._latestUnexcusedResult : this._latestStatsResult);

    container.querySelectorAll('[data-stats-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.statsFilter || 'all';
        this.state[filterKey] = (nextFilter === 'over' && this.state[filterKey] === 'over' && btn.classList.contains('stats-over-filter-btn'))
          ? 'all'
          : nextFilter;
        this.renderContent();
      });
    });

    container.querySelectorAll('tr[data-action="toggle-stats-detail"]').forEach(row => {
      row.addEventListener('click', () => {
        const stId = row.dataset.studentId;
        if (!stId) return;
        const statsRow = (activeResult?.rows || []).find(r => r.studentId === stId);
        if (!statsRow || statsRow.details.length === 0) return;
        if (expandedSet.has(stId)) {
          expandedSet.delete(stId);
        } else {
          expandedSet.add(stId);
        }
        this.renderContent();
      });
    });

    container.querySelectorAll('[data-action="audit-edit-reason"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openDailyReasonModal({
          studentId: btn.dataset.studentId,
          ban: btn.dataset.ban,
          num: btn.dataset.num,
          name: btn.dataset.name,
          date: btn.dataset.date,
          reason: btn.dataset.reason || ''
        });
      });
    });

    container.querySelectorAll('[data-action="audit-goto-homeroom"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetBan = parseInt(btn.dataset.ban, 10);
        const targetDate = String(btn.dataset.date || '').trim();
        if (!isNaN(targetBan)) {
          this.state.selectedBans = [targetBan];
        }
        if (targetDate) {
          const ay = RollbookModel.getAcademicYearFromDate(targetDate);
          if (ay && ay !== this.state.selectedAcademicYear) {
            this.state.selectedAcademicYear = ay;
            this.state.weeks = RollbookModel.getAcademicWeeksForYear(ay, this.state.holidaysMap, this.state.calendarEvents);
          }
          const matchedWeek = (this.state.weeks || []).find(w =>
            Array.isArray(w.days) && w.days.some(d => d.dateStr === targetDate)
          );
          if (matchedWeek) {
            this.state.selectedSemester = matchedWeek.semester;
            this.state.selectedWeekId = matchedWeek.weekId;
            this.state.currentWeekNum = matchedWeek.weekNum;
          }
        }
        this.switchView('homeroom');
      });
    });

    document.getElementById('statsIncludeWithdrawnChk')?.addEventListener('change', (e) => {
      this.state.statsIncludeWithdrawn = !!e.target.checked;
      this.renderContent();
    });

    document.getElementById('retryStatsLoadBtn')?.addEventListener('click', () => {
      this.runStatsQuery();
    });

    document.getElementById('exportStatsCsvBtn')?.addEventListener('click', () => {
      if (!activeResult) return;
      const csv = isAudit
        ? AttendanceStatsView.toAuditCsv(activeResult)
        : (isUnexcused ? AttendanceStatsView.toUnexcusedCsv(activeResult) : AttendanceStatsView.toCsv(activeResult));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = isAudit
        ? `출결기록_점검사항_${activeResult.startDate}_${activeResult.endDate}.csv`
        : (isUnexcused
            ? `결석유급관리_${this.state.statsStartDate}_${this.state.statsEndDate}.csv`
            : `교외체험학습_통계_${this.state.statsStartDate}_${this.state.statsEndDate}.csv`);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  showLoading(show) {
    const el = document.getElementById('loadingOverlay');
    if (el) {
      el.style.display = show ? 'flex' : 'none';
    }
  }

  findSubmittedReport(studentIdOrStudent, dateStr) {
    if (!this.state.submittedReports || !Array.isArray(this.state.submittedReports)) return null;
    let ban, num, name;
    if (typeof studentIdOrStudent === 'object' && studentIdOrStudent !== null) {
      ban = Number(studentIdOrStudent.ban);
      num = Number(studentIdOrStudent.num);
      name = (studentIdOrStudent.name || '').trim();
    } else {
      const st = this.state.allStudents ? this.state.allStudents.find(s => s.studentId === studentIdOrStudent) : null;
      if (st) {
        ban = Number(st.ban);
        num = Number(st.num);
        name = (st.name || '').trim();
      }
    }

    return this.state.submittedReports.find(r => {
      const matchStudent = (ban && num && Number(r.classNum) === ban && Number(r.studentNum) === num) ||
                            (name && r.name && r.name.trim() === name);
      if (!matchStudent) return false;
      const start = r.startDate || '';
      const end = r.endDate || start;
      if (!start) return false;
      return dateStr >= start && dateStr <= end;
    }) || null;
  }

  applyAbsenceReportBadges() {
    if (!this.state.submittedReports || this.state.submittedReports.length === 0) return;
    const cells = document.querySelectorAll('.interactive-cell');
    cells.forEach(cell => {
      const studentId = cell.dataset.studentId;
      const date = cell.dataset.date;
      if (!studentId || !date) return;
      const report = this.findSubmittedReport(studentId, date);
      if (report) {
        cell.classList.add('has-absence-report');
        const reasonStr = report.reason ? ` (${report.reason})` : '';
        const curTitle = cell.title || '';
        if (!curTitle.includes('결석계')) {
          cell.title = (curTitle ? `${curTitle} | ` : '') + `📄 결석계 접수: ${report.cat}(${report.type})${reasonStr}`;
        }
      }
    });
  }

  setupAbsenceRegistryEvents() {
    const chkAll = document.getElementById('chkSelectAllAbsence');
    if (chkAll) {
      chkAll.addEventListener('change', (e) => {
        document.querySelectorAll('.chk-absence-row').forEach(c => {
          c.checked = e.target.checked;
        });
      });
    }

    const mSel = document.getElementById('registryMonthSelect');
    if (mSel) {
      mSel.addEventListener('change', (e) => {
        this.state.absenceFilters.month = e.target.value;
        this.renderContent();
      });
    }

    const bSel = document.getElementById('registryBanSelect');
    if (bSel) {
      bSel.addEventListener('change', (e) => {
        this.state.absenceFilters.ban = e.target.value;
        this.renderContent();
      });
    }

    const pSel = document.getElementById('registryPrintStatusSelect');
    if (pSel) {
      pSel.addEventListener('change', (e) => {
        this.state.absenceFilters.printStatus = e.target.value;
        this.renderContent();
      });
    }

    const nameInput = document.getElementById('registryNameInput');
    const btnSearch = document.getElementById('btnRegistrySearch');
    const doSearch = () => {
      if (nameInput) {
        this.state.absenceFilters.name = nameInput.value.trim();
        this.renderContent();
      }
    };
    if (btnSearch) btnSearch.addEventListener('click', doSearch);
    if (nameInput) {
      nameInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') doSearch();
      });
    }

    const btnRefresh = document.getElementById('btnRefreshAbsenceRegistry');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        this.loadAbsenceRegistryData();
      });
    }

    const btnBulk = document.getElementById('btnBulkPrintAbsence');
    if (btnBulk) {
      btnBulk.addEventListener('click', () => {
        const checkedBoxes = Array.from(document.querySelectorAll('.chk-absence-row:checked'));
        if (checkedBoxes.length === 0) {
          alert('인쇄할 결석계 항목을 1건 이상 체크해 주세요.');
          return;
        }
        const selectedNos = checkedBoxes.map(c => c.dataset.no);
        const selectedRecords = (this.state.absenceRegistryRecords || []).filter(r => selectedNos.includes(String(r.no)));
        this.printAbsenceRecords(selectedRecords);
      });
    }

    document.querySelectorAll('.btn-print-single').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const no = e.target.dataset.no;
        const record = (this.state.absenceRegistryRecords || []).find(r => String(r.no) === String(no));
        if (record) {
          this.printAbsenceRecords([record]);
        }
      });
    });
  }

  async loadAbsenceRegistryData() {
    this.showLoading(true);
    try {
      const csv = await SheetAPI.fetchSheetByName('대장');
      this.state.absenceRegistryRecords = AbsenceRegistryView.parseRegistryCsv(csv);
      this.state.registryMap = RollbookModel.parseRegistryData(this.state.absenceRegistryRecords, this.state.allStudents);
      if (this.state.view === 'absence' || this.state.view === 'homeroom' || this.state.view === 'moving') {
        this.renderContent();
      }
      if (this.state.view === 'absence') {
        this.renderContent();
      }
    } catch (e) {
      console.warn('대장 시트 실시간 조회 실패:', e);
    } finally {
      this.showLoading(false);
    }
  }

  printAbsenceRecords(records) {
    if (!records || records.length === 0) {
      alert('인쇄할 항목이 없습니다.');
      return;
    }

    const printSection = document.getElementById('absencePrintSection');
    if (!printSection) return;

    const parseDate = (dStr) => {
      if (!dStr) return { y: '', m: '', d: '' };
      const parts = String(dStr).split('-');
      if (parts.length >= 3) {
        return { y: parts[0], m: String(parseInt(parts[1], 10)), d: String(parseInt(parts[2], 10)) };
      }
      return { y: '', m: '', d: '' };
    };

    let html = '';
    records.forEach(r => {
      const sDate = parseDate(r.startDate);
      const eDate = parseDate(r.endDate);
      const wDate = parseDate(r.writeDate || new Date().toISOString().substring(0, 10));

      const isGyeol = r.cat === '결석';
      const isJi = r.cat === '지각';
      const isJo = r.cat === '조퇴';
      const isGwa = r.cat === '결과';

      const isDisease = r.type === '질병';
      const isPeriod = r.type === '생리통' || (r.subType && r.subType.includes('생리'));
      const isRecognized = r.type === '출석인정';
      const isOther = r.type === '기타';

      const sPeriodStr = r.startPeriod ? `${r.startPeriod}교시` : '';
      const ePeriodStr = r.endPeriod ? `${r.endPeriod}교시` : '';

      let periodFullText = '';
      if (sDate.y && eDate.y) {
        if (r.startDate === r.endDate) {
          const pStr = (sPeriodStr && ePeriodStr)
            ? `${sPeriodStr} ~ ${ePeriodStr}`
            : (sPeriodStr || ePeriodStr || '');
          periodFullText = `${sDate.y}년 ${sDate.m}월 ${sDate.d}일 ${pStr ? pStr + ' ' : ''}( ${r.totalDays || '1일간'} )`;
        } else {
          const pStr = (r.cat !== '결석' && sPeriodStr && ePeriodStr) ? ` ${sPeriodStr} ~ ${ePeriodStr}` : '';
          periodFullText = `${sDate.y}년 ${sDate.m}월 ${sDate.d}일 ~ ${eDate.y}년 ${eDate.m}월 ${eDate.d}일${pStr} ( ${r.totalDays || '1일간'} )`;
        }
      } else {
        periodFullText = `${r.startDate || ''} ~ ${r.endDate || ''} ( ${r.totalDays || '1일간'} )`;
      }

      html += `
        <div class="absence-sheet-page" style="width: 100%; max-width: 190mm; margin: 0 auto 20px auto; padding: 8mm 10mm; box-sizing: border-box; font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; color: #000; line-height: 1.35; background: #fff; page-break-after: always;">
          <!-- 1. 상단 제목 -->
          <div style="text-align: center; margin-bottom: 12px;">
            <h1 style="font-size: 18pt; font-weight: bold; letter-spacing: 2px; margin: 0; display: inline-block; border-bottom: 2px solid #000; padding-bottom: 2px;">
              ( ${isGyeol ? '∨ 결석' : '결석'} / ${isJi ? '∨ 지각' : '지각'} / ${isJo ? '∨ 조퇴' : '조퇴'} / ${isGwa ? '∨ 결과' : '결과'} ) 신고서
            </h1>
          </div>

          <!-- 2. 구분 및 인적사항 박스 -->
          <div style="border: 1.5px solid #000; display: flex; margin-bottom: 10px;">
            <div style="flex: 1.3; padding: 6px 10px; border-right: 1.5px solid #000; font-size: 10pt;">
              <div style="font-weight: bold; margin-bottom: 4px; font-size: 9.5pt;">해당란에 ∨표시</div>
              <div style="display: flex; flex-direction: column; gap: 3px;">
                <div>${isDisease ? '☑' : '☐'} 질병</div>
                <div>${(isRecognized || isPeriod) ? '☑' : '☐'} 출석인정(생리통, 경조사, 전염병 등)</div>
                <div>${isOther ? '☑' : '☐'} 기타</div>
              </div>
            </div>
            <div style="flex: 1; padding: 8px 12px; display: flex; flex-direction: column; justify-content: center; font-size: 11pt;">
              <div style="margin-bottom: 6px;"><strong>${r.grade || '3'}</strong> 학년 &nbsp; <strong>${r.ban || r.class || ''}</strong> 반 &nbsp; <strong>${r.num || r.number || ''}</strong> 번</div>
              <div>성명 : <strong style="font-size: 12pt;">${r.name || ''}</strong></div>
            </div>
          </div>

          <!-- 3. 신고 본문 -->
          <div style="font-size: 10.5pt; text-align: justify; margin-bottom: 10px; line-height: 1.5;">
            본인은 포곡고 학업성적관리규정 24조 및 25조에 의거 &nbsp;
            ( ${isGyeol ? '<strong>[∨]결석</strong>' : '[ ]결석'} / ${isJi ? '<strong>[∨]지각</strong>' : '[ ]지각'} / ${isJo ? '<strong>[∨]조퇴</strong>' : '[ ]조퇴'} / ${isGwa ? '<strong>[∨]결과</strong>' : '[ ]결과'} )
            하였기에 보호자 연서로 신고합니다.
          </div>

          <!-- 4. 기간 및 사유 -->
          <div style="border: 1px solid #000; padding: 8px 12px; margin-bottom: 10px; font-size: 10pt;">
            <div style="margin-bottom: 6px; display: flex;">
              <span style="font-weight: bold; width: 65px;">1. 기 간 :</span>
              <span>${periodFullText}</span>
            </div>
            <div style="display: flex;">
              <span style="font-weight: bold; width: 65px;">2. 사 유 :</span>
              <span style="flex: 1; min-height: 28px;">${r.reason || ''} ${r.subType ? '(' + r.subType + ')' : ''}</span>
            </div>
          </div>

          <!-- 5. 신고 일자 및 서명 -->
          <div style="text-align: center; margin: 10px 0; font-size: 11pt;">
            ${wDate.y}년 &nbsp; ${wDate.m}월 &nbsp; ${wDate.d}일
          </div>

          <div style="display: flex; justify-content: flex-end; margin-bottom: 10px; font-size: 10.5pt; padding-right: 15px;">
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <div style="display: flex; align-items: center; justify-content: flex-end; gap: 8px;">
                <span>학 &nbsp; 생 : <strong>${r.name || ''}</strong></span>
                <span style="display: inline-block; width: 70px; height: 32px; text-align: center; vertical-align: middle;">
                  ${r.studentSigUrl ? `<img src="${r.studentSigUrl}" style="max-height: 32px; max-width: 65px;">` : '(인)'}
                </span>
              </div>
              <div style="display: flex; align-items: center; justify-content: flex-end; gap: 8px;">
                <span>보호자 : <strong>${r.parentName || '학부모'}</strong></span>
                <span style="display: inline-block; width: 70px; height: 32px; text-align: center; vertical-align: middle;">
                  ${r.parentSigUrl ? `<img src="${r.parentSigUrl}" style="max-height: 32px; max-width: 65px;">` : '(인)'}
                </span>
              </div>
            </div>
          </div>

          <div style="text-align: center; font-size: 14pt; font-weight: bold; letter-spacing: 4px; margin-bottom: 12px;">
            포 곡 고 등 학 교 장 &nbsp; 귀 하
          </div>

          <!-- 절취선 / 구분선 -->
          <div style="border-top: 1.5px dashed #444; margin: 10px 0 8px 0; position: relative; text-align: center;">
            <span style="position: absolute; top: -9px; background: #fff; padding: 0 10px; font-size: 8.5pt; color: #555;">위 신고 내용이 사실과 틀림없음을 확인함.</span>
          </div>

          <!-- 6. 하단 내용 확인 및 결재 영역 -->
          <div style="border: 1.5px solid #000; padding: 8px 10px; font-size: 9pt;">
            <div style="text-align: center; font-size: 12pt; font-weight: bold; letter-spacing: 6px; margin-bottom: 6px;">
              내 &nbsp; 용 &nbsp; 확 &nbsp; 인
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; border-bottom: 1px dotted #999; padding-bottom: 4px;">
              <div><strong>확 인 일 :</strong> &nbsp; ${wDate.y}년 &nbsp; ${wDate.m}월 &nbsp; ${wDate.d}일</div>
              <div>
                <strong>확인방법 :</strong> &nbsp;
                ☐ 가정방문 &nbsp; ☑ 전화연락 &nbsp; ☐ 학부모내교 &nbsp; ☐ 기타 ( &nbsp; )
              </div>
            </div>

            <div style="margin-bottom: 6px; border-bottom: 1px dotted #999; padding-bottom: 4px;">
              <strong>확인내용 :</strong> &nbsp; <span style="color: #444;">학부모 유선 통화 및 학생 건강 상태 확인 완료</span>
            </div>

            <div style="margin-bottom: 6px;">
              <div style="font-weight: bold; margin-bottom: 3px;">첨 &nbsp; 부 :</div>
              <table style="width: 100%; border-collapse: collapse; font-size: 8.2pt;" border="1" bordercolor="#ccc">
                <tr>
                  <td style="width: 18%; font-weight: bold; background: #f8f9fa; padding: 3px 5px;">1. 질병</td>
                  <td style="padding: 3px 5px;">
                    ${isDisease ? '☑' : '☐'} 의사진단서, 소견서, 진료확인서, 처방전, 약봉투(병명, 진료 기간 등이 기록된 증빙서류)<br>
                    ☐ 담임교사 확인서 &nbsp; | &nbsp; ☐ 학부모 의견서 (※ 2일 이내 질병 근태)
                  </td>
                </tr>
                <tr>
                  <td style="font-weight: bold; background: #f8f9fa; padding: 3px 5px;">2. 생리통</td>
                  <td style="padding: 3px 5px;">
                    ${isPeriod ? '☑' : '☐'} 의사진단서, 소견서, 진료확인서 (※ 시험 기간 질병 처리 필수 서류임.)
                  </td>
                </tr>
                <tr>
                  <td style="font-weight: bold; background: #f8f9fa; padding: 3px 5px;">3. 출석인정</td>
                  <td style="padding: 3px 5px;">
                    ${(isRecognized && !isPeriod) ? '☑' : '☐'} 의사진단서, 소견서(질병명 포함) &nbsp; | &nbsp; ☐ 경조사 증빙서류
                  </td>
                </tr>
                <tr>
                  <td style="font-weight: bold; background: #f8f9fa; padding: 3px 5px;">4. 기타</td>
                  <td style="padding: 3px 5px;">${isOther ? '☑' : '☐'} 기타 증빙 자료</td>
                </tr>
              </table>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 8px;">
              <div style="font-size: 9.5pt;">
                <div>위와 같이 확인하였습니다.</div>
                <div style="margin-top: 4px;">${wDate.y}년 &nbsp; ${wDate.m}월 &nbsp; ${wDate.d}일</div>
                <div style="margin-top: 6px;">담임교사 : &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; (인)</div>
              </div>

              <!-- 결재 테이블 -->
              <table style="border-collapse: collapse; text-align: center; font-size: 8.5pt;" border="1" bordercolor="#000">
                <tr>
                  <th rowspan="2" style="width: 22px; padding: 4px 2px; background: #f1f3f5;">결<br>재</th>
                  <th style="width: 75px; padding: 3px;">학년부장</th>
                  <th style="width: 75px; padding: 3px;">교 감</th>
                </tr>
                <tr>
                  <td style="height: 40px; vertical-align: bottom; padding-bottom: 2px; font-size: 8pt; color: #555;">(전결)</td>
                  <td style="height: 40px;"></td>
                </tr>
              </table>
            </div>

            <div style="font-size: 7.5pt; color: #444; margin-top: 6px; border-top: 1px solid #ddd; padding-top: 4px; line-height: 1.25;">
              ※ 질병 및 생리통 관련은 학년부장 전결 / 출석인정, 기타 및 정기고사 기간 중 질병, 생리통 관련은 교감 전결<br>
              ※ 시험 기간의 경우 질병코드 또는 질병명과 날짜(기간)가 기재된 의사 진단서, 소견서, 진료확인서가 필수임.
            </div>
          </div>
        </div>
      `;
    });

    printSection.innerHTML = html;
    document.body.classList.add('printing-absence');

    const gasUrl = SheetAPI.getGasUrl();
    if (gasUrl) {
      fetch(gasUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'mark_printed', rowNos: records.map(r => r.no) })
      }).catch(() => {});
    }

    const nowTime = new Date().toISOString().substring(0, 16).replace('T', ' ');
    records.forEach(r => { r.printedAt = nowTime; });

    window.print();

    setTimeout(() => {
      document.body.classList.remove('printing-absence');
      printSection.innerHTML = '';
      if (this.state.view === 'absence') {
        this.renderContent();
      }
    }, 1000);
  }
  setupDailyReasonAndCsvListeners() {
    // 1) 일자별 사유 & 미래 일정 입력 모달
    const drModal = document.getElementById('dailyReasonModal');
    if (drModal) {
      const closeDr = () => { drModal.style.display = 'none'; };
      document.getElementById('closeDrModalBtn')?.addEventListener('click', closeDr);
      document.getElementById('cancelDrBtn')?.addEventListener('click', closeDr);
      drModal.addEventListener('click', (e) => { if (e.target === drModal) closeDr(); });

      const presetSel = document.getElementById('drReasonPresetSelect');
      const customInp = document.getElementById('drReasonCustomInput');
      const statusSel = document.getElementById('drStatusSelect');
      if (presetSel && customInp) {
        presetSel.addEventListener('change', () => {
          const val = presetSel.value;
          if (val === '__CUSTOM__') {
            customInp.value = '';
            customInp.focus();
          } else if (val) {
            customInp.value = val;
            if (statusSel) {
              const map = {
                '생리통': '인(생리)',
                '학교장허가 교외체험학습': '인(체험)',
                '대입 면접/실기': '인(공결)',
                '직업 위탁 교육': '인(공결)',
                '법정전염병': '인(전염병)',
                '경조사': '인(경조사)',
                '감기/몸살': '병',
                '두통/복통': '병',
                '병원 진료': '병'
              };
              if (map[val]) statusSel.value = map[val];
            }
          }
        });
      }

      document.getElementById('saveDrBtn')?.addEventListener('click', () => this.saveDailyReasonFromModal(false));
      document.getElementById('clearDrBtn')?.addEventListener('click', () => this.saveDailyReasonFromModal(true));
    }

    // 2) 반별 다중 월 출결 CSV 업로드 모달
    const csvModal = document.getElementById('homeroomCsvUploadModal');
    if (csvModal) {
      const closeCsv = () => {
        if (this._isCsvSaving) return;
        csvModal.style.display = 'none';
      };
      document.getElementById('closeCsvModalBtn')?.addEventListener('click', closeCsv);
      document.getElementById('cancelCsvModalBtn')?.addEventListener('click', closeCsv);
      csvModal.addEventListener('click', (e) => { if (e.target === csvModal) closeCsv(); });

      const dropZone = document.getElementById('csvUploadDropZone');
      const fileInput = document.getElementById('csvUploadFileInput');

      if (dropZone && fileInput) {
        dropZone.addEventListener('click', () => fileInput.click());
        ['dragenter', 'dragover'].forEach(evtName => {
          dropZone.addEventListener(evtName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.style.borderColor = '#0d9488';
            dropZone.style.background = '#f0fdfa';
          });
        });
        ['dragleave', 'drop'].forEach(evtName => {
          dropZone.addEventListener(evtName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.style.borderColor = '#94a3b8';
            dropZone.style.background = '#ffffff';
          });
        });
        dropZone.addEventListener('drop', (e) => {
          const files = Array.from(e.dataTransfer?.files || []).filter(f => /\.(xlsx|xls|csv)$/i.test(f.name));
          if (files.length === 0) {
            alert('엑셀(.xlsx, .xls) 또는 CSV(.csv) 파일만 업로드할 수 있습니다.');
            return;
          }
          this.handleCsvFilesSelected(files);
        });
      }

      fileInput?.addEventListener('change', (e) => {
        const picked = Array.from(e.target.files || []);
        e.target.value = '';
        this.handleCsvFilesSelected(picked);
      });
      document.getElementById('csvTargetBanSelect')?.addEventListener('change', () => {
        this._csvBanManuallySelected = true;
        if (this._selectedCsvFiles && this._selectedCsvFiles.length > 0) {
          this.handleCsvFilesSelected(this._selectedCsvFiles);
        }
      });
      document.getElementById('csvMonthFilterSelect')?.addEventListener('change', () => this.renderCsvPreview());
      document.getElementById('csvSyncDeleteCheckbox')?.addEventListener('change', () => this.renderCsvPreview());
      document.getElementById('applyCsvUploadBtn')?.addEventListener('click', () => this.applyCsvUpload());
    }
  }

  openDailyReasonModal(data = {}) {
    const modal = document.getElementById('dailyReasonModal');
    if (!modal) return;

    const isFutureMode = data.mode === 'future';
    const studentSelectWrap = document.getElementById('drStudentSelectWrap');
    const studentInfoWrap = document.getElementById('drStudentInfoWrap');
    const studentSelect = document.getElementById('drStudentSelect');
    const studentInfo = document.getElementById('drStudentInfo');
    const dateInput = document.getElementById('drDateInput');
    const statusSelect = document.getElementById('drStatusSelect');
    const presetSelect = document.getElementById('drReasonPresetSelect');
    const customInput = document.getElementById('drReasonCustomInput');
    const applyAllChk = document.getElementById('drApplyAllPeriodsChk');

    const defaultBan = (this.state.selectedBans && this.state.selectedBans[0]) || 1;
    if (isFutureMode && studentSelect && studentSelectWrap && studentInfoWrap) {
      const classStudents = (this.state.allStudents || [])
        .filter(s => s.ban === defaultBan)
        .sort((a, b) => a.num - b.num);
      studentSelect.innerHTML = classStudents
        .map(s => `<option value="${escapeHtml(s.studentId)}" data-ban="${s.ban}" data-num="${s.num}" data-name="${escapeHtml(s.name)}">${s.ban}반 ${s.num}번 ${escapeHtml(s.name)}</option>`)
        .join('');
      studentSelectWrap.style.display = 'block';
      studentInfoWrap.style.display = 'none';
      this._drTarget = { mode: 'future' };
    } else {
      if (studentSelectWrap) studentSelectWrap.style.display = 'none';
      if (studentInfoWrap) studentInfoWrap.style.display = 'block';
      if (studentInfo) studentInfo.value = `${data.ban || defaultBan}반 ${data.num || ''}번 ${data.name || ''}`;
      this._drTarget = {
        mode: 'cell',
        studentId: data.studentId,
        ban: data.ban,
        num: data.num,
        name: data.name
      };
    }

    const todayStr = this.todayInfo?.dateStr || new Date().toISOString().slice(0, 10);
    if (dateInput) dateInput.value = data.date || todayStr;

    const currentReason = data.reason || '';
    if (customInput) customInput.value = currentReason;
    if (presetSelect) {
      const matchedOpt = Array.from(presetSelect.options).find(o => o.value === currentReason);
      presetSelect.value = matchedOpt ? currentReason : (currentReason ? '__CUSTOM__' : '');
    }
    if (statusSelect) statusSelect.value = isFutureMode ? '병' : '';
    if (applyAllChk) applyAllChk.checked = true;

    modal.style.display = 'flex';
  }

  saveDailyReasonFromModal(isClear = false) {
    const modal = document.getElementById('dailyReasonModal');
    const dateInput = document.getElementById('drDateInput');
    const statusSelect = document.getElementById('drStatusSelect');
    const customInput = document.getElementById('drReasonCustomInput');
    const applyAllChk = document.getElementById('drApplyAllPeriodsChk');

    let { studentId, ban, num, name } = this._drTarget || {};
    if (this._drTarget?.mode === 'future') {
      const sel = document.getElementById('drStudentSelect');
      const opt = sel?.selectedOptions?.[0];
      if (!opt) return;
      studentId = opt.value;
      ban = opt.dataset.ban;
      num = opt.dataset.num;
      name = opt.dataset.name;
    }

    const date = (dateInput?.value || '').trim();
    if (!studentId || !date) return;

    const reasonText = isClear ? '' : (customInput?.value || '').trim();
    const chosenStatus = statusSelect?.value || '';
    const applyAll = !!(applyAllChk && applyAllChk.checked);

    const dObj = new Date(date + 'T00:00:00');
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dayOfWeek = dayNames[dObj.getDay()] || '월';
    const maxP = AcademicConfig.periodsPerDay[dayOfWeek] || 6;
    const allPeriods = ['조'];
    for (let p = 1; p <= maxP; p++) allPeriods.push(p);
    allPeriods.push('종');

    const recordsToSave = [];
    const targetPeriods = applyAll ? allPeriods : ['조'];
    const targetStudent = (this.state.allStudents || []).find(s => String(s.studentId) === String(studentId)) || null;
    const isExpReasonText = !isClear && !!reasonText &&
      RollbookModel.classifyApprovedReason(reasonText, '', '', targetStudent) === '인(체험)';

    targetPeriods.forEach(p => {
      const key = `${date}_${p}_${studentId}`;
      const existing = this.state.attendanceOverrides.get(key);
      let nextStatus = isClear
        ? (existing?.status || '')
        : (chosenStatus || existing?.status || '');
      if (!isClear && !chosenStatus && isExpReasonText && RollbookModel.isApprovedAttendanceStatus(nextStatus)) {
        nextStatus = '인(체험)';
      }

      if (!nextStatus && !reasonText) {
        this.state.attendanceOverrides.delete(key);
        recordsToSave.push({ key, date, period: p, studentId, ban, num, name, room: `${ban}반`, status: '', reason: '', action: 'delete' });
      } else {
        this.state.attendanceOverrides.set(key, {
          key,
          date,
          period: p,
          studentId,
          ban,
          num,
          name,
          room: existing?.room || `${ban}반`,
          status: nextStatus,
          reason: reasonText,
          updatedAt: new Date().toISOString()
        });
        recordsToSave.push({
          key,
          date,
          period: p,
          studentId,
          ban,
          num,
          name,
          room: existing?.room || `${ban}반`,
          status: nextStatus,
          reason: reasonText
        });
      }
    });

    if (modal) modal.style.display = 'none';
    this.renderContent();
    if (recordsToSave.length > 0) {
      this.scheduleSaveToGas(recordsToSave);
    }
  }

  openCsvUploadModal() {
    const modal = document.getElementById('homeroomCsvUploadModal');
    if (!modal) return;
    const banSel = document.getElementById('csvTargetBanSelect');
    if (banSel) {
      const defaultBan = (this.state.selectedBans && this.state.selectedBans[0]) || 1;
      banSel.innerHTML = this.allBans.map(b => `<option value="${b}" ${b === defaultBan ? 'selected' : ''}>${b}반</option>`).join('');
    }
    const fileInput = document.getElementById('csvUploadFileInput');
    if (fileInput) fileInput.value = '';
    this._selectedCsvFiles = [];
    this._parsedCsvEntries = [];
    this._csvParseIssues = [];
    this._isCsvSaving = false;
    this._csvBanManuallySelected = false;
    const fileNamesEl = document.getElementById('csvDropFileNames');
    if (fileNamesEl) fileNamesEl.textContent = '여러 달의 .xlsx (또는 .xls/.csv) 파일을 한 번에 드롭하거나 클릭해 선택할 수 있습니다.';
    const monthSel = document.getElementById('csvMonthFilterSelect');
    if (monthSel) monthSel.innerHTML = '<option value="ALL">전체 월 일괄 반영</option>';
    const syncDelChk = document.getElementById('csvSyncDeleteCheckbox');
    if (syncDelChk) syncDelChk.checked = true;
    const summary = document.getElementById('csvPreviewSummary');
    if (summary) summary.textContent = 'xlsx 파일을 선택하면 출석인정 5종(생리·체험·공결·전염병·경조사) 자동 분류 결과를 미리 볼 수 있습니다.';
    const body = document.getElementById('csvPreviewBody');
    if (body) body.innerHTML = '<tr><td colspan="6" style="padding: 20px; text-align: center; color: #94a3b8;">업로드할 출결 xlsx 파일을 선택해 주세요.</td></tr>';
    this._setCsvModalSaveUi('idle', '', true);
    modal.style.display = 'flex';
  }

  _setCsvModalSaveUi(mode, text = '', disableApply = false) {
    const statusEl = document.getElementById('csvUploadSaveStatus');
    const applyBtn = document.getElementById('applyCsvUploadBtn');
    const cancelBtn = document.getElementById('cancelCsvModalBtn');
    const closeBtn = document.getElementById('closeCsvModalBtn');
    const isBusy = mode === 'saving' || mode === 'saved';

    if (statusEl) {
      if (mode === 'idle' || !text) {
        statusEl.style.display = 'none';
        statusEl.textContent = '';
      } else {
        const colorMap = { saving: '#0369a1', saved: '#15803d', error: '#b91c1c' };
        statusEl.style.display = 'block';
        statusEl.style.color = colorMap[mode] || '#334155';
        statusEl.textContent = text;
      }
    }
    if (applyBtn) {
      applyBtn.disabled = isBusy || disableApply;
      applyBtn.textContent = mode === 'saving'
        ? '저장 중...'
        : (mode === 'saved' ? '저장 완료 ✅' : '출석부에 일괄 반영');
    }
    if (cancelBtn) cancelBtn.disabled = isBusy;
    if (closeBtn) closeBtn.disabled = isBusy;
  }

  _renderCsvParsingLoading(message, subtext = '') {
    const summary = document.getElementById('csvPreviewSummary');
    const body = document.getElementById('csvPreviewBody');
    const applyBtn = document.getElementById('applyCsvUploadBtn');
    if (applyBtn) applyBtn.disabled = true;
    if (summary) {
      summary.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;color:#0369a1;font-weight:700;">
          <span style="display:inline-block;width:14px;height:14px;border:2px solid #bae6fd;border-top-color:#0284c7;border-radius:50%;animation:spin 0.8s linear infinite;flex-shrink:0;"></span>
          <span>${escapeHtml(message)}</span>
        </div>
      `;
    }
    if (body) {
      body.innerHTML = `
        <tr>
          <td colspan="6" style="padding: 36px 20px; text-align: center;">
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;">
              <div style="width:36px;height:36px;border:3px solid #e2e8f0;border-top-color:#0d9488;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
              <div style="font-size:13px;font-weight:700;color:#0f172a;">${escapeHtml(message)}</div>
              ${subtext ? `<div style="font-size:11.5px;color:#64748b;">${escapeHtml(subtext)}</div>` : ''}
            </div>
          </td>
        </tr>
      `;
    }
  }

  async handleCsvFilesSelected(fileList) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    this._selectedCsvFiles = files;
    const parseSeq = (this._csvParseSeq = (this._csvParseSeq || 0) + 1);

    const fileNamesEl = document.getElementById('csvDropFileNames');
    if (fileNamesEl) {
      fileNamesEl.textContent = `선택된 파일 (${files.length}개): ${files.map(f => f.name).join(', ')}`;
    }

    this._setCsvModalSaveUi('idle', '', true);
    this._renderCsvParsingLoading(
      `선택한 파일 (${files.length}개) 읽고 파싱하는 중...`,
      '엑셀·CSV 데이터를 분석하고 있습니다.'
    );
    // 로딩 스피너가 화면에 먼저 그려지도록 1프레임 양보
    await new Promise(resolve => setTimeout(resolve, 0));
    if (this._csvParseSeq !== parseSeq) return;

    const banSel = document.getElementById('csvTargetBanSelect');
    let targetBan = parseInt(banSel?.value || '1', 10);

    try {
      const parsedSources = [];
      const fileReadIssues = [];
      const hasExcelFile = files.some(f => /\.(xlsx|xls)$/i.test(f.name));
      let xlsxModule = null;
      if (hasExcelFile) {
        xlsxModule = await import('xlsx');
      }

      const expandWorksheetMerges = (ws, sheetRows) => {
        const merges = ws?.['!merges'];
        if (!Array.isArray(merges) || merges.length === 0 || !Array.isArray(sheetRows)) return sheetRows;
        merges.forEach(m => {
          const topVal = sheetRows[m.s.r]?.[m.s.c];
          if (topVal === undefined || topVal === null || String(topVal).trim() === '') return;
          for (let r = m.s.r; r <= m.e.r; r++) {
            if (!Array.isArray(sheetRows[r])) continue;
            for (let c = m.s.c; c <= m.e.c; c++) {
              if (r === m.s.r && c === m.s.c) continue;
              const cur = sheetRows[r][c];
              if (cur === undefined || cur === null || String(cur).trim() === '') {
                sheetRows[r][c] = topVal;
              }
            }
          }
        });
        return sheetRows;
      };

      for (const file of files) {
        try {
          if (/\.(xlsx|xls)$/i.test(file.name)) {
            const XLSX = xlsxModule?.default || xlsxModule;
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array', cellDates: true });
            let pushedSheet = false;
            for (const sheetName of wb.SheetNames || []) {
              const ws = wb.Sheets[sheetName];
              if (!ws) continue;
              const sheetRows = expandWorksheetMerges(
                ws,
                XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' })
              );
              if (Array.isArray(sheetRows) && sheetRows.some(r => Array.isArray(r) && r.some(c => String(c || '').trim()))) {
                parsedSources.push({ fileName: file.name, sheetName, rows: sheetRows });
                pushedSheet = true;
              }
            }
            if (!pushedSheet) {
              fileReadIssues.push({
                severity: 'error',
                who: file.name,
                when: '-',
                message: '엑셀 파일에 읽을 수 있는 데이터 시트가 비어 있습니다.',
                source: file.name
              });
            }
          } else {
            const text = await file.text();
            parsedSources.push({ fileName: file.name, sheetName: '', rows: SheetAPI.parseCsv(text) });
          }
        } catch (err) {
          fileReadIssues.push({
            severity: 'error',
            who: file.name,
            when: '-',
            message: `파일을 읽는 중 오류가 발생했습니다: ${err?.message || '알 수 없는 오류'}`,
            source: file.name
          });
        }
      }
      if (this._csvParseSeq !== parseSeq) return;

      // 대상 반 미수동 지정 시 파일명·내용(학번/반/학생명 매칭률)으로 실제 반 자동 감지
      if (!this._csvBanManuallySelected && parsedSources.length > 0 && Array.isArray(this.allBans)) {
        const countMatchesForBan = (banNum) => {
          let matched = 0;
          let total = 0;
          for (const src of parsedSources) {
            const testEntries = RollbookModel.parseHomeroomCsv(src.rows, banNum, this.state.allStudents);
            total += testEntries.length;
            matched += testEntries.filter(e => e.matched).length;
          }
          return { matched, total };
        };
        const currentRes = countMatchesForBan(targetBan);
        if (currentRes.total > 0 && currentRes.matched < currentRes.total) {
          let bestBan = targetBan;
          let bestMatched = currentRes.matched;
          for (const candidateBan of this.allBans) {
            if (candidateBan === targetBan) continue;
            const res = countMatchesForBan(candidateBan);
            if (res.matched > bestMatched) {
              bestMatched = res.matched;
              bestBan = candidateBan;
            }
          }
          if (bestBan !== targetBan && bestMatched > currentRes.matched) {
            targetBan = bestBan;
            if (banSel) banSel.value = String(bestBan);
          }
        }
      }

      // 1차 파싱으로 CSV 날짜 범위를 파악하고 해당 기간 기존 출석부 DB 기록을 강제 동기화
      const rawEntries = [];
      for (const src of parsedSources) {
        rawEntries.push(...RollbookModel.parseHomeroomCsv(src.rows, targetBan, this.state.allStudents));
      }
      // 해당 파일에 포함된 모든 월의 1일~말일 전체 범위 DB 기록을 강제 재조회 (수정본 재업로드 누락 방지)
      const rawMonths = Array.from(new Set(rawEntries.map(e => e.month).filter(Boolean))).sort();
      for (let mIdx = 0; mIdx < rawMonths.length; mIdx++) {
        const ym = rawMonths[mIdx];
        this._renderCsvParsingLoading(
          `기존 출결 기록과 대조하는 중... (${mIdx + 1}/${rawMonths.length}개월 · ${ym})`,
          '기존 사유·결석계 및 재업로드 삭제 대상을 확인하고 있습니다.'
        );
        const [yStr, mStr] = ym.split('-');
        const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
        await this.ensureDateRangeLoaded(`${ym}-01`, `${ym}-${String(lastDay).padStart(2, '0')}`, {
          force: true,
          suppressRender: true
        });
        if (this._csvParseSeq !== parseSeq) return;
      }

      // 2차 파싱: 기존 출석부(attendanceOverrides)·결석계(registryMap) 사유와 자동 대조 + 상세 오류 수집
      const parseIssues = [...fileReadIssues];
      const allEntries = [];
      for (const src of parsedSources) {
        allEntries.push(...RollbookModel.parseHomeroomCsv(src.rows, targetBan, this.state.allStudents, {
          overridesMap: this.state.attendanceOverrides,
          registryMap: this.state.registryMap,
          holidaysMap: this.state.holidaysMap,
          parseIssues,
          fileName: src.fileName,
          sheetName: src.sheetName
        }));
      }

      // 동일 학생·날짜·교시 중복 행 탐지
      const seenPeriodEntryMap = new Map();
      allEntries.forEach(entry => {
        if (!entry.studentId) return;
        const dupSet = new Set();
        (entry.periods || []).forEach(p => {
          const k = `${entry.date}_${p}_${entry.studentId}`;
          const prev = seenPeriodEntryMap.get(k);
          if (prev) {
            prev.duplicatePeriodWarning = true;
            if (!prev.duplicatePeriods.includes(p)) prev.duplicatePeriods.push(p);
            entry.duplicatePeriodWarning = true;
            dupSet.add(p);
          }
          seenPeriodEntryMap.set(k, entry);
        });
        if (dupSet.size > 0) {
          entry.duplicatePeriods = Array.from(dupSet);
        }
      });

      this._parsedCsvEntries = allEntries;
      this._csvParseIssues = parseIssues;

      const months = Array.from(new Set(allEntries.map(e => e.month).filter(Boolean))).sort();
      const monthSel = document.getElementById('csvMonthFilterSelect');
      if (monthSel) {
        monthSel.innerHTML = `<option value="ALL">전체 월 일괄 반영 (${allEntries.length}건)</option>` +
          months.map(m => `<option value="${m}">${m} (${allEntries.filter(e => e.month === m).length}건)</option>`).join('');
      }
      this.renderCsvPreview();
    } catch (err) {
      if (this._csvParseSeq !== parseSeq) return;
      console.error('Failed to parse uploaded files:', err);
      const summary = document.getElementById('csvPreviewSummary');
      const body = document.getElementById('csvPreviewBody');
      if (summary) {
        summary.innerHTML = `<div style="color:#b91c1c;font-weight:700;">⚠️ 파일 파싱/조회 중 오류가 발생했습니다: ${escapeHtml(err?.message || '알 수 없는 오류')}</div>`;
      }
      if (body) {
        body.innerHTML = '<tr><td colspan="6" style="padding: 20px; text-align: center; color: #b91c1c;">파일을 처리하지 못했습니다. 다시 시도해 주세요.</td></tr>';
      }
    }
  }

  _getCsvSyncDeletePreview(entries, monthFilter = 'ALL') {
    const targetBan = parseInt(document.getElementById('csvTargetBanSelect')?.value || '1', 10);
    const shouldSyncDelete = !!document.getElementById('csvSyncDeleteCheckbox')?.checked;
    const diff = RollbookModel.findCsvSyncDeleteTargets(
      entries,
      this.state.attendanceOverrides,
      targetBan,
      this.state.allStudents,
      monthFilter
    );
    return { targetBan, shouldSyncDelete, ...diff };
  }

  _renderCsvPreviewSummary(entries, monthFilter = 'ALL') {
    const summary = document.getElementById('csvPreviewSummary');
    if (!summary) return;

    const matchedCount = entries.filter(e => e.matched).length;
    const unmatchedCount = entries.length - matchedCount;
    const inferredCount = entries.filter(e => e.inferredSource).length;
    const issues = RollbookModel.collectCsvUploadIssues(entries, this._csvParseIssues || [], monthFilter);
    const errorCount = issues.filter(i => i.severity === 'error').length;
    const warningCount = issues.filter(i => i.severity === 'warning').length;
    const { shouldSyncDelete, staleRecords, groupedSummary } = this._getCsvSyncDeletePreview(entries, monthFilter);

    let headline = entries.length > 0
      ? `총 ${entries.length}건 파싱 완료 (학생 매칭 성공: ${matchedCount}건 / 미매칭: ${unmatchedCount}건)`
      : '파싱된 출결 행이 없습니다.';
    if (inferredCount > 0) {
      headline += ` · 기존 사유 자동연동 ${inferredCount}건`;
    }

    let detailHtml = '';
    if (issues.length > 0) {
      const labelParts = [];
      if (errorCount > 0) labelParts.push(`오류 ${errorCount}건`);
      if (warningCount > 0) labelParts.push(`확인 필요 ${warningCount}건`);
      const itemsHtml = issues.map(item => {
        const isErr = item.severity === 'error';
        const tagBg = isErr ? '#fee2e2' : '#fef3c7';
        const tagColor = isErr ? '#991b1b' : '#92400e';
        const tagLabel = isErr ? '오류' : '확인';
        return `<li style="margin: 2px 0; line-height: 1.45;">
          <span style="display:inline-block;padding:0 5px;border-radius:4px;background:${tagBg};color:${tagColor};font-size:10px;font-weight:800;margin-right:4px;">${tagLabel}</span>
          <strong>${escapeHtml(item.who)}</strong>
          <span style="color:#64748b;">[${escapeHtml(item.when)}]</span>
          — ${escapeHtml(item.detail)}
        </li>`;
      }).join('');

      detailHtml = `
        <div style="margin-top: 6px; padding: 8px 10px; border-radius: 8px; background: ${errorCount > 0 ? '#fef2f2' : '#fffbeb'}; border: 1px solid ${errorCount > 0 ? '#fecaca' : '#fde68a'}; color: ${errorCount > 0 ? '#991b1b' : '#92400e'}; font-size: 11.5px; font-weight: 500; max-height: 110px; overflow-y: auto;">
          <div style="font-weight: 700; margin-bottom: 4px;">⚠️ ${labelParts.join(' · ')} — 상세 내역</div>
          <ul style="margin: 0; padding-left: 16px; list-style: disc;">${itemsHtml}</ul>
        </div>
      `;
    } else if (entries.length > 0) {
      detailHtml = `<div style="margin-top: 4px; font-size: 11.5px; color: #15803d;">✅ 파싱 오류 및 확인 필요 항목 없음</div>`;
    }

    let deleteHtml = '';
    if (staleRecords.length > 0) {
      if (shouldSyncDelete) {
        const delItemsHtml = groupedSummary.map(g => {
          const who = `${g.num ? `${g.num}번 ` : ''}${g.name || '(이름 없음)'}`;
          const periodsLabel = g.periods.join(',');
          return `<li style="margin: 2px 0; line-height: 1.4;">
            <strong>${escapeHtml(who)}</strong>
            <span style="color:#64748b;">[${escapeHtml(g.date)} (${escapeHtml(periodsLabel)})]</span>
            — 기존 '${escapeHtml(g.status)}' 삭제 예정
          </li>`;
        }).join('');
        deleteHtml = `
          <div style="margin-top: 6px; padding: 8px 10px; border-radius: 8px; background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; font-size: 11.5px; font-weight: 500; max-height: 100px; overflow-y: auto;">
            <div style="font-weight: 700; margin-bottom: 4px;">🗑️ 새 파일에 없어 삭제 예정인 기존 기록 ${groupedSummary.length}명·일 (${staleRecords.length}개 교시)</div>
            <ul style="margin: 0; padding-left: 16px; list-style: disc;">${delItemsHtml}</ul>
          </div>
        `;
      } else {
        deleteHtml = `<div style="margin-top: 4px; font-size: 11.5px; color: #475569;">ℹ️ 새 파일에 없는 기존 기록 ${groupedSummary.length}건(${staleRecords.length}개 교시)이 유지됩니다.</div>`;
      }
    }

    summary.innerHTML = `<div>${escapeHtml(headline)}</div>${detailHtml}${deleteHtml}`;
  }

  renderCsvPreview() {
    const body = document.getElementById('csvPreviewBody');
    const applyBtn = document.getElementById('applyCsvUploadBtn');
    const monthFilter = document.getElementById('csvMonthFilterSelect')?.value || 'ALL';
    if (!body) return;

    const entries = (this._parsedCsvEntries || []).filter(e => monthFilter === 'ALL' || e.month === monthFilter);
    this._filteredCsvEntries = entries;

    this._renderCsvPreviewSummary(entries, monthFilter);
    const { shouldSyncDelete, staleRecords } = this._getCsvSyncDeletePreview(entries, monthFilter);
    const hasDeletions = shouldSyncDelete && staleRecords.length > 0;

    if (entries.length === 0) {
      body.innerHTML = '<tr><td colspan="6" style="padding: 20px; text-align: center; color: #94a3b8;">표시할 데이터가 없습니다.</td></tr>';
      if (applyBtn) applyBtn.disabled = !hasDeletions;
      return;
    }

    const matchedCount = entries.filter(e => e.matched).length;
    if (applyBtn) applyBtn.disabled = matchedCount === 0 && !hasDeletions;

    const statusOptions = [
      { v: '병', l: '질병 (병)' },
      { v: '인(생리)', l: '인정 (생리통)' },
      { v: '인(체험)', l: '인정 (체험학습·대학탐방)' },
      { v: '인(공결)', l: '인정 (공결·대입면접·위탁)' },
      { v: '인(전염병)', l: '인정 (전염병)' },
      { v: '인(경조사)', l: '인정 (경조사)' },
      { v: '미', l: '미인정 (미)' },
      { v: '미(미입력)', l: '미입력 · 미(통계제외)' },
      { v: '기', l: '기타 (기)' }
    ];

    const sourceLabelMap = {
      rollbook: '출석부 연동',
      registry: '결석계 연동',
      weekly: '고정일정 연동'
    };

    const makeBadge = (text, bg, color, extraClass = '') =>
      `<span class="${extraClass}" style="display:inline-block;margin-left:4px;padding:1px 5px;border-radius:4px;background:${bg};color:${color};font-size:10px;font-weight:700;">${text}</span>`;

    body.innerHTML = entries.map((e, idx) => {
      const hasWarning = e.reasonMissingWarning || e.pendingMissingWarning || e.unknownCategoryWarning || e.periodFallbackWarning || e.duplicatePeriodWarning;
      const rowBg = !e.matched ? 'background: #fef2f2;' : (hasWarning ? 'background: #fffbeb;' : '');
      const badges = [];
      if (!e.matched) badges.push(makeBadge('학생 미매칭', '#fee2e2', '#991b1b'));
      if (e.inferredSource) badges.push(makeBadge(sourceLabelMap[e.inferredSource] || '자동연동', '#e0f2fe', '#0369a1'));
      if (e.matched && e.reasonMissingWarning) badges.push(makeBadge('사유 미입력 확인', '#fef3c7', '#b45309', 'csv-missing-badge'));
      if (e.pendingMissingWarning || RollbookModel.isPendingMissingAttendanceStatus(e.status)) {
        badges.push(makeBadge('구분·사유 미입력(통계제외)', '#fef3c7', '#b45309', 'csv-pending-badge'));
      }
      if (e.unknownCategoryWarning) badges.push(makeBadge('구분 확인', '#fef3c7', '#b45309'));
      if (e.periodFallbackWarning) badges.push(makeBadge('교시 확인', '#fef3c7', '#b45309'));
      if (e.duplicatePeriodWarning) badges.push(makeBadge('중복 교시', '#fef3c7', '#b45309'));

      return `
      <tr style="${rowBg}">
        <td style="padding: 4px 6px;">${escapeHtml(e.date)}</td>
        <td style="padding: 4px 6px;">${escapeHtml(String(e.num))}번 ${escapeHtml(e.name)}${e.matched ? '' : ' ⚠️'}</td>
        <td style="padding: 4px 6px;">${escapeHtml(e.catText || '(공란)')}${badges.join('')}</td>
        <td style="padding: 4px 6px;">
          <select class="styled-select csv-row-status" data-idx="${idx}" style="font-size: 11px; padding: 2px 4px;">
            ${statusOptions.map(o => `<option value="${o.v}" ${e.status === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
          </select>
        </td>
        <td style="padding: 4px 6px;">${escapeHtml(e.periods.join(','))}</td>
        <td style="padding: 4px 6px;">
          <input type="text" class="styled-input csv-row-reason" data-idx="${idx}" value="${escapeHtml(e.reason)}" placeholder="${e.reasonMissingWarning ? (RollbookModel.isApprovedCsvCategory(e.catText) ? '예: 대입 면접, 대학 탐방 등' : '사유를 입력해 주세요') : ''}" style="font-size: 11px; padding: 2px 4px;" />
        </td>
      </tr>
    `;
    }).join('');

    body.querySelectorAll('.csv-row-status').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.idx, 10);
        const entry = entries[idx];
        if (entry) {
          entry.status = sel.value;
          entry.manualStatusEdited = true;
          entry.pendingMissingWarning = RollbookModel.isPendingMissingAttendanceStatus(sel.value);
          const rowEl = sel.closest('tr');
          if (!entry.pendingMissingWarning) {
            rowEl?.querySelector('.csv-pending-badge')?.remove();
            const stillHasWarn = entry.reasonMissingWarning || entry.unknownCategoryWarning || entry.periodFallbackWarning || entry.duplicatePeriodWarning;
            if (rowEl && entry.matched && !stillHasWarn) rowEl.style.background = '';
          }
          this._renderCsvPreviewSummary(entries, monthFilter);
        }
      });
    });
    body.querySelectorAll('.csv-row-reason').forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = parseInt(inp.dataset.idx, 10);
        const entry = entries[idx];
        if (!entry) return;
        entry.reason = inp.value;
        const trimmed = inp.value.trim();
        const isApproved = RollbookModel.isApprovedCsvCategory(entry.catText);
        if (isApproved && trimmed && !entry.manualStatusEdited) {
          const matchedStudent = (this.state.allStudents || []).find(s => String(s.studentId) === String(entry.studentId));
          entry.status = RollbookModel.classifyCsvAttendanceStatus(entry.catText, trimmed, matchedStudent);
        }

        const rowEl = inp.closest('tr');
        const statusSel = rowEl?.querySelector('.csv-row-status');
        if (statusSel) statusSel.value = entry.status;

        const cleanCat = String(entry.catText || '').replace(/\s+/g, '').trim();
        entry.pendingMissingWarning = !cleanCat && !trimmed;
        entry.reasonMissingWarning = !entry.pendingMissingWarning && !trimmed;

        if (!entry.reasonMissingWarning) {
          rowEl?.querySelector('.csv-missing-badge')?.remove();
        } else if (entry.matched && rowEl && !rowEl.querySelector('.csv-missing-badge')) {
          const catTd = rowEl.children?.[2];
          if (catTd) {
            catTd.insertAdjacentHTML('beforeend', makeBadge('사유 미입력 확인', '#fef3c7', '#b45309', 'csv-missing-badge'));
          }
        }
        const stillHasWarn = entry.reasonMissingWarning || entry.pendingMissingWarning || entry.unknownCategoryWarning || entry.periodFallbackWarning || entry.duplicatePeriodWarning;
        if (rowEl && entry.matched) {
          rowEl.style.background = stillHasWarn ? '#fffbeb' : '';
        }
        this._renderCsvPreviewSummary(entries, monthFilter);
      });
    });
  }

  async applyCsvUpload() {
    if (this._isCsvSaving) return;
    const filteredAll = this._filteredCsvEntries || [];
    const entries = filteredAll.filter(e => e.matched && e.studentId);
    const monthFilter = document.getElementById('csvMonthFilterSelect')?.value || 'ALL';
    const { shouldSyncDelete, staleRecords } = this._getCsvSyncDeletePreview(filteredAll, monthFilter);

    if (entries.length === 0 && (!shouldSyncDelete || staleRecords.length === 0)) return;

    const deleteKeys = [];
    const upsertRecs = [];
    const recordsToSave = [];
    const nowIso = new Date().toISOString();

    if (shouldSyncDelete && staleRecords.length > 0) {
      staleRecords.forEach(rec => {
        deleteKeys.push(rec.key);
        recordsToSave.push({
          key: rec.key,
          date: rec.date,
          period: rec.period,
          studentId: rec.studentId,
          ban: rec.ban,
          num: rec.num,
          name: rec.name,
          room: rec.room,
          status: '',
          reason: '',
          action: 'delete'
        });
      });
    }

    const dailyCategoryMap = new Map();
    entries.forEach(entry => {
      entry.periods.forEach(p => {
        const key = `${entry.date}_${p}_${entry.studentId}`;
        const existingRec = this.state.attendanceOverrides.get(key);
        const rec = {
          key,
          date: entry.date,
          period: p,
          studentId: entry.studentId,
          ban: String(entry.ban),
          num: String(entry.num),
          name: entry.name,
          room: `${entry.ban}반`,
          status: entry.status,
          reason: entry.reason || existingRec?.reason || '',
          updatedAt: nowIso
        };
        upsertRecs.push(rec);
        recordsToSave.push(rec);
      });

      if (RollbookModel.extractNeisAttendanceKinds(entry.catText).length > 0) {
        const gubunKey = `${entry.date}_구분_${entry.studentId}`;
        let group = dailyCategoryMap.get(gubunKey);
        if (!group) {
          group = { entry, cats: [] };
          dailyCategoryMap.set(gubunKey, group);
        }
        const cleanCat = String(entry.catText || '').replace(/\s+/g, '').trim();
        if (cleanCat && !group.cats.includes(cleanCat)) {
          group.cats.push(cleanCat);
        }
      }
    });

    dailyCategoryMap.forEach(({ entry, cats }, gubunKey) => {
      if (cats.length === 0) return;
      const gubunRec = {
        key: gubunKey,
        date: entry.date,
        period: '구분',
        studentId: entry.studentId,
        ban: String(entry.ban),
        num: String(entry.num),
        name: entry.name,
        room: `${entry.ban}반`,
        status: cats.join(','),
        reason: '',
        updatedAt: nowIso
      };
      upsertRecs.push(gubunRec);
      recordsToSave.push(gubunRec);
    });

    const modal = document.getElementById('homeroomCsvUploadModal');
    this._isCsvSaving = true;
    this._setCsvModalSaveUi('saving', `☁️ 저장 중... (${recordsToSave.length}건)`);

    try {
      if (recordsToSave.length > 0) {
        await SheetAPI.saveAttendanceRecords(recordsToSave, {
          maxRetries: 2,
          onRetry: ({ retryAttempt, maxRetries }) => {
            this._setCsvModalSaveUi(
              'saving',
              `☁️ 네트워크 지연으로 다시 저장 시도 중... (${retryAttempt}/${maxRetries})`
            );
          }
        });
      }

      deleteKeys.forEach(k => this.state.attendanceOverrides.delete(k));
      upsertRecs.forEach(rec => this.state.attendanceOverrides.set(rec.key, rec));
      this._loadedBanQueries.clear();

      this._setCsvModalSaveUi('saved', '✅ 저장 완료!');
      this.renderContent();

      await new Promise(resolve => setTimeout(resolve, 600));
      this._isCsvSaving = false;
      this._setCsvModalSaveUi('idle', '');
      if (modal) modal.style.display = 'none';
    } catch (err) {
      console.error('Failed to apply CSV/XLSX upload:', err);
      this._isCsvSaving = false;
      this._setCsvModalSaveUi('error', `⚠️ 저장 실패: ${err?.message || '권한/네트워크 확인 후 다시 시도해 주세요.'}`);
    }
  }
}

// Export App class for Vue integration (instead of auto-bootstrap)
export default App;
