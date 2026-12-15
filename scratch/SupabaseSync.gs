/**
 * ==========================================================
 * SupabaseSync.gs — 대입진학관리 원본 시트 → Supabase 미러 동기화 (1단계)
 * ----------------------------------------------------------
 * [안전 원칙]
 *  - 원본 시트는 "읽기만" 합니다. 어떤 셀·서식·시트도 수정하지 않습니다.
 *  - 기존 암호화 배포(Code.gs)와 완전히 독립적입니다. 기존 메뉴·함수는 그대로 동작합니다.
 *  - 함수·상수 이름은 모두 kcueSb / KCUE_SB 접두어(기존 전역 이름과 충돌 방지).
 *  - onOpen 을 새로 정의하지 않습니다(정의하면 기존 '🚀 대입 데이터 관리' 메뉴가 사라짐).
 *    대신 설치형 트리거로 '🔐 Supabase 동기화' 메뉴를 추가합니다.
 *
 * [보안 원칙]
 *  - service_role 키를 쓰지 않습니다. anon(publishable) 키 + 동기화 전용 토큰만 사용합니다.
 *    토큰은 서버에 SHA-256 해시로만 저장되고, 동기화 함수 외에는 아무 권한이 없습니다.
 *  - 접속 정보는 코드가 아니라 "사용자 속성(UserProperties)"에 저장합니다.
 *    → 다른 편집자는 볼 수 없고, 설정한 본인 계정으로만 동기화가 실행됩니다.
 *  - 서버는 허용된 원본 스프레드시트 ID에서 온 요청만 받습니다(시트 복사본에서 실행 차단).
 *  - 로그·오류 메시지·목록 화면에 토큰이나 키를 절대 출력하지 않습니다.
 *
 * [여러 Supabase 동시 운영]
 *  - 연결 대상을 이름(예: 운영, 테스트)으로 최대 5개까지 등록할 수 있습니다.
 *  - 동기화하면 시트를 한 번만 읽어서 등록된 모든 대상에 차례로 올립니다.
 *  - 대상마다 SQL 실행과 토큰 발급을 따로 해야 합니다(토큰은 프로젝트마다 다름).
 *
 * [최초 설정 순서] (대상 Supabase 마다 1~2 반복)
 *  1) 그 Supabase 의 SQL Editor 에서 kcue_supabase_phase1.sql 전체 실행
 *  2) 같은 곳에서  select kcue_private.rotate_sync_token();  → 64자리 토큰 복사(다시 볼 수 없음)
 *  3) 원본 시트 > 확장 프로그램 > Apps Script > 파일 추가(+) > 스크립트 > 이름 'SupabaseSync' > 이 내용 붙여넣기 > 저장
 *  4) 편집기 상단 함수 선택에서 kcueSbInstallMenu 실행 → 권한 승인
 *  5) 원본 시트 새로고침 → '🔐 Supabase 동기화' > '① 연결 대상 추가/수정' (대상마다 1회씩)
 *  6) '② 연결 테스트' → '③ 전체 시트 동기화'
 *
 * [권장 운영 순서]
 *  기존 '🚀 대입 데이터 관리 > 2. 일괄 배포'(수시 CE:DR 매칭 포함)를 먼저 실행한 뒤 동기화하면
 *  암호화 시트와 Supabase 데이터가 완전히 같아집니다.
 * ==========================================================
 */

const KCUE_SB_CONFIG = Object.freeze({
  // 동기화에서 제외할 시트 이름 (임시·메모 시트 등)
  EXCLUDE_SHEETS: [],
  // 한 번에 보내는 최대 행 수 / 최대 바이트 (Supabase anon 요청 시간제한 3초 이내 유지)
  CHUNK_MAX_ROWS: 200,
  CHUNK_MAX_BYTES: 600000,
  // Apps Script 실행 제한(6분) 대비 시간 예산
  TIME_BUDGET_MS: 270000,
  MAX_RETRIES: 3,
  MAX_TARGETS: 5,
  PROP_TARGETS: 'KCUE_SB_TARGETS',
  // 이전 버전(단일 대상) 속성 — 있으면 '기본' 대상으로 자동 이전
  LEGACY_PROP_URL: 'KCUE_SB_URL',
  LEGACY_PROP_KEY: 'KCUE_SB_ANON_KEY',
  LEGACY_PROP_TOKEN: 'KCUE_SB_SYNC_TOKEN',
  MENU_HANDLER: 'kcueSbOnOpen',
  SCHEDULE_HANDLER: 'kcueSbScheduledSync',
  // 대입 경쟁률 자료 (별도 스프레드시트, 읽기만 함). 서버에도 같은 학년도:ID 목록이 있어야 받아 줌
  COMP_SOURCES: [
    { year: 2027, id: '1Ca-XYbbwY0zYGfIlg-meGAe_Uz5x8MoL' },
    { year: 2026, id: '1ErHNAikfZntqvatkDXs6H6U4He_DRlek' },
    { year: 2025, id: '1xncObsqZabYoDbp-0NyucMDqlb1YfxyX' }
  ],
  COMP_CHUNK_MAX_ROWS: 2500,
  COMP_CHUNK_MAX_BYTES: 3000000,
  PROP_COMP_DONE: 'KCUE_SB_COMP_DONE'
});

// ==========================================================
// 메뉴
// ==========================================================

/** 편집기에서 1회 실행: 시트를 열 때 메뉴를 추가하는 설치형 트리거 등록 */
function kcueSbInstallMenu() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const exists = ScriptApp.getProjectTriggers()
    .some(function (t) { return t.getHandlerFunction() === KCUE_SB_CONFIG.MENU_HANDLER; });
  if (!exists) {
    ScriptApp.newTrigger(KCUE_SB_CONFIG.MENU_HANDLER).forSpreadsheet(ss).onOpen().create();
  }
  try { kcueSbOnOpen(); } catch (e) { /* 편집기에서 실행 시 UI 없음 → 시트 새로고침 시 메뉴 생성 */ }
  Logger.log('메뉴 트리거 준비 완료. 원본 시트를 새로고침하세요.');
}

function kcueSbOnOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔐 Supabase 동기화')
    .addItem('① 연결 대상 추가/수정', 'kcueSbSetup')
    .addItem('② 연결 테스트 (전체 대상)', 'kcueSbTest')
    .addSeparator()
    .addItem('③ 전체 시트 동기화 (전체 대상)', 'kcueSbSyncAllMenu')
    .addItem('④ 현재 시트만 동기화 (전체 대상)', 'kcueSbSyncActiveMenu')
    .addItem('⑤ 경쟁률 자료 동기화 (2025~2027, 전체 대상)', 'kcueSbCompSyncMenu')
    .addSeparator()
    .addItem('연결 대상 목록', 'kcueSbListTargetsMenu')
    .addItem('연결 대상 삭제', 'kcueSbRemoveTargetMenu')
    .addSeparator()
    .addItem('자동 동기화 켜기 (1시간마다)', 'kcueSbEnableSchedule')
    .addItem('자동 동기화 끄기', 'kcueSbDisableSchedule')
    .addToUi();
}

// ==========================================================
// 연결 대상 관리
// ==========================================================

function kcueSbSetup() {
  const ui = SpreadsheetApp.getUi();
  const targets = kcueSbReadTargets_();
  const existingNames = targets.map(function (t) { return t.name; });

  const name = kcueSbPrompt_(ui, '연결 대상 이름',
    '예: 운영, 테스트 (같은 이름을 입력하면 그 대상의 설정을 교체합니다)' +
    (existingNames.length ? '\n\n현재 등록: ' + existingNames.join(', ') : ''));
  if (name === null) return;
  if (!/^[가-힣A-Za-z0-9_\- ]{1,20}$/.test(name)) {
    ui.alert('이름은 한글/영문/숫자/공백/-/_ 로 20자 이내로 입력하세요.');
    return;
  }
  const isReplace = existingNames.indexOf(name) !== -1;
  if (!isReplace && targets.length >= KCUE_SB_CONFIG.MAX_TARGETS) {
    ui.alert('연결 대상은 최대 ' + KCUE_SB_CONFIG.MAX_TARGETS + '개까지 등록할 수 있습니다.');
    return;
  }

  const url = kcueSbPrompt_(ui, '[' + name + '] Supabase 프로젝트 URL', '예: https://abcdefgh.supabase.co');
  if (url === null) return;
  const cleanUrl = url.replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cleanUrl)) {
    ui.alert('URL 형식이 올바르지 않습니다.\n예: https://abcdefgh.supabase.co');
    return;
  }
  const dupUrl = targets.filter(function (t) { return t.url === cleanUrl && t.name !== name; })[0];
  if (dupUrl) {
    ui.alert("이 URL은 이미 '" + dupUrl.name + "' 대상으로 등록되어 있습니다.");
    return;
  }

  const key = kcueSbPrompt_(ui, '[' + name + '] anon(publishable) 키',
    'Supabase > Project Settings > API 의 anon public 키 (또는 sb_publishable_ 키)\n※ service_role / secret 키는 절대 넣지 마세요.');
  if (key === null) return;
  const keyCheck = kcueSbCheckApiKey_(key);
  if (!keyCheck.ok) {
    ui.alert(keyCheck.message);
    return;
  }

  const token = kcueSbPrompt_(ui, '[' + name + '] 동기화 토큰',
    '이 Supabase 의 SQL Editor 에서 select kcue_private.rotate_sync_token(); 결과 64자리');
  if (token === null) return;
  if (!/^[0-9a-f]{64}$/.test(token)) {
    ui.alert('동기화 토큰 형식이 올바르지 않습니다. (영문 소문자/숫자 64자리)');
    return;
  }

  // 저장 전 연결 확인 (잘못된 조합은 저장하지 않음)
  const candidate = { name: name, url: cleanUrl, key: key, token: token };
  try {
    kcueSbRpc_(candidate, 'kcue_sync_ping', { p_spreadsheet_id: SpreadsheetApp.getActiveSpreadsheet().getId() });
  } catch (e) {
    ui.alert('❌ 연결 확인 실패 — 저장하지 않았습니다.\n\n' + e.message);
    return;
  }

  const next = targets.filter(function (t) { return t.name !== name; });
  next.push(candidate);
  kcueSbWriteTargets_(next);
  ui.alert('✅ [' + name + '] 연결 대상을 ' + (isReplace ? '교체' : '추가') + '했습니다.\n(이 Google 계정의 사용자 속성에만 저장됩니다)\n\n현재 등록: ' +
    next.map(function (t) { return t.name; }).join(', '));
}

function kcueSbListTargetsMenu() {
  const ui = SpreadsheetApp.getUi();
  const targets = kcueSbReadTargets_();
  if (targets.length === 0) {
    ui.alert("등록된 연결 대상이 없습니다. '① 연결 대상 추가/수정'을 실행하세요.");
    return;
  }
  ui.alert('등록된 연결 대상 (' + targets.length + '개)\n\n' +
    targets.map(function (t) { return '• ' + t.name + ' — ' + t.url; }).join('\n') +
    '\n\n※ 키와 토큰은 보안상 표시하지 않습니다.');
}

function kcueSbRemoveTargetMenu() {
  const ui = SpreadsheetApp.getUi();
  const targets = kcueSbReadTargets_();
  if (targets.length === 0) {
    ui.alert('등록된 연결 대상이 없습니다.');
    return;
  }
  const name = kcueSbPrompt_(ui, '연결 대상 삭제',
    '삭제할 대상 이름을 입력하세요. (모두 삭제하려면 "전체")\n\n현재 등록: ' +
    targets.map(function (t) { return t.name; }).join(', '));
  if (name === null) return;

  if (name === '전체') {
    if (ui.alert('모든 연결 대상을 삭제할까요?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
    kcueSbWriteTargets_([]);
    ui.alert('모든 연결 대상을 삭제했습니다.');
    return;
  }
  const next = targets.filter(function (t) { return t.name !== name; });
  if (next.length === targets.length) {
    ui.alert("'" + name + "' 이름의 대상이 없습니다.");
    return;
  }
  kcueSbWriteTargets_(next);
  ui.alert("'" + name + "' 대상을 삭제했습니다.");
}

function kcueSbTest() {
  const ui = SpreadsheetApp.getUi();
  let targets;
  try {
    targets = kcueSbLoadTargets_();
  } catch (e) {
    ui.alert(e.message);
    return;
  }
  const ssId = SpreadsheetApp.getActiveSpreadsheet().getId();
  const lines = targets.map(function (t) {
    try {
      const res = kcueSbRpc_(t, 'kcue_sync_ping', { p_spreadsheet_id: ssId });
      return '✅ [' + t.name + '] 연결 성공 — 동기화된 시트 ' + res.synced_sheets + '개';
    } catch (e) {
      return '❌ [' + t.name + '] ' + e.message;
    }
  });
  ui.alert('연결 테스트 결과\n\n' + lines.join('\n'));
}

// ==========================================================
// 동기화 (메뉴 / 자동)
// ==========================================================

function kcueSbSyncAllMenu() {
  const ui = SpreadsheetApp.getUi();
  let targets;
  try { targets = kcueSbLoadTargets_(); } catch (e) { ui.alert(e.message); return; }
  const ok = ui.alert('전체 시트 동기화',
    '원본의 모든 시트를 아래 Supabase 에 동기화합니다.\n• ' +
    targets.map(function (t) { return t.name; }).join('\n• ') +
    '\n\n(원본 시트는 읽기만 하며 변경하지 않습니다)\n진행할까요?',
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  try {
    ui.alert(kcueSbFormatReport_(kcueSbSyncCore_(null)));
  } catch (e) {
    ui.alert('❌ 동기화 중단\n\n' + e.message);
  }
}

function kcueSbSyncActiveMenu() {
  const ui = SpreadsheetApp.getUi();
  const name = SpreadsheetApp.getActiveSheet().getName();
  if (KCUE_SB_CONFIG.EXCLUDE_SHEETS.indexOf(name) !== -1) {
    ui.alert("'" + name + "' 시트는 동기화 제외 목록에 있습니다.");
    return;
  }
  let targets;
  try { targets = kcueSbLoadTargets_(); } catch (e) { ui.alert(e.message); return; }
  const ok = ui.alert('현재 시트 동기화',
    "'" + name + "' 시트만 아래 Supabase 에 동기화할까요?\n• " +
    targets.map(function (t) { return t.name; }).join('\n• '),
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  try {
    ui.alert(kcueSbFormatReport_(kcueSbSyncCore_(name)));
  } catch (e) {
    ui.alert('❌ 동기화 중단\n\n' + e.message);
  }
}

/** 시간 트리거용 (UI 없음). 실패 시 예외 → Google 이 트리거 실패 메일 발송 */
function kcueSbScheduledSync() {
  const report = kcueSbSyncCore_(null);
  Logger.log(kcueSbFormatReport_(report));
  const failedTargets = report.targets.filter(function (t) { return t.failed.length > 0 || t.skipped.length > 0; });
  if (failedTargets.length > 0) {
    throw new Error('Supabase 동기화 일부 실패: ' + failedTargets.map(function (t) { return t.name; }).join(', '));
  }
}

function kcueSbEnableSchedule() {
  const ui = SpreadsheetApp.getUi();
  try { kcueSbLoadTargets_(); } catch (e) { ui.alert(e.message); return; }
  kcueSbRemoveTriggers_(KCUE_SB_CONFIG.SCHEDULE_HANDLER);
  ScriptApp.newTrigger(KCUE_SB_CONFIG.SCHEDULE_HANDLER).timeBased().everyHours(1).create();
  ui.alert('✅ 1시간마다 자동 동기화가 켜졌습니다.\n(이 Google 계정 권한으로, 등록된 모든 대상에 실행됩니다)');
}

function kcueSbDisableSchedule() {
  const n = kcueSbRemoveTriggers_(KCUE_SB_CONFIG.SCHEDULE_HANDLER);
  SpreadsheetApp.getUi().alert(n > 0 ? '자동 동기화를 껐습니다.' : '켜져 있는 자동 동기화가 없습니다.');
}

// ==========================================================
// 코어
// ==========================================================

/**
 * 시트를 한 번씩 읽어 등록된 모든 대상에 올립니다.
 * @param {string|null} onlySheetName null 이면 전체 시트
 */
function kcueSbSyncCore_(onlySheetName) {
  const targets = kcueSbLoadTargets_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('다른 동기화가 실행 중입니다. 잠시 후 다시 시도하세요.');
  }

  try {
    const started = Date.now();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const ssId = ss.getId();
    const tz = Session.getScriptTimeZone();
    const exclude = KCUE_SB_CONFIG.EXCLUDE_SHEETS;

    const sheets = ss.getSheets().filter(function (s) {
      const n = s.getName();
      return exclude.indexOf(n) === -1 && (!onlySheetName || n === onlySheetName);
    });
    if (onlySheetName && sheets.length === 0) {
      throw new Error("'" + onlySheetName + "' 시트를 찾을 수 없습니다.");
    }

    const report = {
      ms: 0,
      targets: targets.map(function (t) {
        return { name: t.name, ok: [], failed: [], skipped: [], retired: [] };
      })
    };

    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      const name = sheet.getName();

      if (Date.now() - started > KCUE_SB_CONFIG.TIME_BUDGET_MS) {
        report.targets.forEach(function (r) { r.skipped.push(name); });
        continue;
      }

      let payload;
      try {
        payload = kcueSbBuildSheet_(sheet, tz);
      } catch (e) {
        report.targets.forEach(function (r) { r.failed.push({ name: name, error: '시트 읽기 실패: ' + e.message }); });
        continue;
      }

      for (let t = 0; t < targets.length; t++) {
        const r = report.targets[t];
        if (Date.now() - started > KCUE_SB_CONFIG.TIME_BUDGET_MS) {
          r.skipped.push(name);
          continue;
        }
        try {
          r.ok.push(kcueSbSyncSheet_(targets[t], payload, ssId));
        } catch (e) {
          r.failed.push({ name: name, error: e.message });
        }
      }
    }

    // 전체 동기화가 그 대상에서 빠짐없이 성공했을 때만, 원본에서 사라진 시트를 그 대상에서 정리
    if (!onlySheetName) {
      const keep = ss.getSheets()
        .map(function (s) { return s.getName(); })
        .filter(function (n) { return exclude.indexOf(n) === -1; });
      for (let t = 0; t < targets.length; t++) {
        const r = report.targets[t];
        if (keep.length === 0 || r.failed.length > 0 || r.skipped.length > 0) continue;
        try {
          const res = kcueSbRpc_(targets[t], 'kcue_sync_retire', {
            p_spreadsheet_id: ssId,
            p_keep_sheet_names: keep
          });
          r.retired = (res && res.retired) || [];
        } catch (e) {
          r.failed.push({ name: '(삭제된 시트 정리)', error: e.message });
        }
      }
    }

    report.ms = Date.now() - started;
    return report;
  } finally {
    lock.releaseLock();
  }
}

/** 시트 1개를 대상 1곳에 동기화: begin → push(여러 번) → commit. 실패 시 abort(이전 데이터 유지) */
function kcueSbSyncSheet_(target, payload, ssId) {
  const batchId = kcueSbRpc_(target, 'kcue_sync_begin', {
    p_sheet_name: payload.name,
    p_spreadsheet_id: ssId,
    p_mode: payload.mode,
    p_header: payload.header,
    p_header2: payload.header2,
    p_expected_rows: payload.rows.length
  });
  if (typeof batchId !== 'string' || !batchId) {
    throw new Error('배치 시작 응답이 올바르지 않습니다.');
  }

  try {
    for (let i = 0; i < payload.chunks.length; i++) {
      kcueSbRpc_(target, 'kcue_sync_push', { p_batch_id: batchId, p_rows: payload.chunks[i] });
    }
    const res = kcueSbRpc_(target, 'kcue_sync_commit', { p_batch_id: batchId });
    return { name: payload.name, mode: payload.mode, rows: res && res.rows };
  } catch (e) {
    try { kcueSbRpc_(target, 'kcue_sync_abort', { p_batch_id: batchId }); } catch (ignore) { /* 서버가 1시간 뒤 자동 정리 */ }
    throw e;
  }
}

/**
 * 시트 → 전송 데이터
 *  - c : 정규화 원값 배열 (모든 시트)
 *  - o : 기존 executeEncryptedDeploy 가 암호화하던 행 객체와 동일 (수시/모의/가채점 계열)
 *  - d : 화면 표시값 배열 (그 외 평문 시트)
 * 완전히 빈 행은 보내지 않습니다(행 번호 r 은 원본 그대로 유지).
 */
function kcueSbBuildSheet_(sheet, tz) {
  const name = sheet.getName();
  const mode = kcueSbIsObjectSheet_(name) ? 'object' : 'plain';
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();

  if (lastRow < 1 || lastCol < 1) {
    return { name: name, mode: mode, header: [], header2: null, rows: [], chunks: [] };
  }

  const range = sheet.getRange(1, 1, lastRow, lastCol);
  const values = range.getValues();
  const display = mode === 'plain' ? range.getDisplayValues() : null;

  // ---- 기존 executeEncryptedDeploy 의 키 생성 규칙과 동일 ----
  const headers = values[0];
  const subHeaders = values.length > 1 ? values[1] : [];
  const isMockLike = name.indexOf('모의') !== -1 || name.indexOf('가채점') !== -1;
  const isTwoRowMockHeader = isMockLike &&
    subHeaders.some(function (s) { return /등급|표준점수|백분위|원점수|과목명/.test(String(s || '')); });

  const resolvedKeys = [];
  let currentTop = '';
  for (let j = 0; j < headers.length; j++) {
    const top = String(headers[j] || '').trim();
    if (top) currentTop = top;
    const sub = isTwoRowMockHeader ? String(subHeaders[j] || '').trim() : '';
    if (isTwoRowMockHeader && currentTop && sub) {
      resolvedKeys.push(currentTop + '_' + sub);
    } else if (top) {
      resolvedKeys.push(top);
    } else {
      resolvedKeys.push('col_' + j);
    }
  }
  const dataStartIdx = isTwoRowMockHeader ? 2 : 1;
  // ------------------------------------------------------------

  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const raw = values[i];
    const c = [];
    const obj = {};
    let hasData = false;
    for (let j = 0; j < headers.length; j++) {
      const val = raw[j];
      const formatted = kcueSbNorm_(val, tz);
      c.push(formatted);
      if (val !== '' && val !== null && val !== undefined) {
        hasData = true;
        obj[resolvedKeys[j]] = formatted;
      }
    }
    if (!hasData) continue;

    const row = { r: i + 1, c: c };
    if (mode === 'object' && i >= dataStartIdx) {
      if (isMockLike) obj.__row = c.slice();
      row.o = obj;
    }
    if (mode === 'plain') {
      row.d = display[i];
    }
    rows.push(row);
  }

  return {
    name: name,
    mode: mode,
    header: headers.map(function (v) { return kcueSbNorm_(v, tz); }),
    header2: isTwoRowMockHeader ? subHeaders.map(function (v) { return kcueSbNorm_(v, tz); }) : null,
    rows: rows,
    chunks: kcueSbChunk_(rows)
  };
}

/** 기존 암호화 배포 대상 판정과 같은 기준 (+ 가채점) */
function kcueSbIsObjectSheet_(name) {
  let list = [];
  try {
    if (typeof ENCRYPTED_SHEETS !== 'undefined' && Array.isArray(ENCRYPTED_SHEETS)) list = ENCRYPTED_SHEETS;
  } catch (e) { list = []; }
  return list.indexOf(name) !== -1 ||
    name.indexOf('수시') !== -1 ||
    name.indexOf('모의') !== -1 ||
    name.indexOf('가채점') !== -1;
}

/** 기존 배포와 같은 값 정규화: 날짜 → yyyy-MM-dd(스크립트 시간대) */
function kcueSbNorm_(v, tz) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  if (typeof v === 'number' && !isFinite(v)) return '';
  return v;
}

function kcueSbChunk_(rows) {
  const chunks = [];
  let cur = [];
  let bytes = 2;
  for (let i = 0; i < rows.length; i++) {
    const size = Utilities.newBlob(JSON.stringify(rows[i])).getBytes().length + 1;
    if (cur.length > 0 && (cur.length >= KCUE_SB_CONFIG.CHUNK_MAX_ROWS || bytes + size > KCUE_SB_CONFIG.CHUNK_MAX_BYTES)) {
      chunks.push(cur);
      cur = [];
      bytes = 2;
    }
    cur.push(rows[i]);
    bytes += size;
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

// ==========================================================
// 대입 경쟁률 자료 동기화 (다른 스프레드시트 → Supabase, 읽기만 함)
// ==========================================================

function kcueSbCompSyncMenu() {
  const ui = SpreadsheetApp.getUi();
  let targets;
  try { targets = kcueSbLoadTargets_(); } catch (e) { ui.alert(e.message); return; }
  const ok = ui.alert('경쟁률 자료 동기화',
    KCUE_SB_CONFIG.COMP_SOURCES.map(function (s) { return s.year + '학년도'; }).join(', ') +
    ' 경쟁률 자료를 아래 Supabase 에 올립니다.\n• ' +
    targets.map(function (t) { return t.name; }).join('\n• ') +
    '\n\n(경쟁률 스프레드시트는 읽기만 하며 변경하지 않습니다)\n진행할까요?',
    ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  try {
    ui.alert(kcueSbCompSyncCore_());
  } catch (e) {
    ui.alert('❌ 경쟁률 자료 동기화 중단\n\n' + e.message);
  }
}

function kcueSbCompSyncCore_() {
  const targets = kcueSbLoadTargets_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('다른 동기화가 실행 중입니다. 잠시 후 다시 시도하세요.');
  }
  try {
    const started = Date.now();
    const tz = Session.getScriptTimeZone();
    const lines = [];
    const props = PropertiesService.getUserProperties();
    let done = {};
    try { done = JSON.parse(props.getProperty(KCUE_SB_CONFIG.PROP_COMP_DONE) || '{}') || {}; } catch (e) { done = {}; }
    const recent = function (key) { return done[key] && Date.now() - done[key] < 60 * 60 * 1000; };
    let pending = 0;

    KCUE_SB_CONFIG.COMP_SOURCES.forEach(function (src) {
      // 1시간 안에 이미 올린 학년도·대상은 건너뜀 (시간 초과 후 다시 실행할 때 이어서 진행)
      const todo = targets.filter(function (t) { return !recent(t.url + '|' + src.year); });
      if (todo.length === 0) {
        lines.push('• ' + src.year + ' — 1시간 안에 이미 올림 (건너뜀)');
        return;
      }
      if (Date.now() - started > KCUE_SB_CONFIG.TIME_BUDGET_MS) {
        lines.push('• ' + src.year + ' — 시간 초과로 미실행');
        pending++;
        return;
      }
      let data;
      try {
        data = kcueSbBuildCompSheet_(src, tz);
      } catch (e) {
        lines.push('• ' + src.year + ' — [실패] 읽기: ' + e.message);
        return;
      }
      todo.forEach(function (t) {
        if (Date.now() - started > KCUE_SB_CONFIG.TIME_BUDGET_MS) {
          lines.push('• ' + src.year + ' [' + t.name + '] — 시간 초과로 미실행');
          pending++;
          return;
        }
        try {
          const res = kcueSbCompSyncOne_(t, src, data);
          lines.push('• ' + src.year + ' [' + t.name + '] — ' + (res && res.rows) + '행');
          done[t.url + '|' + src.year] = Date.now();
          props.setProperty(KCUE_SB_CONFIG.PROP_COMP_DONE, JSON.stringify(done));
        } catch (e) {
          lines.push('• ' + src.year + ' [' + t.name + '] — [실패] ' + e.message + ' (기존 자료 유지)');
        }
      });
    });

    return '경쟁률 자료 동기화 결과 (' + Math.round((Date.now() - started) / 1000) + '초)\n\n' + lines.join('\n') +
      (pending > 0 ? '\n\n⏱ 시간이 부족해 남은 것이 있습니다. ⑤를 한 번 더 실행하면 이어서 올립니다.' : '');
  } finally {
    lock.releaseLock();
  }
}

/** 경쟁률 스프레드시트에서 '대학명·지역·모집단위' 머리글이 있는 첫 시트를 읽음 */
function kcueSbBuildCompSheet_(src, tz) {
  const ss = SpreadsheetApp.openById(src.id);
  const sheets = ss.getSheets();
  for (let s = 0; s < sheets.length; s++) {
    const sh = sheets[s];
    const lastRow = sh.getLastRow();
    const lastCol = sh.getLastColumn();
    if (lastRow < 2 || lastCol < 1) continue;
    const header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v || '').trim(); });
    const has = function (n) { return header.indexOf(n) !== -1; };
    if (!has('대학명') || !has('지역') || !has('모집단위')) continue;

    const values = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const rows = [];
    for (let i = 0; i < values.length; i++) {
      const c = values[i].map(function (v) { return kcueSbNorm_(v, tz); });
      if (!c.some(function (v) { return v !== ''; })) continue;
      rows.push({ r: i + 2, c: c });
    }
    if (rows.length === 0) throw new Error('자료 행이 없습니다.');
    return { header: header, rows: rows };
  }
  throw new Error("'대학명·지역·모집단위' 머리글이 있는 시트를 찾지 못했습니다.");
}

function kcueSbCompSyncOne_(target, src, data) {
  const batchId = kcueSbRpc_(target, 'kcue_comp_begin', {
    p_spreadsheet_id: src.id,
    p_year: src.year,
    p_header: data.header,
    p_expected_rows: data.rows.length
  });
  if (typeof batchId !== 'string' || !batchId) {
    throw new Error('배치 시작 응답이 올바르지 않습니다.');
  }
  try {
    let cur = [];
    let bytes = 2;
    for (let i = 0; i < data.rows.length; i++) {
      const size = JSON.stringify(data.rows[i]).length * 3 + 1; // UTF-8 최대 3바이트로 넉넉히 추정
      if (cur.length > 0 && (cur.length >= KCUE_SB_CONFIG.COMP_CHUNK_MAX_ROWS || bytes + size > KCUE_SB_CONFIG.COMP_CHUNK_MAX_BYTES)) {
        kcueSbRpc_(target, 'kcue_comp_push', { p_batch_id: batchId, p_rows: cur });
        cur = [];
        bytes = 2;
      }
      cur.push(data.rows[i]);
      bytes += size;
    }
    if (cur.length > 0) kcueSbRpc_(target, 'kcue_comp_push', { p_batch_id: batchId, p_rows: cur });
    return kcueSbRpc_(target, 'kcue_comp_commit', { p_batch_id: batchId });
  } catch (e) {
    try { kcueSbRpc_(target, 'kcue_comp_abort', { p_batch_id: batchId }); } catch (ignore) { /* 서버가 1시간 뒤 자동 정리 */ }
    throw e;
  }
}

// ==========================================================
// 설정 저장소 (UserProperties)
// ==========================================================

function kcueSbReadTargets_() {
  const p = PropertiesService.getUserProperties();
  let targets = [];
  const raw = p.getProperty(KCUE_SB_CONFIG.PROP_TARGETS);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        targets = parsed.filter(function (t) {
          return t && typeof t.name === 'string' && typeof t.url === 'string' &&
            typeof t.key === 'string' && typeof t.token === 'string';
        });
      }
    } catch (e) {
      targets = [];
    }
  }

  // 이전 버전(단일 대상) 설정이 남아 있으면 '기본' 대상으로 1회 이전
  const legacyUrl = p.getProperty(KCUE_SB_CONFIG.LEGACY_PROP_URL);
  const legacyKey = p.getProperty(KCUE_SB_CONFIG.LEGACY_PROP_KEY);
  const legacyToken = p.getProperty(KCUE_SB_CONFIG.LEGACY_PROP_TOKEN);
  if (legacyUrl && legacyKey && legacyToken) {
    const already = targets.some(function (t) { return t.url === legacyUrl; });
    if (!already && targets.length < KCUE_SB_CONFIG.MAX_TARGETS) {
      targets.push({ name: '기본', url: legacyUrl, key: legacyKey, token: legacyToken });
      p.setProperty(KCUE_SB_CONFIG.PROP_TARGETS, JSON.stringify(targets));
    }
    p.deleteProperty(KCUE_SB_CONFIG.LEGACY_PROP_URL);
    p.deleteProperty(KCUE_SB_CONFIG.LEGACY_PROP_KEY);
    p.deleteProperty(KCUE_SB_CONFIG.LEGACY_PROP_TOKEN);
  }
  return targets;
}

function kcueSbWriteTargets_(targets) {
  const p = PropertiesService.getUserProperties();
  if (!targets || targets.length === 0) {
    p.deleteProperty(KCUE_SB_CONFIG.PROP_TARGETS);
  } else {
    p.setProperty(KCUE_SB_CONFIG.PROP_TARGETS, JSON.stringify(targets));
  }
}

function kcueSbLoadTargets_() {
  const targets = kcueSbReadTargets_();
  if (targets.length === 0) {
    throw new Error("이 Google 계정에 등록된 Supabase 연결 대상이 없습니다. '① 연결 대상 추가/수정'을 먼저 실행하세요.");
  }
  return targets;
}

// ==========================================================
// 통신 헬퍼
// ==========================================================

/** Supabase RPC 호출. 429/5xx/네트워크 오류만 재시도, 인증 오류는 즉시 중단 */
function kcueSbRpc_(target, fn, body) {
  const url = target.url + '/rest/v1/rpc/' + fn;
  const headers = { apikey: target.key };
  if (/^eyJ/.test(target.key)) headers.Authorization = 'Bearer ' + target.key; // 레거시 JWT anon 키

  const payload = JSON.stringify(Object.assign({ p_token: target.token }, body));
  let lastErr = null;

  for (let attempt = 0; attempt <= KCUE_SB_CONFIG.MAX_RETRIES; attempt++) {
    if (attempt > 0) Utilities.sleep(Math.min(8000, 1000 * Math.pow(2, attempt - 1)));

    let res;
    try {
      res = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json; charset=utf-8',
        headers: headers,
        payload: payload,
        muteHttpExceptions: true,
        followRedirects: false
      });
    } catch (e) {
      lastErr = new Error(fn + ': 네트워크 오류');
      continue;
    }

    const code = res.getResponseCode();
    const text = res.getContentText();
    if (code >= 200 && code < 300) {
      if (!text) return null;
      try { return JSON.parse(text); } catch (e) { return text; }
    }

    lastErr = new Error(fn + ' 실패 (HTTP ' + code + '): ' + kcueSbErrMsg_(code, text));
    if (code === 429 || code >= 500) continue;
    throw lastErr;
  }
  throw lastErr;
}

/** 서버 오류 메시지만 추출 (요청 본문·토큰은 절대 포함하지 않음) */
function kcueSbErrMsg_(code, text) {
  let msg = '';
  try {
    const j = JSON.parse(text);
    msg = j.message || j.error || j.hint || '';
  } catch (e) {
    msg = String(text || '').slice(0, 200);
  }
  if (code === 401 || code === 403 || /unauthorized|not allowed|42501/i.test(msg)) {
    return '인증 거부 (' + msg + ') — 그 Supabase 에서 발급한 토큰·anon 키가 맞는지, 원본 시트에서 실행했는지 확인하세요.';
  }
  if (code === 404) {
    return '함수를 찾을 수 없음 — 그 Supabase 에서 kcue_supabase_phase1.sql 실행 여부를 확인하세요.';
  }
  return msg || '알 수 없는 오류';
}

/** anon/publishable 키만 허용. service_role/secret 키는 거부 */
function kcueSbCheckApiKey_(key) {
  if (/^sb_secret_/.test(key)) {
    return { ok: false, message: '❌ secret 키입니다. 보안상 사용할 수 없습니다.\nanon(publishable) 키를 입력하세요.' };
  }
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    return { ok: true };
  }
  const parts = key.split('.');
  if (parts.length === 3 && /^eyJ/.test(key)) {
    let role = '';
    try {
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      role = JSON.parse(Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString()).role || '';
    } catch (e) {
      return { ok: false, message: '키를 해석할 수 없습니다. 다시 복사해 주세요.' };
    }
    if (role !== 'anon') {
      return { ok: false, message: '❌ ' + (role || '알 수 없는') + ' 키입니다. 보안상 anon 키만 사용할 수 있습니다.' };
    }
    return { ok: true };
  }
  return { ok: false, message: '키 형식이 올바르지 않습니다. (anon 키는 eyJ… 로 시작)' };
}

function kcueSbPrompt_(ui, title, message) {
  const r = ui.prompt(title, message, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  const v = String(r.getResponseText() || '').trim();
  return v ? v : null;
}

function kcueSbRemoveTriggers_(handler) {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(t);
      n++;
    }
  });
  return n;
}

function kcueSbFormatReport_(report) {
  const allOk = report.targets.every(function (r) { return r.failed.length === 0 && r.skipped.length === 0; });
  const lines = [];
  lines.push(allOk ? '🎉 Supabase 동기화 완료' : '⚠️ Supabase 동기화 일부 미완료');
  lines.push('소요: ' + Math.round(report.ms / 1000) + '초');

  report.targets.forEach(function (r) {
    lines.push('');
    lines.push('━━ [' + r.name + '] 성공 ' + r.ok.length + ' · 실패 ' + r.failed.length +
      (r.skipped.length ? ' · 미실행 ' + r.skipped.length : '') + ' ━━');
    r.ok.forEach(function (o) {
      lines.push('• ' + o.name + ' — ' + o.rows + '행 (' + (o.mode === 'object' ? '객체' : '평문') + ')');
    });
    r.failed.forEach(function (f) {
      lines.push('• [실패] ' + f.name + ' — ' + f.error + ' (기존 데이터 유지)');
    });
    if (r.skipped.length > 0) {
      lines.push('• [시간 초과로 미실행] ' + r.skipped.join(', ') + ' → 다시 실행하거나 ④로 개별 동기화');
    }
    if (r.retired && r.retired.length > 0) {
      lines.push('• [원본에서 삭제되어 정리] ' + r.retired.join(', '));
    }
  });
  return lines.join('\n');
}
