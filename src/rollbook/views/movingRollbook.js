/**
 * Moving Class Rollbook View Generator (이동수업 출석부 1~12반)
 * Generates 2 pages per day on A4 Landscape (15mm margins).
 * Page 1: 1~4 Periods (4 Columns)
 * Page 2: 5~7 Periods (2 or 3 Columns)
 */

import { RollbookModel, AcademicConfig, escapeHtml } from '../models.js';

// 대한민국 공식 규격 태극기 SVG 아이콘
const TAEGEUKGI_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 640 480" width="34" height="26" style="display: inline-block; vertical-align: middle; border: 1px solid #cbd5e1; border-radius: 4px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <defs>
      <clipPath id="kr-flag-clip">
        <path fill-opacity=".7" d="M-95.8-.4h682.7v512H-95.8z"/>
      </clipPath>
    </defs>
    <g fill-rule="evenodd" clip-path="url(#kr-flag-clip)" transform="translate(89.8 .4)scale(.9375)">
      <path fill="#fff" d="M-95.8-.4H587v512H-95.8Z"/>
      <g transform="rotate(-56.3 361.6 -101.3)scale(10.66667)">
        <g id="kr-c">
          <path id="kr-b" fill="#000001" d="M-6-26H6v2H-6Zm0 3H6v2H-6Zm0 3H6v2H-6Z"/>
          <use xlink:href="#kr-b" width="100%" height="100%" y="44"/>
        </g>
        <path stroke="#fff" d="M0 17v10"/>
        <path fill="#cd2e3a" d="M0-12a12 12 0 0 1 0 24Z"/>
        <path fill="#0047a0" d="M0-12a12 12 0 0 0 0 24A6 6 0 0 0 0 0Z"/>
        <circle cy="-6" r="6" fill="#cd2e3a"/>
      </g>
      <g transform="rotate(-123.7 191.2 62.2)scale(10.66667)">
        <use xlink:href="#kr-c" width="100%" height="100%"/>
        <path stroke="#fff" d="M0-23.5v3M0 17v3.5m0 3v3"/>
      </g>
    </g>
  </svg>
`.trim();

export const MovingRollbookView = {
  /**
   * Render HTML for moving class rollbook
   * @param {Array} allStudents
   * @param {Object} holidaysMap
   * @param {Array} selectedRooms e.g. ['3-1', '3-2']
   * @param {Array} selectedDays e.g. [{ dateStr, dayOfWeek, displayDate, fullDisplayDate }]
   * @param {Object} options e.g. { showSpecialStudents: false }
   */
  render(allStudents, holidaysMap, selectedRooms, selectedDays, options = {}) {
    if (!selectedRooms || selectedRooms.length === 0 || !selectedDays || selectedDays.length === 0) {
      return `<div class="empty-state">선택된 학급 또는 날짜가 없습니다.</div>`;
    }

    const pages = [];

    selectedRooms.forEach(roomName => {
      selectedDays.forEach(dayInfo => {
        // Page 1: Periods 1 to 4 (4 columns)
        const p1Rosters = [1, 2, 3, 4].map(p =>
          RollbookModel.getRoomPeriodRoster(allStudents, roomName, dayInfo.dateStr, dayInfo.dayOfWeek, p, holidaysMap, options.overridesMap, options)
        );
        pages.push(this.renderPage(roomName, dayInfo, p1Rosters, '오전 (1~4교시)', 4, options));

        // Determine max periods for the day from config
        const maxPeriods = (AcademicConfig.periodsPerDay && AcademicConfig.periodsPerDay[dayInfo.dayOfWeek]) || 6;
        const p2Start = 5;
        const p2Periods = [];
        for (let p = p2Start; p <= maxPeriods; p++) p2Periods.push(p);

        const p2Rosters = p2Periods.map(p =>
          RollbookModel.getRoomPeriodRoster(allStudents, roomName, dayInfo.dateStr, dayInfo.dayOfWeek, p, holidaysMap, options.overridesMap, options)
        );
        pages.push(this.renderPage(roomName, dayInfo, p2Rosters, `오후 (5~${maxPeriods}교시)`, p2Periods.length, options));
      });
    });

    return pages.join('\n');
  },

  /**
   * Render a single A4 Landscape page containing multiple period columns
   */
  renderPage(roomName, dayInfo, rosters, periodLabel, colCount, options = {}) {
    // Title: e.g. "[3학년 1반 / 선택교과 1반] 2026년 12월 21일 (월요일) 출석부"
    const roomMatch = String(roomName || '').match(/^([1-3])-(\d+)$/);
    const gradeNum = roomMatch ? roomMatch[1] : String(AcademicConfig.targetGrade || 3);
    const roomNum = roomMatch ? roomMatch[2] : String(roomName || '').replace(/^\d+-/, '');
    const dateText = dayInfo.fullDisplayDate || (dayInfo.dateStr ? dayInfo.dateStr.replace(/-/g, '.') : '');
    const titleText = `[${escapeHtml(gradeNum)}학년 ${escapeHtml(roomNum)}반 / 선택교과 ${escapeHtml(roomNum)}반]  ${escapeHtml(dateText)} (${dayInfo.dayOfWeek}요일) 출석부`;

    // Determine maximum student count on this page to set a uniform row height for all columns
    const maxStudentsOnPage = Math.max(
      ...rosters.map(r => (r.students ? r.students.length : 0)),
      1
    );

    // Guaranteed 1-page fit on both screen and print (fits up to 40+ students without clipping):
    // 140.0mm available height for tbody rows / targetMax ensures all rows fit completely
    const targetMax = Math.max(maxStudentsOnPage, 25);
    const rowHeightMm = (140.0 / targetMax).toFixed(2);

    const columnsHtml = rosters.map(roster => this.renderPeriodColumn(roster, dayInfo, options)).join('');

    return `
      <div class="print-page a4-landscape moving-page col-${colCount}" style="--row-height: ${rowHeightMm}mm;">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">${titleText}</h2>
            <span class="page-period-tag">${periodLabel}</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">3학년 출석부</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>

        <div class="period-columns-container">
          ${columnsHtml}
        </div>
      </div>
    `;
  },

  /**
   * Render a single period column (단)
   */
  renderPeriodColumn(roster, dayInfo, options = {}) {
    const isWednesdayChangche = roster.scheduleKey
      ? /^수[56]$/.test(roster.scheduleKey)
      : (dayInfo.dayOfWeek === '수' && (roster.periodNum === 5 || roster.periodNum === 6));
    const isHoliday = roster.status === 'holiday';
    const isEvent = roster.status === 'event';
    const isCancelled = roster.status === 'cancelled';
    const isActivity = roster.status === 'activity';
    const isHomeroom = roster.status === 'homeroom' || !!roster.isHomeroom;
    const isExam = roster.status === 'exam' && !isHomeroom;
    const showSpecialStudents = !!options.showSpecialStudents;
    const hasRosterStudents = Array.isArray(roster.students) && roster.students.length > 0;

    // Header title
    let headerTitle = `${roster.periodNum}교시`;
    let subTitle = `${escapeHtml(roster.subject || '-')} (${escapeHtml(roster.teacher || '-')}T)`;

    if (roster.isSwap) {
      headerTitle += ` [${escapeHtml(roster.scheduleKey || '')} 수업]`;
    }
    if (isHomeroom && hasRosterStudents) {
      headerTitle += ' [원적학급]';
    }
    if (roster.eventName && (roster.status === 'normal' || (isHomeroom && hasRosterStudents))) {
      headerTitle += ` · ${escapeHtml(roster.eventName)}`;
    }

    if (isHoliday) {
      subTitle = `휴일: ${escapeHtml(roster.title || '')}`;
    } else if (isEvent) {
      subTitle = `교내 행사: ${escapeHtml(roster.title || '')}`;
    } else if (isHomeroom && !hasRosterStudents) {
      const hrLabel = roster.isExam
        ? `원적학급(${escapeHtml(roster.title || '시험')})`
        : (roster.changcheCategory
          ? `원적학급(${escapeHtml(roster.changcheCategory)}활동)`
          : (roster.isSwap && roster.scheduleKey
            ? `원적학급 수업 (${escapeHtml(roster.scheduleKey)} 시간표)`
            : escapeHtml(roster.title || '원적학급 수업')));
      subTitle = roster.eventName
        ? `${escapeHtml(roster.eventName)} · ${hrLabel}`
        : hrLabel;
    } else if (isExam) {
      const examTitle = escapeHtml(roster.title || '시험');
      subTitle = (roster.eventName && roster.eventName !== roster.title)
        ? `${escapeHtml(roster.eventName)} · ${examTitle}`
        : examTitle;
    } else if (isCancelled) {
      subTitle = (roster.eventName && roster.eventName !== roster.title)
        ? `${escapeHtml(roster.eventName)} · ${escapeHtml(roster.title || '수업 없음')}`
        : escapeHtml(roster.title || '단축/휴강');
    } else if (isActivity) {
      const actTitle = escapeHtml(roster.title || '행사');
      subTitle = (roster.eventName && roster.eventName !== roster.title)
        ? `${escapeHtml(roster.eventName)} · ${actTitle}`
        : actTitle;
    } else if (isWednesdayChangche && !hasRosterStudents) {
      subTitle = '창의적 체험활동 (원적학급)';
    }

    // If holiday, full-day non-moving event, activity, exam, or homeroom without students in this room (e.g. 3-12), display shaded notification banner
    if (isHoliday || isCancelled || isEvent || isActivity || isExam || (isHomeroom && !hasRosterStudents)) {
      const specialIcon = isHoliday
        ? TAEGEUKGI_SVG
        : (isCancelled ? '⏱️' : (isHomeroom ? '🏫' : (isExam ? '📝' : '📌')));
      const subText = isHomeroom
        ? (roster.isExam
          ? '원적학급에서 시험이 진행됩니다. (이동수업 없음)'
          : '원적학급에서 수업을 진행합니다. (이동수업 없음)')
        : (isExam
          ? '정규 교과 이동수업 없이 시험이 진행됩니다.'
          : '출석 체크 대상 수업이 없습니다.');
      return `
        <div class="period-column special-column">
          <div class="period-col-header">
            <div class="period-col-title">${headerTitle}</div>
            <div class="period-col-sub">${subTitle}</div>
          </div>
          <div class="special-period-message">
            <div class="special-icon">${specialIcon}</div>
            <div class="special-text">${subTitle}</div>
            <div class="special-subtext">${subText}</div>
          </div>
        </div>
      `;
    }

    // Render student table rows (up to 35 rows, excluding non-enrolled on this date)
    const students = (roster.students || []).filter(st => RollbookModel.isStudentEnrolledOnDate(st, dayInfo.dateStr));
    const overridesMap = options.overridesMap || null;
    const registryMap = options.registryMap || null;

    const rowsHtml = students.map((st, idx) => {
      const origStatus = RollbookModel.getStudentPeriodStatus(st, dayInfo.dayOfWeek, roster.periodNum, dayInfo.dateStr, showSpecialStudents);
      const status = RollbookModel.getEffectiveStudentPeriodStatus(st, dayInfo.dayOfWeek, roster.periodNum, dayInfo.dateStr, showSpecialStudents, overridesMap, registryMap);

      const is50Dark = status.is50Dark ? 'row-dark-50' : '';
      const is10Tint = (!status.is50Dark && status.isShaded) ? 'cell-tint-10' : '';
      const isOverriddenClass = status.isOverridden ? `cell-overridden status-${status.category}` : '';
      const isDocSubmitted = status.docSubmitted ? 'doc-submitted' : '';
      const baseRemark = RollbookModel.getDisplayRemark(st.pRemark, dayInfo.dateStr, showSpecialStudents, st);
      const periodStatusRemark = RollbookModel.getStatusRemarkText(status.rawStatus);
      const displayRemark = (baseRemark && periodStatusRemark) ? `${baseRemark}, ${periodStatusRemark}` : (periodStatusRemark || baseRemark);

      // 특수학급 수업(기록 없을 때): 체크 칸에 '전환1(국어)'
      const cellShown = (!status.isOverridden && status.specialLong) ? status.specialLong : status.text;
      const currentStatusText = status.text || '';
      const rawStatusValue = status.rawStatus || currentStatusText;
      const originalStatusText = origStatus.text || '';

      const hasConflict = status && status.hasConflict;
      const isRegistryPriority = status && status.isRegistryPriority;
      const conflictClass = hasConflict ? 'has-conflict' : '';
      const registryClass = isRegistryPriority ? 'is-registry-approved' : '';
      let cellBadge = '';
      let cellTitle = '좌클릭: 출결 순환 | Shift+클릭: 역순환 | 우클릭: 직접 선택/전교시 일괄';

      if (hasConflict) {
        cellBadge = `<span class="cell-conflict-badge" title="상충: 현장기록(${escapeHtml(status.conflictOverrideStatus || '')})">⚡</span>`;
        cellTitle = `[공식 결석계 우선 적용: ${status.fullStatus || currentStatusText}] 현장 기록(${status.conflictOverrideStatus})과 상충 | 클릭 시 변경 확인`;
      } else if (isRegistryPriority) {
        cellBadge = `<span class="cell-registry-badge" title="대장 공식 결석계 승인">📑</span>`;
        cellTitle = `[공식 결석계 승인: ${status.fullStatus || currentStatusText}] 증빙서류 확인 완료 | 클릭 시 변경 확인`;
      }

      // 교실 밖(특수학급 전환1 등·파스·순회·위탁)인 학생 → '실제 교실' 인원에서 뺌
      const awayFromRoom = RollbookModel.isAwayFromRoom(st, dayInfo.dayOfWeek, roster.periodNum, dayInfo.dateStr);
      const dailyReason = RollbookModel.getDailyReason(st.studentId, dayInfo.dateStr, overridesMap, registryMap);
      const fullTooltip = [displayRemark, dailyReason].filter(Boolean).join(' · ');
      const shortRemark = RollbookModel.formatMovingRemark(baseRemark, periodStatusRemark, dailyReason);

      return `
        <tr class="student-row ${is50Dark}">
          <td class="col-seq">${idx + 1}</td>
          <td class="col-id">${escapeHtml(st.studentId)}</td>
          <td class="col-name">${escapeHtml(st.name)}</td>
          <td class="col-check interactive-cell ${is10Tint} ${isOverriddenClass} ${isDocSubmitted} ${registryClass} ${conflictClass}"
              data-action="attendance-cell"
              data-student-id="${escapeHtml(st.studentId)}"
              data-date="${escapeHtml(dayInfo.dateStr)}"
              data-period="${roster.periodNum}"
              data-ban="${escapeHtml(st.ban)}"
              data-num="${escapeHtml(st.num)}"
              data-name="${escapeHtml(st.name)}"
              data-room="${escapeHtml(roster.room || '')}"
              data-original-status="${escapeHtml(originalStatusText)}"
              data-current-status="${escapeHtml(rawStatusValue)}"
              data-away="${awayFromRoom ? '1' : '0'}"
              data-is-registry="${isRegistryPriority ? '1' : '0'}"
              data-has-conflict="${hasConflict ? '1' : '0'}"
              data-conflict-override="${escapeHtml((status && status.conflictOverrideStatus) || '')}"
              title="${cellTitle}">
            ${(cellShown !== status.text) ? `<span style="font-size: 0.85em; letter-spacing: -0.3px; white-space: nowrap;">${escapeHtml(cellShown)}</span>` : (escapeHtml(cellShown) || '<span class="check-box"></span>')}${cellBadge}
          </td>
          <td class="col-remark" data-student-id="${escapeHtml(st.studentId)}" data-base-remark="${escapeHtml(baseRemark)}" title="${escapeHtml(fullTooltip)}">${escapeHtml(shortRemark)}</td>
        </tr>
      `;
    }).join('');

    return `
      <div class="period-column" data-date="${escapeHtml(dayInfo.dateStr)}" data-period="${roster.periodNum}" data-room="${escapeHtml(roster.room || '')}">
        <div class="period-col-header">
          <div class="period-col-top">
            <span class="period-badge">${headerTitle}</span>
            <button class="btn-all-present no-print" type="button" title="이 교시 모든 학생을 출석으로 일괄 처리">전원 출석</button>
            <span class="signature-box">서명: _______</span>
          </div>
          <div class="period-col-sub" title="${subTitle}">${subTitle}</div>
        </div>

        <div class="table-wrapper">
          <table class="roster-table">
            <colgroup>
              <col style="width: 26px;">
              <col style="width: 40px;">
              <col style="width: 44px;">
              <col style="width: 48px;">
              <col>
            </colgroup>
            <thead>
              <tr>
                <th class="col-seq">연번</th>
                <th class="col-id">학번</th>
                <th class="col-name">이름</th>
                <th class="col-check">체크</th>
                <th class="col-remark">비고</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="5" class="no-students">수강 학생 없음</td></tr>`}
            </tbody>
          </table>
        </div>

        <div class="period-col-footer">
          <div class="footer-stat">
            <span class="stat-label">예상 출석:</span>
            <span class="stat-val highlight expected-count">${roster.expectedAttendance}명</span>
            <span class="stat-total">/ 배정 <span class="assigned-count">${roster.totalAssigned}</span>명</span>
          </div>
          <div class="footer-stats-grid">
            <div class="stat-grid-item ${roster.stats?.saenggyeol ? 'has-count' : ''}" data-stat-key="saenggyeol">
              <span class="sg-label">출석인정(생리):</span>
              <span class="sg-val">${roster.stats ? roster.stats.saenggyeol : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.cheheom ? 'has-count' : ''}" data-stat-key="cheheom">
              <span class="sg-label">출석인정(체험):</span>
              <span class="sg-val">${roster.stats ? roster.stats.cheheom : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.gyeongjosa ? 'has-count' : ''}" data-stat-key="gyeongjosa">
              <span class="sg-label">출석인정(경조사):</span>
              <span class="sg-val">${roster.stats ? roster.stats.gyeongjosa : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.jeonyeom ? 'has-count' : ''}" data-stat-key="jeonyeom">
              <span class="sg-label">출석인정(전염병):</span>
              <span class="sg-val">${roster.stats ? roster.stats.jeonyeom : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.jilbyeong ? 'has-count' : ''}" data-stat-key="jilbyeong">
              <span class="sg-label">질병:</span>
              <span class="sg-val">${roster.stats ? roster.stats.jilbyeong : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.gita ? 'has-count' : ''}" data-stat-key="gita">
              <span class="sg-label">기타:</span>
              <span class="sg-val">${roster.stats ? roster.stats.gita : 0}명</span>
            </div>
            <div class="stat-grid-item ${roster.stats?.miinjeong ? 'has-count' : ''}" data-stat-key="miinjeong">
              <span class="sg-label">미인정:</span>
              <span class="sg-val">${roster.stats ? roster.stats.miinjeong : 0}명</span>
            </div>
            <div class="stat-grid-item" data-stat-key="inroom" style="color: #1d4ed8; font-weight: 700;" title="예상 출석 중 특수학급(전환1·전환2 등)·파스·순회·위탁 등 교실에 없는 학생을 뺀 인원 (특수 학생도 정규수업이면 포함)">
              <span class="sg-label">※교실에 있어야 하는 학생:</span>
              <span class="sg-val inroom-count" style="color: #1d4ed8;">${roster.inRoomAttendance ?? roster.expectedAttendance}명</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }
};
