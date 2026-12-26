/**
 * HomeroomRollbookView - 원적학급(담임용) 주간 출석부 렌더링 뷰
 * 담임교사가 자신의 학급 학생 전체의 주간 출결(조례~종례)을 한눈에 조회·수정합니다.
 *
 * 지원 기능:
 * - 조례('조'), 1~7교시, 종례('종') 세션 지원
 * - 수요일 5~6교시 창체('창') 시간 자동 음영 처리
 * - 이동수업 교과(1~4, 7교시)는 학생별 배정 교실 시간표 연동
 * - 출결 상태(병, 생, 체, 경, 전, 미, 기) 50% 진한 음영 표시
 * - 출결 순환: [빈값] -> 병 -> 인(생리) -> 인(체험) -> 인(경조사) -> 인(전염병) -> 미 -> 기 -> [빈값]
 * - 하단 일별 출석/결석 집계 행 제공
 */

import { RollbookModel, AcademicConfig, escapeHtml } from '../models.js';

export const HomeroomRollbookView = {

  render(allStudents, holidaysMap, selectedBans, weekObj, options = {}) {
    if (!selectedBans || selectedBans.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-icon">🏫</div>
          <div class="empty-title">선택된 학급이 없습니다.</div>
          <div class="empty-desc">상단 학급 필터에서 조회할 학급을 선택해주세요.</div>
        </div>
      `;
    }

    if (!weekObj || !weekObj.days || weekObj.days.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-icon">📅</div>
          <div class="empty-title">선택된 주차 정보가 없습니다.</div>
        </div>
      `;
    }

    const days = weekObj.days;
    const part1Days = days.slice(0, 3); // 월, 화, 수
    const part2Days = days.slice(3);    // 목, 금
    const parts = [part1Days, part2Days].filter(p => p.length > 0);

    return selectedBans.map(ban => {
      const students = (allStudents || []).filter(s => s.ban === ban);
      students.sort((a, b) => a.num - b.num);

      return parts.map((pDays, pIdx) =>
        this._renderClassSheet(ban, students, holidaysMap, weekObj, options, pDays, pIdx + 1, parts.length)
      ).join('\n');
    }).join('\n');
  },

  _renderClassSheet(ban, students, holidaysMap, weekObj, options = {}, targetDays = null, partNum = 1, totalParts = 1) {
    const days = targetDays || weekObj.days; // [{ dateStr, dayOfWeek, label }, ...]

    // Build day/session columns header
    // Each day has: 조례('조'), 1..maxPeriod, 종례('종')
    let colGroupHtml = `
      <col class="col-seq" style="width: 30px;">
      <col class="col-num" style="width: 32px;">
      <col class="col-id" style="width: 44px;">
      <col class="col-name" style="width: 48px;">
      <col class="col-remark" style="width: 38px;">
    `;

    let headerTopRow = `
      <th rowspan="2" class="col-seq">No</th>
      <th rowspan="2" class="col-num">번호</th>
      <th rowspan="2" class="col-id">학번</th>
      <th rowspan="2" class="col-name">이름</th>
      <th rowspan="2" class="col-remark">비고</th>
    `;

    let headerBottomRow = '';

    const daySpecs = days.map(d => {
      const maxP = AcademicConfig.periodsPerDay[d.dayOfWeek] || 6;
      const periods = ['조'];
      for (let p = 1; p <= maxP; p++) periods.push(p);
      periods.push('종');

      return {
        day: d.dayOfWeek,
        dateStr: d.dateStr,
        label: d.displayDate || d.label || (d.dateStr ? d.dateStr.slice(5) : ''),
        periods
      };
    });

    daySpecs.forEach((spec, dIdx) => {
      const holidayLabel = (holidaysMap?.nonSchoolHolidays && holidaysMap.nonSchoolHolidays[spec.dateStr])
        ? String(holidaysMap.nonSchoolHolidays[spec.dateStr]).trim()
        : '';
      const schoolEventLabel = (holidaysMap?.schoolEvents && holidaysMap.schoolEvents[spec.dateStr])
        ? String(holidaysMap.schoolEvents[spec.dateStr]).trim()
        : '';
      const dayEventLabel = (holidaysMap?.fullDayEvents && holidaysMap.fullDayEvents[spec.dateStr])
        ? String(holidaysMap.fullDayEvents[spec.dateStr]).trim()
        : '';
      let periodEventLabel = '';
      if (!holidayLabel && !schoolEventLabel && !dayEventLabel && holidaysMap?.periodOverrides) {
        const prefix = `${spec.dateStr}.`;
        for (const [k, ov] of Object.entries(holidaysMap.periodOverrides)) {
          if (k.startsWith(prefix) && ov && ov.eventName) {
            periodEventLabel = String(ov.eventName).trim();
            break;
          }
        }
      }
      const hasHomeroomRule = (holidaysMap?.fullDayClassRules?.[spec.dateStr]?.mode === 'homeroom')
        || Object.entries(holidaysMap?.periodOverrides || {}).some(([k, ov]) => k.startsWith(`${spec.dateStr}.`) && ov?.type === 'homeroom');
      const displayEvent = holidayLabel || schoolEventLabel || dayEventLabel || periodEventLabel || (hasHomeroomRule ? '원적학급 수업' : '');
      const isNonSchool = RollbookModel.isNonSchoolHoliday(holidaysMap, spec.dateStr);
      const eventBadgeHtml = displayEvent
        ? ` <span style="font-size:10px;font-weight:700;color:${isNonSchool ? '#b91c1c' : '#0f766e'};">(${escapeHtml(displayEvent)})</span>`
        : '';

      headerTopRow += `
        <th colspan="${spec.periods.length + 1}" class="col-day-header col-day-end">
          ${spec.label} (${spec.day})${eventBadgeHtml}
        </th>
      `;

      spec.periods.forEach((p) => {
        headerBottomRow += `<th class="col-period-header">${p}</th>`;
        colGroupHtml += `<col class="col-period" style="width: 26px;">`;
      });
      headerBottomRow += `<th class="col-day-end col-reason-header">사유</th>`;
      colGroupHtml += `<col class="col-daily-reason">`;
    });

    // Student rows
    const showSpecialStudents = !!options.showSpecialStudents;
    const overridesMap = options.overridesMap || null;
    const registryMap = options.registryMap || null;
    const activeStudents = (students || []).filter(st =>
      days.some(d => RollbookModel.isStudentEnrolledOnDate(st, d.dateStr))
    );

    const rowsHtml = activeStudents.map((st, idx) => {
      const isSimpleEntrusted = Array.isArray(st.notes)
        ? days.length > 0 && days.every(d => RollbookModel.hasStudentMark(st, '위탁', d.dateStr))
        : (st.pRemark.includes('위탁') && !/자퇴|전출|유예/.test(st.pRemark));
      const isDarkRow = isSimpleEntrusted;
      const darkClass = isDarkRow ? 'row-dark-50' : '';

      let cellsHtml = '';

      daySpecs.forEach((spec, dIdx) => {
        const dayInfo = days[dIdx];
        const stGrade = RollbookModel.getStudentGrade(st);
        const isHoliday = RollbookModel.isNonSchoolHoliday(holidaysMap, dayInfo.dateStr, stGrade);

        spec.periods.forEach((p, pIdx) => {
          let cellText = '';
          let isTint = false;
          let isOverridden = false;
          let overrideCat = '';
          let origStatusText = '';
          let rawStatusValue = '';
          let isDocSubmitted = '';
          let isNoClass = false;
          let customTitle = '';

          const periodKey = p; // '조', 1..7, '종'
          const overrideKey = `${dayInfo.dateStr}_${periodKey}_${st.studentId}`;

          let status = null;

          const periodRule = RollbookModel.getPeriodClassRule(holidaysMap, dayInfo.dateStr, p, stGrade);
          const pOverride = periodRule.pOverride;
          const fdRule = periodRule.fdRule;

          const isWedBaseSlot = spec.day === '수' && (p === 5 || p === 6);
          const isWedChangcheOverridden = isWedBaseSlot && (
            (pOverride && !periodRule.changcheMark && (
              pOverride.type === 'swap' && !/^수[56]$/.test(pOverride.value || '')
              || pOverride.type === 'normal'
              || pOverride.type === 'exam'
              || pOverride.type === 'activity'
              || pOverride.type === 'cancelled'
              || (pOverride.type === 'homeroom' && (pOverride.isExam || (pOverride.scheduleKey && !/^수[56]$/.test(pOverride.scheduleKey))))
            ))
            || (!pOverride && fdRule && !periodRule.changcheMark && (
              (fdRule.mode === 'swap_day' && fdRule.value !== '수')
              || fdRule.mode === 'exam'
              || fdRule.mode === 'activity'
              || fdRule.mode === 'cancelled'
              || (fdRule.mode === 'homeroom' && (fdRule.isExam || (fdRule.swapDay && fdRule.swapDay !== '수')))
            ))
          );

          const swappedWedSlot = (typeof p === 'number')
            ? (pOverride?.type === 'swap' && /^수[56]$/.test(pOverride.value || '') ? pOverride.value
              : (pOverride?.type === 'homeroom' && /^수[56]$/.test(pOverride.scheduleKey || '') ? pOverride.scheduleKey
                : (!pOverride && (p === 5 || p === 6) && ((fdRule?.mode === 'swap_day' && fdRule.value === '수') || (fdRule?.mode === 'homeroom' && fdRule.swapDay === '수')) ? `수${p}` : '')))
            : '';

          const isEffectiveWedChangche = (isWedBaseSlot && !isWedChangcheOverridden) || !!swappedWedSlot;
          const timetableSlotKey = swappedWedSlot || (typeof p === 'number' ? `${spec.day}${p}` : '');
          const timetableChangcheMark = isEffectiveWedChangche
            ? RollbookModel.getChangcheShortMark(st.timetable?.[timetableSlotKey]?.subj)
            : '';
          const changcheMark = periodRule.changcheMark || timetableChangcheMark || (isEffectiveWedChangche ? '창' : '');

          if (isHoliday || periodRule.isCancelled) {
            isNoClass = true;
            cellText = '-';
            isTint = !isDarkRow;
            customTitle = isHoliday
              ? `휴일 (${periodRule.cancelLabel || '휴업일'})`
              : `수업 없음 (${periodRule.cancelLabel || 'F열 X'})`;
          } else if (p === '조' || p === '종') {
            const origStatus = RollbookModel.getStudentPeriodStatus(st, spec.day, p, dayInfo.dateStr, showSpecialStudents);
            origStatusText = origStatus.text || '';

            status = RollbookModel.getEffectiveStudentPeriodStatus(st, spec.day, p, dayInfo.dateStr, showSpecialStudents, overridesMap, registryMap);
            cellText = status.text;
            rawStatusValue = status.rawStatus || cellText;
            isTint = status.isShaded && !isDarkRow;
            isOverridden = status.isOverridden;
            overrideCat = status.category || '';
            if (status.docSubmitted) isDocSubmitted = 'doc-submitted';
          } else if (changcheMark) {
            const origStatus = RollbookModel.getStudentPeriodStatus(st, spec.day, p, dayInfo.dateStr, showSpecialStudents);
            status = RollbookModel.getEffectiveStudentPeriodStatus(st, spec.day, p, dayInfo.dateStr, showSpecialStudents, overridesMap, registryMap);

            if (origStatus.is50Dark || !origStatus.isPresent || (status && status.isRegistryPriority)) {
              origStatusText = origStatus.text || '';
              cellText = status.text;
              rawStatusValue = status.rawStatus || cellText;
              isTint = status.isShaded && !isDarkRow;
              isOverridden = status.isOverridden;
              overrideCat = status.category || '';
              if (status.docSubmitted) isDocSubmitted = 'doc-submitted';
            } else if (overridesMap && overridesMap.has(overrideKey)) {
              const rec = overridesMap.get(overrideKey);
              rawStatusValue = (rec.status || '').trim();
              if (rawStatusValue === '출석') rawStatusValue = '';
              cellText = RollbookModel.getStatusDisplayText(rawStatusValue);
              isTint = !!rawStatusValue && !isDarkRow;
              isOverridden = true;
              overrideCat = RollbookModel.getCategoryFromRawStatus(rawStatusValue);
              if (rec.docSubmitted) isDocSubmitted = 'doc-submitted';
            } else {
              origStatusText = changcheMark;
              cellText = changcheMark;
              rawStatusValue = changcheMark;
              isTint = !isDarkRow;
            }
          } else {
            const pNum = (typeof p === 'number') ? p : 0;
            const origStatus = RollbookModel.getStudentPeriodStatus(st, spec.day, pNum, dayInfo.dateStr, showSpecialStudents);
            origStatusText = origStatus.text || '';

            status = RollbookModel.getEffectiveStudentPeriodStatus(st, spec.day, pNum, dayInfo.dateStr, showSpecialStudents, overridesMap, registryMap);
            cellText = status.text;
            rawStatusValue = status.rawStatus || cellText;
            isTint = status.isShaded && !isDarkRow;
            isOverridden = status.isOverridden;
            overrideCat = status.category || '';
            if (status.docSubmitted) isDocSubmitted = 'doc-submitted';
          }

          const tintClass = isTint ? 'cell-tint-10' : '';
          const overriddenClass = isOverridden ? `cell-overridden status-${overrideCat}` : '';

          let cellBadge = '';
          let cellTitle = customTitle || '좌클릭: 출결 순환 | Shift+클릭: 역순환 | 우클릭: 직접 선택/전교시 일괄';
          let conflictClass = '';
          let registryClass = '';

          if (!isNoClass && status && status.hasConflict) {
            conflictClass = 'has-conflict';
            cellBadge = `<span class="cell-conflict-badge" title="[대장 우선 적용] 공식: ${escapeHtml(status.fullStatus || cellText)} | 현장 수업기록: ${escapeHtml(status.conflictOverrideStatus)} (상충)">⚡</span>`;
            cellTitle = `[공식 결석계 우선 적용: ${status.fullStatus || cellText}] 현장 기록(${status.conflictOverrideStatus})과 상충 | 클릭 시 변경 확인`;
          } else if (!isNoClass && status && status.isRegistryPriority) {
            registryClass = 'is-registry-approved';
            cellBadge = `<span class="cell-registry-badge" title="[대장 결석계 승인] ${escapeHtml(status.fullStatus || cellText)}">📑</span>`;
            cellTitle = `[공식 결석계 승인: ${status.fullStatus || cellText}] 증빙서류 확인 완료 | 클릭 시 변경 확인`;
          } else if (!isNoClass && status && status.isPendingMissing) {
            cellTitle = "[출결구분·사유 미입력] '미'로 임시 표시 (통계 제외) | 좌클릭·우클릭으로 출결 구분 지정 가능";
          }

          if (isNoClass) {
            cellsHtml += `
            <td class="period-cell period-no-class ${tintClass}"
                data-student-id="${escapeHtml(st.studentId)}"
                data-date="${escapeHtml(dayInfo.dateStr)}"
                data-period="${p}"
                title="${escapeHtml(cellTitle)}">
              -
            </td>`;
          } else {
            cellsHtml += `
            <td class="period-cell interactive-cell ${tintClass} ${overriddenClass} ${isDocSubmitted} ${registryClass} ${conflictClass}"
                data-action="attendance-cell"
                data-student-id="${escapeHtml(st.studentId)}"
                data-date="${escapeHtml(dayInfo.dateStr)}"
                data-period="${p}"
                data-ban="${escapeHtml(st.ban)}"
                data-num="${escapeHtml(st.num)}"
                data-name="${escapeHtml(st.name)}"
                data-room="${st.ban}반"
                data-original-status="${escapeHtml(origStatusText)}"
                data-current-status="${escapeHtml(rawStatusValue)}"
                data-is-registry="${status && status.isRegistryPriority ? '1' : '0'}"
                data-has-conflict="${status && status.hasConflict ? '1' : '0'}"
                data-conflict-override="${escapeHtml((status && status.conflictOverrideStatus) || '')}"
                title="${escapeHtml(cellTitle)}">
              ${escapeHtml(cellText) || '<span class="check-box-sm"></span>'}${cellBadge}
            </td>`;
          }
        });

        const dailyReason = RollbookModel.getDailyReason(st.studentId, dayInfo.dateStr, overridesMap, registryMap);
        cellsHtml += `
          <td class="col-daily-reason col-day-end interactive-reason-cell"
              data-action="daily-reason-cell"
              data-student-id="${escapeHtml(st.studentId)}"
              data-date="${escapeHtml(dayInfo.dateStr)}"
              data-ban="${escapeHtml(st.ban)}"
              data-num="${escapeHtml(st.num)}"
              data-name="${escapeHtml(st.name)}"
              data-reason="${escapeHtml(dailyReason)}"
              title="${dailyReason ? escapeHtml(dailyReason) + ' (클릭하여 사유 수정)' : '클릭하여 사유 입력'}">
            ${dailyReason ? `<span class="daily-reason-text">${escapeHtml(dailyReason)}</span>` : ''}
          </td>`;
      });

      const baseRemark = RollbookModel.getDisplayRemark(st.pRemark, days, showSpecialStudents, st);

      return `
        <tr class="homeroom-student-row ${darkClass}">
          <td class="col-seq">${idx + 1}</td>
          <td class="col-num">${st.num}</td>
          <td class="col-id">${escapeHtml(st.studentId)}</td>
          <td class="col-name">${escapeHtml(st.name)}</td>
          <td class="col-remark" data-student-id="${escapeHtml(st.studentId)}" data-base-remark="${escapeHtml(baseRemark)}">${escapeHtml(baseRemark)}</td>
          ${cellsHtml}
        </tr>
      `;
    }).join('');

    // Daily summary tfoot rows
    // 공휴일·휴업일(학교 안 가는 날)은 출석 인원·결석 등 집계를 비워 둠
    const presenceRowHtml = daySpecs.map((spec, dIdx) => {
      const dateStr = days[dIdx].dateStr;
      if (RollbookModel.isNonSchoolHoliday(holidaysMap, dateStr)) {
        return `<td colspan="${spec.periods.length + 1}" class="col-day-end stat-presence-cell" data-date="${dateStr}"></td>`;
      }
      const dayEnrolled = activeStudents.filter(st => RollbookModel.isStudentEnrolledOnDate(st, dateStr));
      const stats = this._calcDailyStats(dayEnrolled, spec.day, dateStr, overridesMap, showSpecialStudents, registryMap, holidaysMap);
      return `<td colspan="${spec.periods.length + 1}" class="col-day-end stat-presence-cell" data-date="${dateStr}">
        <span class="stat-main-num">${stats.present}명</span> <span class="stat-sub">/ ${dayEnrolled.length}명</span>
      </td>`;
    }).join('');

    const absenceRowHtml = daySpecs.map((spec, dIdx) => {
      const dateStr = days[dIdx].dateStr;
      if (RollbookModel.isNonSchoolHoliday(holidaysMap, dateStr)) {
        return `<td colspan="${spec.periods.length + 1}" class="col-day-end stat-absence-cell" data-date="${dateStr}"></td>`;
      }
      const dayEnrolled = activeStudents.filter(st => RollbookModel.isStudentEnrolledOnDate(st, dateStr));
      const stats = this._calcDailyStats(dayEnrolled, spec.day, dateStr, overridesMap, showSpecialStudents, registryMap, holidaysMap);
      const text = `결석 ${stats.absence} · 지각 ${stats.late} · 조퇴 ${stats.earlyLeave} · 결과 ${stats.classSkipped}`;
      const hasAny = (stats.absence + stats.late + stats.earlyLeave + stats.classSkipped) > 0;
      return `<td colspan="${spec.periods.length + 1}" class="col-day-end stat-absence-cell ${hasAny ? 'has-absence' : ''}" data-date="${days[dIdx].dateStr}">
        ${text}
      </td>`;
    }).join('');

    const weekTitle = (weekObj && weekObj.title) || (weekObj && weekObj.weekNum ? `2학기 ${weekObj.weekNum}주차` : (weekObj && weekObj.label) || '');
    const rangeText = (days && days.length > 0 ? `${days[0].displayDate || days[0].label} ~ ${days[days.length - 1].displayDate || days[days.length - 1].label}` : '');
    const dayRangeLabel = days.map(d => d.dayOfWeek).join('·');
    const pageBadge = totalParts > 1 ? ` · ${dayRangeLabel} (${partNum}/${totalParts})` : '';
    const periodDisplay = rangeText ? `${weekTitle} (${rangeText})${pageBadge}` : `${weekTitle}${pageBadge}`;
    const pendingWarningHtml = this._buildPendingMissingWarningHtml(
      students,
      (weekObj && Array.isArray(weekObj.days) && weekObj.days.length > 0) ? weekObj.days : days,
      holidaysMap,
      overridesMap,
      registryMap,
      showSpecialStudents
    );

    return `
      <div class="rollbook-sheet homeroom-sheet ${partNum > 1 ? 'homeroom-sheet-part-next' : ''}" data-ban="${ban}" data-part="${partNum}">
        <div class="sheet-header">
          <div class="sheet-title-group" style="flex-wrap: wrap;">
            <h2 class="sheet-title">제 3 학년 ${ban} 반 주간 출석부</h2>
            ${pendingWarningHtml}
            <div class="sheet-subtitle">
              <span class="sheet-badge homeroom-badge">담임용</span>
              <span class="sheet-period-info">${periodDisplay}</span>
            </div>
          </div>
          <div class="sheet-meta">
            <span class="meta-item">재적: <strong>${days.length > 0 ? activeStudents.filter(st => RollbookModel.isStudentEnrolledOnDate(st, days[days.length - 1].dateStr)).length : activeStudents.length}명</strong></span>
            <span class="meta-item print-timestamp" data-timestamp=""></span>
          </div>
        </div>

        <div class="table-container">
          <table class="rollbook-table homeroom-table">
            <colgroup>
              ${colGroupHtml}
            </colgroup>
            <thead>
              <tr class="header-row-top">
                ${headerTopRow}
              </tr>
              <tr class="header-row-bottom">
                ${headerBottomRow}
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
            <tfoot>
              <tr class="stat-row stat-presence-row">
                <td colspan="5" class="stat-label">출석 인원</td>
                ${presenceRowHtml}
              </tr>
              <tr class="stat-row stat-absence-row">
                <td colspan="5" class="stat-label">결석·지각·조퇴·결과</td>
                ${absenceRowHtml}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  },

  /**
   * Calculate daily attendance statistics for a homeroom class on a specific date
   */
  _calcDailyStats(students, dayOfWeek, dateStr, overridesMap, showSpecialStudents, registryMap = null, holidaysMap = null) {
    let present = 0;
    let absence = 0;
    let late = 0;
    let earlyLeave = 0;
    let classSkipped = 0;

    (students || []).forEach(st => {
      const analysis = RollbookModel.analyzeDailyAttendance(st, dayOfWeek, dateStr, overridesMap, showSpecialStudents, registryMap, holidaysMap);
      if (analysis.isNormal) {
        present++;
      } else {
        if (analysis.isAbsence) absence++;
        if (analysis.isLate) late++;
        if (analysis.isEarlyLeave) earlyLeave++;
        if (analysis.isClassSkipped) classSkipped++;
      }
    });

    return { present, absence, late, earlyLeave, classSkipped };
  },

  /**
   * 주간 출석부 제목 오른쪽에 표시할 '출결구분·사유 미입력' 빨간색 경고 배지 HTML 생성
   */
  _buildPendingMissingWarningHtml(students, weekDays, holidaysMap, overridesMap, registryMap = null, showSpecialStudents = false) {
    const items = RollbookModel.collectHomeroomPendingMissing(
      students,
      weekDays,
      holidaysMap,
      overridesMap,
      registryMap,
      showSpecialStudents
    );
    if (!items || items.length === 0) return '';

    const detailList = items.map(it => `${it.label}(${it.dayOfWeek}) ${it.num}번 ${it.name}(${it.periods.join(',')})`);
    const preview = detailList.slice(0, 2).join(', ') + (detailList.length > 2 ? ` 외 ${detailList.length - 2}건` : '');
    const fullTitle = `출결구분·사유가 미입력된 상태입니다('미'로 표시, 통계 제외):\n${detailList.join('\n')}`;

    return `<span class="homeroom-pending-warning" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;background:#fef2f2;border:1px solid #fecaca;color:#dc2626;font-size:11.5px;font-weight:800;line-height:1.3;" title="${escapeHtml(fullTitle)}">⚠️ 출결구분·사유 미입력 상태 (${items.length}건 · 통계 제외: ${escapeHtml(preview)})</span>`;
  }
};
