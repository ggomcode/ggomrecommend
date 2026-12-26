<template>
  <div :class="ui.studentRoot">
    <!-- 헤더 -->
    <header :class="ui.header">
      <div :class="ui.headerInner">
        <div :class="ui.headerLeft">
          <div :class="ui.logo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 5H2v7l6.29 6.29c.94.94 2.48.94 3.42 0l3.58-3.58c.94-.94.94-2.48 0-3.42L9 5Z"/>
              <path d="M6 9.01V9"/>
            </svg>
          </div>
          <div :class="ui.headerTitles">
            <span :class="ui.schoolTag">{{ schoolName }}</span>
            <h1 :class="ui.pageTitle">수능응시 · 수시/정시 원서접수계획 등록</h1>
          </div>
        </div>
        <div :class="ui.headerRight">
          <button @click="$router.push('/select-system')" :class="ui.btnGhost">🏠 포털</button>
          <button @click="$router.push('/calendar')" class="flex items-center gap-1" :class="ui.btnGhost" title="학사일정 & 대입 캘린더">📅 캘린더</button>
          <button @click="handleLogout" :class="ui.btnGhost">로그아웃</button>
        </div>
      </div>
      <!-- 학생 정보 바 -->
      <div :class="ui.studentBar">
        <span :class="ui.studentName">{{ auth.studentName }}</span>
        <span :class="ui.studentInfo">{{ auth.grade || 3 }}학년 {{ auth.classNo }}반 {{ auth.seqNo }}번 ({{ auth.studentCode }})</span>
      </div>
    </header>

    <!-- 로딩 -->
    <div v-if="isLoading" :class="ui.loading">
      <div :class="ui.spinner"></div>
      <p :class="ui.loadingText">데이터를 불러오는 중입니다...</p>
    </div>

    <!-- 이미 등록 완료된 경우: 완료 뷰 또는 빠른 수정 뷰 -->
    <div v-else-if="isCompleted" :class="ui.container">
      <!-- 1. 등록 완료 대시보드 카드 (isEditing === false) -->
      <div v-if="!isEditing" :class="ui.completedCard">
        <div :class="ui.completedIcon">✅</div>
        <h2 :class="ui.completedTitle">응시/원서접수 의향 등록 완료</h2>
        <p :class="ui.completedDate">{{ formatDate(survey.confirmed_at) }}에 등록되었습니다.</p>

        <div v-if="survey.history_count > 0" :class="ui.historyBadgeBar">
          <span :class="ui.historyCountBadge">🔄 총 {{ survey.history_count }}회 수정됨</span>
          <span class="text-xs text-slate-500">최근 수정: {{ formatDate(survey.last_modified_at) }}</span>
        </div>

        <div :class="ui.completedSummary">
          <!-- 1. 수능 -->
          <div :class="ui.summaryRow">
            <span :class="ui.summaryLabel">수능 응시</span>
            <span :class="ui.badge(survey.csat_intent === 'TAKE')">
              {{ survey.csat_intent === 'TAKE' ? '✔ 응시' : '✖ 미응시' }}
            </span>
          </div>
          <div v-if="survey.csat_intent === 'NO_TAKE'" :class="ui.summaryReason">
            사유: {{ survey.csat_no_take_reason || '-' }}
          </div>

          <!-- 2. (일반대/과기원) 수시 -->
          <div :class="ui.summaryRow">
            <span :class="ui.summaryLabel">(일반대·과기원) 수시</span>
            <span :class="ui.badge((survey.susi_general_intent || survey.susi_intent) === 'APPLY')">
              {{ (survey.susi_general_intent || survey.susi_intent) === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="(survey.susi_general_intent || survey.susi_intent) === 'NO_APPLY'" :class="ui.summaryReason">
            사유: {{ survey.susi_general_no_reason || survey.susi_no_apply_reason || '-' }}
          </div>

          <!-- 3. (일반대/과기원) 정시 -->
          <div :class="ui.summaryRow">
            <span :class="ui.summaryLabel">(일반대·과기원) 정시</span>
            <span :class="ui.badge((survey.jungsi_general_intent || survey.jungsi_intent || 'APPLY') === 'APPLY')">
              {{ (survey.jungsi_general_intent || survey.jungsi_intent || 'APPLY') === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="(survey.jungsi_general_intent || survey.jungsi_intent) === 'NO_APPLY'" :class="ui.summaryReason">
            사유: {{ survey.jungsi_general_no_reason || survey.jungsi_no_reason || '-' }}
          </div>

          <!-- 4. (전문대) 수시 -->
          <div :class="ui.summaryRow">
            <span :class="ui.summaryLabel">(전문대) 수시</span>
            <span :class="ui.badge((survey.susi_college_intent || 'APPLY') === 'APPLY')">
              {{ (survey.susi_college_intent || 'APPLY') === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="survey.susi_college_intent === 'NO_APPLY'" :class="ui.summaryReason">
            사유: {{ survey.susi_college_no_reason || '-' }}
          </div>

          <!-- 5. (전문대) 정시 -->
          <div :class="ui.summaryRow">
            <span :class="ui.summaryLabel">(전문대) 정시</span>
            <span :class="ui.badge((survey.jungsi_college_intent || 'APPLY') === 'APPLY')">
              {{ (survey.jungsi_college_intent || 'APPLY') === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="survey.jungsi_college_intent === 'NO_APPLY'" :class="ui.summaryReason">
            사유: {{ survey.jungsi_college_no_reason || '-' }}
          </div>
        </div>

        <!-- 확인서 출력 버튼 -->
        <div :class="ui.printActions">
          <button v-if="survey.csat_intent === 'NO_TAKE'" @click="printCsatForm" :class="[ui.btnPrint, ui.btnPrintCsat]">
            🖨️ 수능 미응시 확인서 출력
          </button>
          <button v-if="hasAnyNoApply" @click="printSusiForm" :class="[ui.btnPrint, ui.btnPrintSusi]">
            🖨️ 대입 원서 미접수 확인서 출력 (통합 1장)
          </button>
        </div>

        <!-- 수정 모드 진입 버튼 -->
        <button @click="startEditMode" :class="ui.btnEdit">
          ✏️ 등록 계획 변경/수정하기
        </button>

        <!-- 변경 이력 아코디언 -->
        <div v-if="survey.change_logs && survey.change_logs.length > 0" :class="ui.historySection">
          <button @click="showHistory = !showHistory" :class="ui.historyToggleBtn">
            <span>⏱️ 나의 변경 이력 ({{ survey.change_logs.length }}건)</span>
            <span>{{ showHistory ? '▲ 닫기' : '▼ 보기' }}</span>
          </button>

          <div v-if="showHistory" :class="ui.historyList">
            <div v-for="(log, idx) in survey.change_logs" :key="idx" :class="ui.historyItem">
              <div :class="ui.historyItemHeader">
                <span :class="ui.historyActor">{{ log.actor_name || '학생 본인' }}</span>
                <span :class="ui.historyTime">{{ formatDate(log.timestamp) }}</span>
              </div>
              <div v-if="log.type === 'INITIAL'" class="text-xs text-emerald-600 font-bold">
                🎉 {{ log.summary || '최초 등록 완료' }}
              </div>
              <div v-else :class="ui.historyChanges">
                <div v-for="(c, cIdx) in log.changes" :key="cIdx" :class="ui.historyChangeRow">
                  <span class="font-bold text-slate-700">[{{ c.field_name }}]</span>
                  <span class="text-slate-400 line-through">{{ c.from_label || c.from }}</span>
                  <span class="text-indigo-600 font-bold">➔ {{ c.to_label || c.to }}</span>
                  <span v-if="c.reason" class="text-xs text-slate-500">({{ c.reason }})</span>
                </div>
              </div>
              <div v-if="log.memo" class="text-xs text-slate-500 mt-1 italic">
                사유: {{ log.memo }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. 한눈에 보는 빠른 수정 폼 (isEditing === true) -->
      <div v-else :class="ui.editCard">
        <div :class="ui.editHeader">
          <h2 :class="ui.editTitle">✏️ 의향 조사 내용 수정</h2>
          <p :class="ui.editDesc">각 항목의 버튼을 선택하여 변경 후 [수정 내용 저장]을 눌러주세요. 수정 이력은 관리자/담임교사에게 기록됩니다.</p>
        </div>

        <!-- 1) 수능 응시 토글 -->
        <div :class="ui.editBox">
          <div :class="ui.editBoxHeader">
            <span :class="ui.editBoxNum">1</span>
            <span :class="ui.editBoxTitle">수능(대학수학능력시험) 응시</span>
          </div>
          <div :class="ui.toggleGroup">
            <button
              type="button"
              @click="form.csat_intent = 'TAKE'"
              :class="ui.toggle(form.csat_intent === 'TAKE')"
            >
              ✔ 응시합니다
            </button>
            <button
              type="button"
              @click="form.csat_intent = 'NO_TAKE'"
              :class="ui.toggle(form.csat_intent === 'NO_TAKE', true)"
            >
              ✖ 미응시합니다
            </button>
          </div>
          <div v-if="form.csat_intent === 'NO_TAKE'" :class="ui.editReasonArea">
            <div :class="ui.reasonChips">
              <button type="button" v-for="r in csatReasons" :key="r" @click="form.csat_no_take_reason = r"
                :class="ui.chip(form.csat_no_take_reason === r)">{{ r }}</button>
            </div>
            <input
              v-if="form.csat_no_take_reason === '기타'"
              v-model="form.csat_no_take_reason_detail"
              type="text"
              class="mt-2" :class="ui.input"
              placeholder="기타 미응시 사유 입력"
            />
          </div>
        </div>

        <!-- 2) (일반대·과기원) 수시 토글 -->
        <div :class="ui.editBox">
          <div :class="ui.editBoxHeader">
            <span :class="ui.editBoxNum">2</span>
            <span :class="ui.editBoxTitle">(일반대 · 과기원) 수시 원서접수</span>
          </div>
          <div :class="ui.toggleGroup">
            <button
              type="button"
              @click="form.susi_general_intent = 'APPLY'"
              :class="ui.toggle(form.susi_general_intent === 'APPLY')"
            >
              ✔ 접수합니다
            </button>
            <button
              type="button"
              @click="form.susi_general_intent = 'NO_APPLY'"
              :class="ui.toggle(form.susi_general_intent === 'NO_APPLY', true)"
            >
              ✖ 미접수합니다
            </button>
          </div>
          <div v-if="form.susi_general_intent === 'NO_APPLY'" :class="ui.editReasonArea">
            <div :class="ui.reasonChips">
              <button type="button" v-for="r in applyReasons" :key="r" @click="form.susi_general_no_reason = r"
                :class="ui.chip(form.susi_general_no_reason === r)">{{ r }}</button>
            </div>
            <input
              v-if="form.susi_general_no_reason === '기타'"
              v-model="form.susi_general_no_reason_detail"
              type="text"
              class="mt-2" :class="ui.input"
              placeholder="기타 미접수 사유 입력"
            />
          </div>
        </div>

        <!-- 3) (일반대·과기원) 정시 토글 -->
        <div :class="ui.editBox">
          <div :class="ui.editBoxHeader">
            <span :class="ui.editBoxNum">3</span>
            <span :class="ui.editBoxTitle">(일반대 · 과기원) 정시 원서접수</span>
          </div>
          <div :class="ui.toggleGroup">
            <button
              type="button"
              @click="form.jungsi_general_intent = 'APPLY'"
              :class="ui.toggle(form.jungsi_general_intent === 'APPLY')"
            >
              ✔ 접수합니다
            </button>
            <button
              type="button"
              @click="form.jungsi_general_intent = 'NO_APPLY'"
              :class="ui.toggle(form.jungsi_general_intent === 'NO_APPLY', true)"
            >
              ✖ 미접수합니다
            </button>
          </div>
          <div v-if="form.jungsi_general_intent === 'NO_APPLY'" :class="ui.editReasonArea">
            <div :class="ui.reasonChips">
              <button type="button" v-for="r in generalJungsiReasons" :key="r" @click="form.jungsi_general_no_reason = r"
                :class="ui.chip(form.jungsi_general_no_reason === r)">{{ r }}</button>
            </div>
            <input
              v-if="form.jungsi_general_no_reason === '기타'"
              v-model="form.jungsi_general_no_reason_detail"
              type="text"
              class="mt-2" :class="ui.input"
              placeholder="기타 미접수 사유 입력"
            />
          </div>
        </div>

        <!-- 4) (전문대) 수시 토글 -->
        <div :class="ui.editBox">
          <div :class="ui.editBoxHeader">
            <span :class="ui.editBoxNum">4</span>
            <span :class="ui.editBoxTitle">(전문대) 수시 원서접수</span>
          </div>
          <div :class="ui.toggleGroup">
            <button
              type="button"
              @click="form.susi_college_intent = 'APPLY'"
              :class="ui.toggle(form.susi_college_intent === 'APPLY')"
            >
              ✔ 접수합니다
            </button>
            <button
              type="button"
              @click="form.susi_college_intent = 'NO_APPLY'"
              :class="ui.toggle(form.susi_college_intent === 'NO_APPLY', true)"
            >
              ✖ 미접수합니다
            </button>
          </div>
          <div v-if="form.susi_college_intent === 'NO_APPLY'" :class="ui.editReasonArea">
            <div :class="ui.reasonChips">
              <button type="button" v-for="r in collegeApplyReasons" :key="r" @click="form.susi_college_no_reason = r"
                :class="ui.chip(form.susi_college_no_reason === r)">{{ r }}</button>
            </div>
            <input
              v-if="form.susi_college_no_reason === '기타'"
              v-model="form.susi_college_no_reason_detail"
              type="text"
              class="mt-2" :class="ui.input"
              placeholder="기타 미접수 사유 입력"
            />
          </div>
        </div>

        <!-- 5) (전문대) 정시 토글 -->
        <div :class="ui.editBox">
          <div :class="ui.editBoxHeader">
            <span :class="ui.editBoxNum">5</span>
            <span :class="ui.editBoxTitle">(전문대) 정시 원서접수</span>
          </div>
          <div :class="ui.toggleGroup">
            <button
              type="button"
              @click="form.jungsi_college_intent = 'APPLY'"
              :class="ui.toggle(form.jungsi_college_intent === 'APPLY')"
            >
              ✔ 접수합니다
            </button>
            <button
              type="button"
              @click="form.jungsi_college_intent = 'NO_APPLY'"
              :class="ui.toggle(form.jungsi_college_intent === 'NO_APPLY', true)"
            >
              ✖ 미접수합니다
            </button>
          </div>
          <div v-if="form.jungsi_college_intent === 'NO_APPLY'" :class="ui.editReasonArea">
            <div :class="ui.reasonChips">
              <button type="button" v-for="r in collegeJungsiReasons" :key="r" @click="form.jungsi_college_no_reason = r"
                :class="ui.chip(form.jungsi_college_no_reason === r)">{{ r }}</button>
            </div>
            <input
              v-if="form.jungsi_college_no_reason === '기타'"
              v-model="form.jungsi_college_no_reason_detail"
              type="text"
              class="mt-2" :class="ui.input"
              placeholder="기타 미접수 사유 입력"
            />
          </div>
        </div>

        <!-- 수정 사유 메모 -->
        <div class="mt-4" :class="ui.field">
          <label :class="ui.label">변경 사유 메모 (선택 사항)</label>
          <input type="text" v-model="form.edit_memo" :class="ui.input" placeholder="계획 변경 사유를 간략히 입력해 주세요 (예: 진로 변경으로 인한 미응시 전환 등)" />
        </div>

        <!-- 수정 저장 액션 버튼 -->
        <div :class="ui.editActions">
          <button @click="cancelEditMode" :class="ui.btnSecondary">취소</button>
          <button @click="saveEditSurvey" :disabled="submitting" :class="ui.btnPrimary">
            {{ submitting ? '저장 중...' : '💾 변경 사항 저장' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 최초 등록 위저드 (아직 한 번도 등록 안 한 학생) -->
    <div v-else :class="ui.container">
      <!-- 진행 스텝 표시 (총 7단계) -->
      <div :class="ui.steps">
        <div v-for="s in 7" :key="s" :class="ui.step">
          <div :class="ui.stepDot(step >= s, step === s)">{{ s }}</div>
          <span :class="ui.stepLabel(step >= s)">{{ stepLabels[s - 1] }}</span>
        </div>
      </div>

      <!-- Step 1: 수능 응시 여부 -->
      <div v-if="step === 1" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">📝 1. 수능(대학수학능력시험) 응시 여부</h2>
        <p :class="ui.stepDesc">2027대입 대학수학능력시험에 응시하시나요?</p>

        <div :class="ui.choiceGrid">
          <button
            @click="form.csat_intent = 'TAKE'"
            :class="ui.choiceCard(form.csat_intent === 'TAKE')"
          >
            <span :class="ui.choiceIcon">✅</span>
            <span :class="ui.choiceText">수능 응시합니다</span>
            <span :class="ui.choiceSub">수능에 접수하여 시험에 응시합니다.</span>
          </button>
          <button
            @click="form.csat_intent = 'NO_TAKE'"
            :class="ui.choiceCard(form.csat_intent === 'NO_TAKE', true)"
          >
            <span :class="ui.choiceIcon">❌</span>
            <span :class="ui.choiceText">수능 미응시합니다</span>
            <span :class="ui.choiceSub">수능에 응시하지 않겠습니다.</span>
          </button>
        </div>

        <!-- 미응시 사유 (미응시 선택 시) -->
        <div v-if="form.csat_intent === 'NO_TAKE'" :class="ui.reasonSection">
          <label :class="ui.label">수능 미응시 사유를 선택해 주세요</label>
          <div :class="ui.reasonChips">
            <button v-for="r in csatReasons" :key="r" @click="form.csat_no_take_reason = r"
              :class="ui.chip(form.csat_no_take_reason === r)">{{ r }}</button>
          </div>
          <textarea
            v-if="form.csat_no_take_reason === '기타'"
            v-model="form.csat_no_take_reason_detail"
            :class="ui.textarea"
            placeholder="기타 사유를 입력해 주세요..."
            rows="2"
          ></textarea>
        </div>

        <div :class="ui.navButtons">
          <button @click="cancelEditing" v-if="isEditing" :class="ui.btnSecondary">취소</button>
          <button @click="goStep(2)" :disabled="!form.csat_intent" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 2: (일반대 · 과기원) 수시 접수 여부 -->
      <div v-if="step === 2" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">📋 2. (일반대 · 과기원) 수시원서 접수 여부</h2>
        <p :class="ui.stepDesc">4년제 일반대학 및 과학기술원(KAIST, UNIST 등) 수시모집에 원서를 접수하시나요?</p>

        <div :class="ui.choiceGrid">
          <button
            @click="form.susi_general_intent = 'APPLY'"
            :class="ui.choiceCard(form.susi_general_intent === 'APPLY')"
          >
            <span :class="ui.choiceIcon">✅</span>
            <span :class="ui.choiceText">수시 접수합니다</span>
            <span :class="ui.choiceSub">일반대/과기원 수시원서를 접수할 예정입니다.</span>
          </button>
          <button
            @click="form.susi_general_intent = 'NO_APPLY'"
            :class="ui.choiceCard(form.susi_general_intent === 'NO_APPLY', true)"
          >
            <span :class="ui.choiceIcon">❌</span>
            <span :class="ui.choiceText">수시 미접수합니다</span>
            <span :class="ui.choiceSub">일반대/과기원 수시원서를 접수하지 않겠습니다.</span>
          </button>
        </div>

        <div v-if="form.susi_general_intent === 'NO_APPLY'" :class="ui.reasonSection">
          <label :class="ui.label">미접수 사유를 선택해 주세요</label>
          <div :class="ui.reasonChips">
            <button v-for="r in applyReasons" :key="r" @click="form.susi_general_no_reason = r"
              :class="ui.chip(form.susi_general_no_reason === r)">{{ r }}</button>
          </div>
          <textarea
            v-if="form.susi_general_no_reason === '기타'"
            v-model="form.susi_general_no_reason_detail"
            :class="ui.textarea"
            placeholder="기타 사유를 입력해 주세요..."
            rows="2"
          ></textarea>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(1)" :class="ui.btnSecondary">← 이전</button>
          <button @click="goStep(3)" :disabled="!form.susi_general_intent" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 3: (일반대 · 과기원) 정시 접수 여부 -->
      <div v-if="step === 3" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">🎯 3. (일반대 · 과기원) 정시원서 접수 여부</h2>
        <p :class="ui.stepDesc">4년제 일반대학 및 과학기술원 정시모집(가/나/다군)에 원서를 접수할 예정인가요?</p>

        <div :class="ui.choiceGrid">
          <button
            @click="form.jungsi_general_intent = 'APPLY'"
            :class="ui.choiceCard(form.jungsi_general_intent === 'APPLY')"
          >
            <span :class="ui.choiceIcon">✅</span>
            <span :class="ui.choiceText">정시 접수합니다</span>
            <span :class="ui.choiceSub">일반대/과기원 정시모집 원서를 접수할 예정입니다.</span>
          </button>
          <button
            @click="form.jungsi_general_intent = 'NO_APPLY'"
            :class="ui.choiceCard(form.jungsi_general_intent === 'NO_APPLY', true)"
          >
            <span :class="ui.choiceIcon">❌</span>
            <span :class="ui.choiceText">정시 미접수합니다</span>
            <span :class="ui.choiceSub">일반대/과기원 정시원서를 접수하지 않겠습니다.</span>
          </button>
        </div>

        <div v-if="form.jungsi_general_intent === 'NO_APPLY'" :class="ui.reasonSection">
          <label :class="ui.label">미접수 사유를 선택해 주세요</label>
          <div :class="ui.reasonChips">
            <button v-for="r in generalJungsiReasons" :key="r" @click="form.jungsi_general_no_reason = r"
              :class="ui.chip(form.jungsi_general_no_reason === r)">{{ r }}</button>
          </div>
          <textarea
            v-if="form.jungsi_general_no_reason === '기타'"
            v-model="form.jungsi_general_no_reason_detail"
            :class="ui.textarea"
            placeholder="기타 사유를 입력해 주세요..."
            rows="2"
          ></textarea>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(2)" :class="ui.btnSecondary">← 이전</button>
          <button @click="goStep(4)" :disabled="!form.jungsi_general_intent" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 4: (전문대) 수시 접수 여부 -->
      <div v-if="step === 4" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">🏫 4. (전문대) 수시원서 접수 여부</h2>
        <p :class="ui.stepDesc">전문대학 수시모집(1차/2차)에 원서를 접수하시나요?</p>

        <div :class="ui.choiceGrid">
          <button
            @click="form.susi_college_intent = 'APPLY'"
            :class="ui.choiceCard(form.susi_college_intent === 'APPLY')"
          >
            <span :class="ui.choiceIcon">✅</span>
            <span :class="ui.choiceText">전문대 수시 접수합니다</span>
            <span :class="ui.choiceSub">전문대학 수시모집 원서를 접수할 예정입니다.</span>
          </button>
          <button
            @click="form.susi_college_intent = 'NO_APPLY'"
            :class="ui.choiceCard(form.susi_college_intent === 'NO_APPLY', true)"
          >
            <span :class="ui.choiceIcon">❌</span>
            <span :class="ui.choiceText">전문대 수시 미접수합니다</span>
            <span :class="ui.choiceSub">전문대학 수시원서를 접수하지 않겠습니다.</span>
          </button>
        </div>

        <div v-if="form.susi_college_intent === 'NO_APPLY'" :class="ui.reasonSection">
          <label :class="ui.label">미접수 사유를 선택해 주세요</label>
          <div :class="ui.reasonChips">
            <button v-for="r in collegeApplyReasons" :key="r" @click="form.susi_college_no_reason = r"
              :class="ui.chip(form.susi_college_no_reason === r)">{{ r }}</button>
          </div>
          <textarea
            v-if="form.susi_college_no_reason === '기타'"
            v-model="form.susi_college_no_reason_detail"
            :class="ui.textarea"
            placeholder="기타 사유를 입력해 주세요..."
            rows="2"
          ></textarea>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(3)" :class="ui.btnSecondary">← 이전</button>
          <button @click="goStep(5)" :disabled="!form.susi_college_intent" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 5: (전문대) 정시 접수 여부 -->
      <div v-if="step === 5" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">🏢 5. (전문대) 정시원서 접수 여부</h2>
        <p :class="ui.stepDesc">전문대학 정시모집에 원서를 접수할 예정인가요?</p>

        <div :class="ui.choiceGrid">
          <button
            @click="form.jungsi_college_intent = 'APPLY'"
            :class="ui.choiceCard(form.jungsi_college_intent === 'APPLY')"
          >
            <span :class="ui.choiceIcon">✅</span>
            <span :class="ui.choiceText">전문대 정시 접수합니다</span>
            <span :class="ui.choiceSub">전문대학 정시모집 원서를 접수할 예정입니다.</span>
          </button>
          <button
            @click="form.jungsi_college_intent = 'NO_APPLY'"
            :class="ui.choiceCard(form.jungsi_college_intent === 'NO_APPLY', true)"
          >
            <span :class="ui.choiceIcon">❌</span>
            <span :class="ui.choiceText">전문대 정시 미접수합니다</span>
            <span :class="ui.choiceSub">전문대학 정시원서를 접수하지 않겠습니다.</span>
          </button>
        </div>

        <div v-if="form.jungsi_college_intent === 'NO_APPLY'" :class="ui.reasonSection">
          <label :class="ui.label">미접수 사유를 선택해 주세요</label>
          <div :class="ui.reasonChips">
            <button v-for="r in collegeJungsiReasons" :key="r" @click="form.jungsi_college_no_reason = r"
              :class="ui.chip(form.jungsi_college_no_reason === r)">{{ r }}</button>
          </div>
          <textarea
            v-if="form.jungsi_college_no_reason === '기타'"
            v-model="form.jungsi_college_no_reason_detail"
            :class="ui.textarea"
            placeholder="기타 사유를 입력해 주세요..."
            rows="2"
          ></textarea>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(4)" :class="ui.btnSecondary">← 이전</button>
          <button @click="goStep(6)" :disabled="!form.jungsi_college_intent" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 6: 전자 서명 -->
      <div v-if="step === 6" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">✍️ 6. 전자 서명</h2>
        <p :class="ui.stepDesc">학생 및 보호자의 서명을 입력해 주세요. (종이 수기 서명을 원하시면 건너뛸 수 있습니다.)</p>

        <!-- 보호자 성명 -->
        <div :class="ui.field">
          <label :class="ui.label">보호자 성명</label>
          <input type="text" v-model="form.parent_name" :class="ui.input" placeholder="보호자 성명을 입력해 주세요" />
        </div>

        <!-- 학생 서명 -->
        <div :class="ui.sigSection">
          <div :class="ui.sigHeader">
            <span :class="ui.sigTitle">학생 서명</span>
            <button @click="clearCanvas('student')" :class="ui.btnClear">지우기</button>
          </div>
          <!-- 흰 종이 바탕: 강제 다크 모드에서도 서명이 보이게 (utils/sigPaper.js) -->
          <div class="relative">
            <canvas :ref="paintSigPaper" aria-hidden="true" class="absolute inset-0 w-full h-full rounded-[14px] pointer-events-none"></canvas>
            <canvas
              ref="studentCanvasRef"
              :class="ui.sigCanvas"
              @mousedown="startDraw($event, 'student')"
              @mousemove="draw($event, 'student')"
              @mouseup="endDraw('student')"
              @mouseleave="endDraw('student')"
              @touchstart.prevent="startDrawTouch($event, 'student')"
              @touchmove.prevent="drawTouch($event, 'student')"
              @touchend="endDraw('student')"
            ></canvas>
          </div>
        </div>

        <!-- 보호자 서명 -->
        <div :class="ui.sigSection">
          <div :class="ui.sigHeader">
            <span :class="ui.sigTitle">보호자 서명</span>
            <button @click="clearCanvas('parent')" :class="ui.btnClear">지우기</button>
          </div>
          <!-- 흰 종이 바탕: 강제 다크 모드에서도 서명이 보이게 (utils/sigPaper.js) -->
          <div class="relative">
            <canvas :ref="paintSigPaper" aria-hidden="true" class="absolute inset-0 w-full h-full rounded-[14px] pointer-events-none"></canvas>
            <canvas
              ref="parentCanvasRef"
              :class="ui.sigCanvas"
              @mousedown="startDraw($event, 'parent')"
              @mousemove="draw($event, 'parent')"
              @mouseup="endDraw('parent')"
              @mouseleave="endDraw('parent')"
              @touchstart.prevent="startDrawTouch($event, 'parent')"
              @touchmove.prevent="drawTouch($event, 'parent')"
              @touchend="endDraw('parent')"
            ></canvas>
          </div>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(5)" :class="ui.btnSecondary">← 이전</button>
          <button @click="goStep(7)" :class="ui.btnPrimary">다음 →</button>
        </div>
      </div>

      <!-- Step 7: 확인 및 제출 -->
      <div v-if="step === 7" :class="ui.stepContent">
        <h2 :class="ui.stepTitle">📄 7. 등록 내용 최종 확인</h2>
        <p :class="ui.stepDesc">아래 내용을 확인한 후 제출해 주세요.</p>

        <div :class="ui.confirmCard">
          <!-- 수능 -->
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">수능 응시</span>
            <span :class="ui.badge(form.csat_intent === 'TAKE')">
              {{ form.csat_intent === 'TAKE' ? '✔ 응시' : '✖ 미응시' }}
            </span>
          </div>
          <div v-if="form.csat_intent === 'NO_TAKE'" :class="ui.confirmReason">
            사유: {{ finalCsatReason }}
          </div>

          <!-- (일반대/과기원) 수시 -->
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">(일반대·과기원) 수시</span>
            <span :class="ui.badge(form.susi_general_intent === 'APPLY')">
              {{ form.susi_general_intent === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="form.susi_general_intent === 'NO_APPLY'" :class="ui.confirmReason">
            사유: {{ finalGenSusiReason }}
          </div>

          <!-- (일반대/과기원) 정시 -->
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">(일반대·과기원) 정시</span>
            <span :class="ui.badge(form.jungsi_general_intent === 'APPLY')">
              {{ form.jungsi_general_intent === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="form.jungsi_general_intent === 'NO_APPLY'" :class="ui.confirmReason">
            사유: {{ finalGenJungsiReason }}
          </div>

          <!-- (전문대) 수시 -->
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">(전문대) 수시</span>
            <span :class="ui.badge(form.susi_college_intent === 'APPLY')">
              {{ form.susi_college_intent === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="form.susi_college_intent === 'NO_APPLY'" :class="ui.confirmReason">
            사유: {{ finalColSusiReason }}
          </div>

          <!-- (전문대) 정시 -->
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">(전문대) 정시</span>
            <span :class="ui.badge(form.jungsi_college_intent === 'APPLY')">
              {{ form.jungsi_college_intent === 'APPLY' ? '✔ 접수 예정' : '✖ 미접수' }}
            </span>
          </div>
          <div v-if="form.jungsi_college_intent === 'NO_APPLY'" :class="ui.confirmReason">
            사유: {{ finalColJungsiReason }}
          </div>

          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">보호자</span>
            <span :class="ui.confirmValue">{{ form.parent_name || '(미입력)' }}</span>
          </div>
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">학생 서명</span>
            <span :class="ui.confirmValue">{{ studentSigData ? '✔ 입력됨' : '미입력 (종이 제출)' }}</span>
          </div>
          <div :class="ui.confirmRow">
            <span :class="ui.confirmLabel">보호자 서명</span>
            <span :class="ui.confirmValue">{{ parentSigData ? '✔ 입력됨' : '미입력 (종이 제출)' }}</span>
          </div>
        </div>

        <div :class="ui.navButtons">
          <button @click="goStep(6)" :class="ui.btnSecondary">← 이전</button>
          <button @click="submitSurvey" :disabled="submitting" :class="ui.btnSubmit">
            {{ submitting ? '저장 중...' : '✅ 최종 등록 제출' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { paintSigPaper } from '../utils/sigPaper.js'
import { ref, reactive, computed, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useLoginStore } from '../stores/loginStore.js'
import { schoolName, fetchSchoolName } from '../utils/schoolConfig'
import { getMyIntentSurvey, upsertIntentSurvey, getStudentIdByCode } from '../api/examIntentApi'
import { printCsatNoTakeForm, printSusiNoApplyForm } from '../utils/printTemplates'
import { popup } from '../components/common/popup.js'

// ── 화면 모양 (Tailwind) ──
//  · 작은 휴대폰(480px 이하)이 기본, xs: = 481px 이상
//  · 이 화면에서만 쓰는 값(1.5px 테두리, 14px 모서리, 색 그림자)은 대괄호로 둠
const SHADOW_CARD = 'shadow-[0_4px_24px_rgba(0,0,0,0.06)]'
const SHADOW_INDIGO = 'shadow-[0_2px_8px_rgba(99,102,241,0.3)]'
const TAP = '[-webkit-tap-highlight-color:transparent]'
const ui = {
  studentRoot: 'min-h-screen bg-linear-135 from-[#f0f4ff] to-[#e8ecf4] font-sans text-slate-800 antialiased',
  // 헤더
  header: 'sticky top-0 z-50 bg-white/92 backdrop-blur-lg border-b border-slate-400/20',
  headerInner: 'max-w-160 mx-auto px-5 py-3.5 flex items-center justify-between',
  headerLeft: 'flex items-center gap-2.5',
  logo: `size-9.5 rounded-xl bg-linear-135 from-indigo-500 to-violet-500 flex items-center justify-center text-white ${SHADOW_INDIGO}`,
  headerTitles: 'flex flex-col',
  schoolTag: 'text-10 font-extrabold text-indigo-500 tracking-[0.03em]',
  pageTitle: 'text-15 font-extrabold text-slate-800',
  headerRight: 'flex gap-1.5',
  btnGhost: 'text-11 xs:text-12 font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-1.25 xs:px-3 xs:py-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:bg-slate-200 hover:text-slate-800',
  studentBar: 'max-w-160 mx-auto px-5 pt-2 pb-3 flex items-center gap-2',
  studentName: 'text-14 font-extrabold text-slate-700',
  studentInfo: 'text-12 font-semibold text-slate-400',
  // 로딩
  loading: 'flex flex-col items-center justify-center px-5 py-20 gap-4',
  spinner: 'size-9 rounded-full border-3 border-slate-200 border-t-indigo-500 animate-spin',
  loadingText: 'text-14 text-slate-400 font-semibold',
  container: 'max-w-160 mx-auto p-4 xs:p-5',
  // 진행 단계
  steps: 'flex gap-1 mb-6 px-1',
  step: 'flex-1 flex flex-col items-center gap-1',
  stepDot: (active, current) => `size-8 rounded-full flex items-center justify-center text-13 font-extrabold transition-all duration-300 ${active ? `bg-indigo-500 text-white ${SHADOW_INDIGO}` : 'bg-slate-200 text-slate-400'}${current ? ' scale-115' : ''}`,
  stepLabel: (active) => `text-10 font-bold text-center ${active ? 'text-indigo-500' : 'text-slate-400'}`,
  // 단계 내용
  stepContent: `bg-white rounded-2xl xs:rounded-[20px] px-4.5 py-5.5 xs:px-6 xs:py-7 ${SHADOW_CARD} border border-slate-400/15`,
  stepTitle: 'text-17 xs:text-20 font-extrabold text-slate-800 mb-1.5',
  stepDesc: 'text-14 text-slate-500 font-medium mb-6 leading-normal',
  // 선택 카드
  choiceGrid: 'flex flex-col gap-3 mb-5',
  choiceCard: (selected, red = false) => `flex flex-col gap-1 p-4 xs:p-5 rounded-2xl cursor-pointer border-2 transition-all duration-250 text-left ${TAP} ${
    !selected ? `border-slate-200 bg-slate-50 ${red ? 'hover:border-red-500 hover:bg-red-50' : 'hover:border-indigo-500 hover:bg-indigo-50'}`
      : red ? 'border-red-500 bg-linear-135 from-red-50 to-red-100 shadow-[0_2px_12px_rgba(239,68,68,0.15)]'
        : 'border-indigo-500 bg-linear-135 from-indigo-50 to-indigo-100 shadow-[0_2px_12px_rgba(99,102,241,0.15)]'}`,
  choiceIcon: 'text-28',
  choiceText: 'text-base font-extrabold text-slate-800',
  choiceSub: 'text-12 font-medium text-slate-400',
  // 사유
  reasonSection: 'bg-slate-50 rounded-[14px] p-4 border border-slate-200 mb-4',
  label: 'block text-13 font-bold text-slate-600 mb-2.5',
  reasonChips: 'flex flex-wrap gap-2 mb-3',
  chip: (active) => `px-4 py-2 rounded-full text-13 font-bold border-[1.5px] cursor-pointer transition-all duration-200 ${TAP} ${active ? 'bg-indigo-500 text-white border-indigo-500 shadow-[0_2px_8px_rgba(99,102,241,0.25)]' : 'bg-white border-slate-200 text-slate-600'}`,
  textarea: 'w-full border-[1.5px] border-slate-200 rounded-xl p-3 text-14 resize-none outline-none transition-colors duration-200 focus:border-indigo-500',
  // 이동 버튼
  navButtons: 'flex gap-2.5 mt-6',
  btnPrimary: 'flex-1 p-3.5 rounded-[14px] text-15 font-extrabold bg-linear-135 from-indigo-500 to-violet-500 text-white border-none cursor-pointer transition-all duration-250 shadow-[0_2px_12px_rgba(99,102,241,0.3)] hover:-translate-y-px hover:shadow-[0_4px_16px_rgba(99,102,241,0.4)] disabled:opacity-50 disabled:cursor-not-allowed disabled:translate-y-0',
  btnSecondary: 'flex-[0.5] p-3.5 rounded-[14px] text-15 font-bold bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer transition-all duration-200 hover:bg-slate-200',
  btnSubmit: 'flex-1 p-4 rounded-[14px] text-base font-extrabold bg-linear-135 from-emerald-600 to-emerald-500 text-white border-none cursor-pointer transition-all duration-250 shadow-[0_2px_12px_rgba(5,150,105,0.3)] hover:-translate-y-px hover:shadow-[0_4px_16px_rgba(5,150,105,0.4)] disabled:opacity-50 disabled:cursor-not-allowed disabled:translate-y-0',
  // 서명
  field: 'mb-5',
  input: 'w-full px-4 py-3 border-[1.5px] border-slate-200 rounded-xl text-15 outline-none transition-colors duration-200 focus:border-indigo-500',
  sigSection: 'mb-5',
  sigHeader: 'flex items-center justify-between mb-2',
  sigTitle: 'text-14 font-bold text-slate-700',
  btnClear: 'text-12 font-bold text-red-500 bg-red-50 border border-red-200 px-3 py-1 rounded-lg cursor-pointer',
  sigCanvas: 'relative block w-full h-35 border-2 border-dashed border-slate-300 rounded-[14px] cursor-crosshair touch-none',
  // 최종 확인
  confirmCard: 'bg-slate-50 rounded-2xl p-5 border border-slate-200 mb-2',
  confirmRow: 'flex items-center justify-between py-2.5 border-b border-slate-200 last:border-b-0',
  confirmLabel: 'text-14 font-bold text-slate-600',
  confirmValue: 'text-14 font-semibold text-slate-500',
  confirmReason: 'text-12 text-slate-400 pt-1 pb-2 pl-2',
  // 등록 완료
  completedCard: `bg-white rounded-3xl px-7 py-9 ${SHADOW_CARD} text-center border border-slate-400/15`,
  completedIcon: 'text-56 mb-3',
  completedTitle: 'text-22 font-extrabold text-slate-800 mb-1.5',
  completedDate: 'text-13 text-slate-400 font-semibold mb-6',
  completedSummary: 'bg-slate-50 rounded-2xl px-5 py-4 text-left mb-6 border border-slate-200',
  summaryRow: 'flex items-center justify-between py-2',
  summaryLabel: 'text-14 font-bold text-slate-600',
  badge: (blue) => `text-13 font-extrabold px-3 py-1 rounded-full ${blue ? 'bg-indigo-50 text-indigo-600' : 'bg-red-50 text-red-600'}`,
  summaryReason: 'text-12 text-slate-400 pb-1.5 pl-1',
  printActions: 'flex flex-col gap-2.5 mb-4',
  btnPrint: 'w-full p-3.5 rounded-[14px] text-14 font-extrabold border-none cursor-pointer transition-all duration-200 text-white bg-linear-135',
  btnPrintCsat: 'from-orange-500 to-red-500',
  btnPrintSusi: 'from-violet-500 to-indigo-500',
  btnEdit: 'w-full p-3 rounded-xl text-14 font-bold bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer transition-all duration-200 hover:bg-slate-200',
  // 변경 이력
  historyBadgeBar: 'flex items-center justify-center gap-2 mb-4 flex-wrap',
  historyCountBadge: 'bg-violet-100 text-violet-700 text-12 font-extrabold px-2.5 py-0.75 rounded-full border border-violet-200',
  historySection: 'mt-5 border-t border-slate-200 pt-4 text-left',
  historyToggleBtn: 'w-full flex justify-between items-center bg-slate-50 border border-slate-200 rounded-[10px] px-3.5 py-2.5 text-13 font-bold text-slate-600 cursor-pointer transition-all duration-200 hover:bg-slate-100',
  historyList: 'mt-2.5 flex flex-col gap-2',
  historyItem: 'bg-slate-50 rounded-[10px] p-3 border border-slate-200',
  historyItemHeader: 'flex justify-between text-11 mb-1.5',
  historyActor: 'font-extrabold text-slate-600',
  historyTime: 'text-slate-400',
  historyChanges: 'flex flex-col gap-1 text-12',
  historyChangeRow: 'flex items-center gap-1.5 flex-wrap',
  // 빠른 수정
  editCard: `bg-white rounded-3xl px-6 py-7 ${SHADOW_CARD} border border-slate-400/15`,
  editHeader: 'mb-6',
  editTitle: 'text-20 font-extrabold text-slate-800 mb-1.5',
  editDesc: 'text-13 text-slate-500 font-medium leading-normal',
  editBox: 'bg-slate-50 rounded-2xl p-4 border-[1.5px] border-slate-200 mb-4',
  editBoxHeader: 'flex items-center gap-2 mb-3',
  editBoxNum: 'size-5.5 rounded-full bg-indigo-500 text-white flex items-center justify-center text-12 font-extrabold',
  editBoxTitle: 'text-14 font-extrabold text-slate-800',
  toggleGroup: 'grid grid-cols-2 gap-2',
  toggle: (active, no = false) => `px-3.5 py-3 rounded-xl text-13 font-extrabold border-[1.5px] cursor-pointer transition-all duration-200 ${TAP} ${
    !active ? 'bg-white border-slate-200 text-slate-500 hover:border-indigo-500 hover:bg-slate-50'
      : no ? 'bg-red-500 text-white border-red-500 shadow-[0_2px_8px_rgba(239,68,68,0.25)]'
        : 'bg-indigo-500 text-white border-indigo-500 shadow-[0_2px_8px_rgba(99,102,241,0.25)]'}`,
  editReasonArea: 'mt-3 pt-3 border-t border-dashed border-slate-300',
  editActions: 'flex gap-2.5 mt-6',
}

const nav = useRouter()
const auth = useLoginStore()

const isLoading = ref(true)
const step = ref(1)
const isCompleted = ref(false)
const isEditing = ref(false)
const submitting = ref(false)
const survey = ref(null)

const stepLabels = ['수능', '일반대 수시', '일반대 정시', '전문대 수시', '전문대 정시', '서명', '확인']

const csatReasons = ['수시 파이터', '기타']
const applyReasons = ['전문대 수시만 접수', '정시 파이터', '기타']
const generalJungsiReasons = ['수시 파이터', '전문대 정시만 지원', '기타']
const collegeApplyReasons = ['일반대 수시만 지원', '정시 파이터', '기타']
const collegeJungsiReasons = ['수시 파이터', '일반대 정시만 지원', '기타']

const form = reactive({
  csat_intent: null,
  csat_no_take_reason: null,
  csat_no_take_reason_detail: '',
  susi_general_intent: null,
  susi_general_no_reason: null,
  susi_general_no_reason_detail: '',
  jungsi_general_intent: null,
  jungsi_general_no_reason: null,
  jungsi_general_no_reason_detail: '',
  susi_college_intent: null,
  susi_college_no_reason: null,
  susi_college_no_reason_detail: '',
  jungsi_college_intent: null,
  jungsi_college_no_reason: null,
  jungsi_college_no_reason_detail: '',
  parent_name: '',
  edit_memo: ''
})

// 서명 캔버스 refs
const studentCanvasRef = ref(null)
const parentCanvasRef = ref(null)
const isDrawing = ref({ student: false, parent: false })
const studentSigData = ref(null)
const parentSigData = ref(null)

const finalCsatReason = computed(() => {
  if (form.csat_no_take_reason === '기타') return form.csat_no_take_reason_detail || '기타'
  return form.csat_no_take_reason || ''
})

const finalGenSusiReason = computed(() => {
  if (form.susi_general_no_reason === '기타') return form.susi_general_no_reason_detail || '기타'
  return form.susi_general_no_reason || ''
})

const finalGenJungsiReason = computed(() => {
  if (form.jungsi_general_no_reason === '기타') return form.jungsi_general_no_reason_detail || '기타'
  return form.jungsi_general_no_reason || ''
})

const finalColSusiReason = computed(() => {
  if (form.susi_college_no_reason === '기타') return form.susi_college_no_reason_detail || '기타'
  return form.susi_college_no_reason || ''
})

const finalColJungsiReason = computed(() => {
  if (form.jungsi_college_no_reason === '기타') return form.jungsi_college_no_reason_detail || '기타'
  return form.jungsi_college_no_reason || ''
})

// 원서 미접수 항목이 1개라도 있는지 여부
const hasAnyNoApply = computed(() => {
  if (!survey.value) return false
  const genSusi = survey.value.susi_general_intent || survey.value.susi_intent || 'APPLY'
  const genJung = survey.value.jungsi_general_intent || survey.value.jungsi_intent || 'APPLY'
  const colSusi = survey.value.susi_college_intent || 'APPLY'
  const colJung = survey.value.jungsi_college_intent || 'APPLY'
  return genSusi === 'NO_APPLY' || genJung === 'NO_APPLY' || colSusi === 'NO_APPLY' || colJung === 'NO_APPLY'
})

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function goStep(s) {
  step.value = s
  window.scrollTo({ top: 0, behavior: 'smooth' })
  if (s === 6) {
    nextTick(() => {
      initCanvas('student')
      initCanvas('parent')
    })
  }
}

function cancelEditing() {
  isEditing.value = false
  step.value = 1
}

// ===== 서명 캔버스 =====
function getCanvas(type) {
  return type === 'student' ? studentCanvasRef.value : parentCanvasRef.value
}

function initCanvas(type) {
  const canvas = getCanvas(type)
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  canvas.width = rect.width * 2
  canvas.height = rect.height * 2
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.strokeStyle = '#1e293b'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // 기존 서명 복원
  const existingSig = type === 'student' ? studentSigData.value : parentSigData.value
  if (existingSig) {
    const img = new Image()
    img.onload = () => {
      ctx.drawImage(img, 0, 0, rect.width, rect.height)
    }
    img.src = existingSig
  }
}

function clearCanvas(type) {
  const canvas = getCanvas(type)
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (type === 'student') studentSigData.value = null
  else parentSigData.value = null
}

function getPos(e, canvas) {
  const rect = canvas.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

function startDraw(e, type) {
  isDrawing.value[type] = true
  const canvas = getCanvas(type)
  const ctx = canvas.getContext('2d')
  const pos = getPos(e, canvas)
  ctx.beginPath()
  ctx.moveTo(pos.x, pos.y)
}

function draw(e, type) {
  if (!isDrawing.value[type]) return
  const canvas = getCanvas(type)
  const ctx = canvas.getContext('2d')
  const pos = getPos(e, canvas)
  ctx.lineTo(pos.x, pos.y)
  ctx.stroke()
}

function endDraw(type) {
  if (!isDrawing.value[type]) return
  isDrawing.value[type] = false
  saveCanvasData(type)
}

function startDrawTouch(e, type) {
  const touch = e.touches[0]
  const canvas = getCanvas(type)
  const rect = canvas.getBoundingClientRect()
  isDrawing.value[type] = true
  const ctx = canvas.getContext('2d')
  ctx.beginPath()
  ctx.moveTo(touch.clientX - rect.left, touch.clientY - rect.top)
}

function drawTouch(e, type) {
  if (!isDrawing.value[type]) return
  const touch = e.touches[0]
  const canvas = getCanvas(type)
  const ctx = canvas.getContext('2d')
  const rect = canvas.getBoundingClientRect()
  ctx.lineTo(touch.clientX - rect.left, touch.clientY - rect.top)
  ctx.stroke()
}

function saveCanvasData(type) {
  const canvas = getCanvas(type)
  if (!canvas) return
  const dataUrl = canvas.toDataURL('image/png')
  if (type === 'student') studentSigData.value = dataUrl
  else parentSigData.value = dataUrl
}

const showHistory = ref(false)

function startEditMode() {
  isEditing.value = true
  // 기존 등록 내용으로 form 세팅
  if (survey.value) {
    form.csat_intent = survey.value.csat_intent || 'TAKE'
    form.csat_no_take_reason = survey.value.csat_no_take_reason || null
    form.csat_no_take_reason_detail = survey.value.csat_no_take_reason || ''

    form.susi_general_intent = survey.value.susi_general_intent || survey.value.susi_intent || 'APPLY'
    form.susi_general_no_reason = survey.value.susi_general_no_reason || survey.value.susi_no_apply_reason || null
    form.susi_general_no_reason_detail = survey.value.susi_general_no_reason || survey.value.susi_no_apply_reason || ''

    form.jungsi_general_intent = survey.value.jungsi_general_intent || survey.value.jungsi_intent || 'APPLY'
    form.jungsi_general_no_reason = survey.value.jungsi_general_no_reason || survey.value.jungsi_no_reason || null
    form.jungsi_general_no_reason_detail = survey.value.jungsi_general_no_reason || survey.value.jungsi_no_reason || ''

    form.susi_college_intent = survey.value.susi_college_intent || 'APPLY'
    form.susi_college_no_reason = survey.value.susi_college_no_reason || null
    form.susi_college_no_reason_detail = survey.value.susi_college_no_reason || ''

    form.jungsi_college_intent = survey.value.jungsi_college_intent || 'APPLY'
    form.jungsi_college_no_reason = survey.value.jungsi_college_no_reason || null
    form.jungsi_college_no_reason_detail = survey.value.jungsi_college_no_reason || ''

    form.parent_name = survey.value.parent_name || ''
    form.edit_memo = ''
  }
}

function cancelEditMode() {
  isEditing.value = false
}

async function saveEditSurvey() {
  submitting.value = true
  try {
    const studentId = await getStudentIdByCode(auth.studentCode)

    const payload = {
      student_id: studentId,
      student_code: auth.studentCode,
      csat_intent: form.csat_intent,
      csat_no_take_reason: form.csat_intent === 'NO_TAKE' ? finalCsatReason.value : null,
      susi_general_intent: form.susi_general_intent,
      susi_general_no_reason: form.susi_general_intent === 'NO_APPLY' ? finalGenSusiReason.value : null,
      jungsi_general_intent: form.jungsi_general_intent,
      jungsi_general_no_reason: form.jungsi_general_intent === 'NO_APPLY' ? finalGenJungsiReason.value : null,
      susi_college_intent: form.susi_college_intent,
      susi_college_no_reason: form.susi_college_intent === 'NO_APPLY' ? finalColSusiReason.value : null,
      jungsi_college_intent: form.jungsi_college_intent,
      jungsi_college_no_reason: form.jungsi_college_intent === 'NO_APPLY' ? finalColJungsiReason.value : null,
      student_signature: studentSigData.value || survey.value?.student_signature,
      parent_signature: parentSigData.value || survey.value?.parent_signature,
      parent_name: form.parent_name || survey.value?.parent_name || null,
      memo: form.edit_memo || '학생 본인에 의한 계획 수정'
    }

    const result = await upsertIntentSurvey(payload, { name: auth.studentName, role: 'student' })
    survey.value = result
    isCompleted.value = true
    isEditing.value = false

    await popup.tell({ title: '✅ 수정 완료', message: '의향 조사 변경 사항이 안전하게 저장되었습니다.' })
  } catch (e) {
    console.error('saveEditSurvey error:', e)
    await popup.tell({ title: '오류', message: '수정 중 오류가 발생했습니다: ' + (e.message || e) })
  } finally {
    submitting.value = false
  }
}

// ===== 제출 (최초 등록) =====
async function submitSurvey() {
  submitting.value = true
  try {
    const studentId = await getStudentIdByCode(auth.studentCode)

    const payload = {
      student_id: studentId,
      student_code: auth.studentCode,
      csat_intent: form.csat_intent,
      csat_no_take_reason: form.csat_intent === 'NO_TAKE' ? finalCsatReason.value : null,
      susi_general_intent: form.susi_general_intent,
      susi_general_no_reason: form.susi_general_intent === 'NO_APPLY' ? finalGenSusiReason.value : null,
      jungsi_general_intent: form.jungsi_general_intent,
      jungsi_general_no_reason: form.jungsi_general_intent === 'NO_APPLY' ? finalGenJungsiReason.value : null,
      susi_college_intent: form.susi_college_intent,
      susi_college_no_reason: form.susi_college_intent === 'NO_APPLY' ? finalColSusiReason.value : null,
      jungsi_college_intent: form.jungsi_college_intent,
      jungsi_college_no_reason: form.jungsi_college_intent === 'NO_APPLY' ? finalColJungsiReason.value : null,
      student_signature: studentSigData.value,
      parent_signature: parentSigData.value,
      parent_name: form.parent_name || null
    }

    const result = await upsertIntentSurvey(payload, { name: auth.studentName, role: 'student' })
    survey.value = result
    isCompleted.value = true
    isEditing.value = false
    step.value = 1
    await popup.tell({ title: '✅ 등록 완료', message: '수능 및 대입 원서접수 의향이 성공적으로 등록되었습니다.' })
  } catch (e) {
    console.error('submitSurvey error:', e)
    await popup.tell({ title: '등록 오류', message: '등록 중 오류가 발생했습니다: ' + (e.message || e) })
  } finally {
    submitting.value = false
  }
}

// ===== 인쇄 =====
function printCsatForm() {
  const student = {
    name: auth.studentName,
    grade: auth.grade,
    class_no: auth.classNo,
    student_no: auth.seqNo,
    student_code: auth.studentCode
  }
  printCsatNoTakeForm(student, survey.value)
}

function printSusiForm() {
  const student = {
    name: auth.studentName,
    grade: auth.grade,
    class_no: auth.classNo,
    student_no: auth.seqNo,
    student_code: auth.studentCode
  }
  printSusiNoApplyForm(student, survey.value)
}

async function handleLogout() {
  await auth.logout()
  nav.push('/login')
}

onMounted(async () => {
  fetchSchoolName()
  isLoading.value = true
  try {
    const data = await getMyIntentSurvey(auth.studentCode)
    if (data && data.confirmed_at) {
      survey.value = data
      isCompleted.value = true
      // form에도 로드
      form.csat_intent = data.csat_intent || 'TAKE'
      form.csat_no_take_reason = data.csat_no_take_reason || null
      form.susi_general_intent = data.susi_general_intent || data.susi_intent || 'APPLY'
      form.susi_general_no_reason = data.susi_general_no_reason || data.susi_no_apply_reason || null
      form.jungsi_general_intent = data.jungsi_general_intent || data.jungsi_intent || 'APPLY'
      form.jungsi_general_no_reason = data.jungsi_general_no_reason || data.jungsi_no_reason || null
      form.susi_college_intent = data.susi_college_intent || 'APPLY'
      form.susi_college_no_reason = data.susi_college_no_reason || null
      form.jungsi_college_intent = data.jungsi_college_intent || 'APPLY'
      form.jungsi_college_no_reason = data.jungsi_college_no_reason || null
      form.parent_name = data.parent_name || ''
      studentSigData.value = data.student_signature || null
      parentSigData.value = data.parent_signature || null
    }
  } catch (e) {
    console.warn('Failed to load intent survey:', e)
  } finally {
    isLoading.value = false
  }
})
</script>

