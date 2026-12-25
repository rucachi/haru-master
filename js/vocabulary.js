import { loadVocabularyData } from "./data-service.js?v=20261217c";
import { speakEnglish, stopSpeaking } from "./english-tts.js?v=20261217c";
import { watchFirebaseSession } from "./firebase-sync.js";
import { finishTaskSession, saveQuestionResult, startTask } from "./storage.js";
import { createVocabScratchpad } from "./vocab-scratchpad.js?v=20261217d";
import {
  addDaysToDateKey,
  applyReviewResult,
  buildQuizQuestions,
  buildStudyDeck,
  clampVocabSettings,
  DEFAULT_VOCAB_SETTINGS,
  filterBrowseWords,
  isSpellingMatch,
  isWordDue,
  localDateString,
  maskWordInExample,
} from "./vocabulary-engine.js?v=20261226a";

const VOCAB_STORAGE_KEY = "harumaster.vocab.v1";
const VOCAB_TASK_ID = "vocab-daily";

function readAllStudentStates() {
  try {
    const parsed = JSON.parse(localStorage.getItem(VOCAB_STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getStudentState(studentId) {
  const all = readAllStudentStates();
  const entry = all[studentId];
  return {
    progress: entry?.progress && typeof entry.progress === "object" ? entry.progress : {},
    dailyStudied: entry?.dailyStudied && typeof entry.dailyStudied === "object" ? entry.dailyStudied : {},
    settings: clampVocabSettings(entry?.settings || DEFAULT_VOCAB_SETTINGS),
  };
}

function saveStudentState(studentId, state) {
  const all = readAllStudentStates();
  all[studentId] = state;
  localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(all));
}

const el = {
  error: document.querySelector("#vocab-error"),
  statToday: document.querySelector("#vocab-stat-today"),
  statRange: document.querySelector("#vocab-stat-range"),
  statDue: document.querySelector("#vocab-stat-due"),
  statMarked: document.querySelector("#vocab-stat-marked"),
  statTotal: document.querySelector("#vocab-stat-total"),
  progressBar: document.querySelector("#vocab-progress-bar"),
  card: document.querySelector("#vocab-card"),
  panelStudy: document.querySelector("#vocab-panel-study"),
  panelQuiz: document.querySelector("#vocab-panel-quiz"),
  panelBrowse: document.querySelector("#vocab-panel-browse"),
  panelSettings: document.querySelector("#vocab-panel-settings"),
  quizSetup: document.querySelector("#vocab-quiz-setup"),
  quizActive: document.querySelector("#vocab-quiz-active"),
  quizResult: document.querySelector("#vocab-quiz-result"),
  quizPoolBadge: document.querySelector("#quiz-pool-badge"),
  quizMode: document.querySelector("#quiz-mode"),
  quizScope: document.querySelector("#quiz-scope"),
  quizCount: document.querySelector("#quiz-count"),
  quizOrder: document.querySelector("#quiz-order"),
  quizSetupNote: document.querySelector("#quiz-setup-note"),
  quizStartBtn: document.querySelector("#quiz-start-btn"),
  quizAbortBtn: document.querySelector("#quiz-abort-btn"),
  quizPosition: document.querySelector("#quiz-position"),
  quizLiveScore: document.querySelector("#quiz-live-score"),
  quizProgressBar: document.querySelector("#quiz-progress-bar"),
  quizCard: document.querySelector("#vocab-quiz-card"),
  searchInput: document.querySelector("#vocab-search-input"),
  browseCount: document.querySelector("#vocab-browse-count"),
  browseList: document.querySelector("#vocab-browse-list"),
  settingsForm: document.querySelector("#vocab-settings-form"),
  rangeStart: document.querySelector("#setting-range-start"),
  rangeEnd: document.querySelector("#setting-range-end"),
  dailyGoal: document.querySelector("#setting-daily-goal"),
  settingsFeedback: document.querySelector("#vocab-settings-feedback"),
  padCanvas: document.querySelector("#vocab-scratchpad"),
  padPenOnly: document.querySelector("#pad-pen-only"),
  padEraser: document.querySelector("#pad-eraser"),
  padGuides: document.querySelector("#pad-guides"),
  padUndo: document.querySelector("#pad-undo"),
  padClear: document.querySelector("#pad-clear"),
  reviewSelect: document.querySelector("#vocab-review-select"),
};

const REVIEW_UNIT_SIZE = 30;
const QUIZ_LABELS = ["①", "②", "③", "④"];
let reviewKey = "";
let reviewOptionsSignature = "";
let quizScopeSignature = "";
let quizState = null;

function formatDateLabel(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}월 ${d}일 (${weekday})`;
}

function getReviewWords(key) {
  if (key.startsWith("date:")) {
    const ids = new Set(studentState.dailyStudied[key.slice(5)] || []);
    return allWords.filter((w) => ids.has(w.id));
  }
  if (key.startsWith("unit:")) {
    const unit = Number(key.slice(5));
    const start = (unit - 1) * REVIEW_UNIT_SIZE + 1;
    const end = unit * REVIEW_UNIT_SIZE;
    return allWords.filter((w) => w.sourceNumber >= start && w.sourceNumber <= end);
  }
  return [];
}

function syncReviewOptions() {
  if (!el.reviewSelect || !allWords.length) return;
  const dates = Object.keys(studentState.dailyStudied || {})
    .filter((d) => Array.isArray(studentState.dailyStudied[d]) && studentState.dailyStudied[d].length)
    .sort()
    .reverse();
  const signature = `${activeStudent}|${dates.map((d) => `${d}:${studentState.dailyStudied[d].length}`).join(",")}`;
  if (signature !== reviewOptionsSignature) {
    reviewOptionsSignature = signature;
    el.reviewSelect.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "— 단원 또는 날짜를 골라 다시 복습 —";
    el.reviewSelect.append(placeholder);

    if (dates.length) {
      const dateGroup = document.createElement("optgroup");
      dateGroup.label = "학습한 날짜별";
      for (const d of dates) {
        const option = document.createElement("option");
        option.value = `date:${d}`;
        option.textContent = `${formatDateLabel(d)} · ${studentState.dailyStudied[d].length}단어`;
        dateGroup.append(option);
      }
      el.reviewSelect.append(dateGroup);
    }

    const unitGroup = document.createElement("optgroup");
    unitGroup.label = `단원별 (${REVIEW_UNIT_SIZE}단어씩)`;
    const maxNumber = allWords.reduce((max, w) => Math.max(max, w.sourceNumber), 0);
    const unitCount = Math.ceil(maxNumber / REVIEW_UNIT_SIZE);
    for (let unit = 1; unit <= unitCount; unit += 1) {
      const start = (unit - 1) * REVIEW_UNIT_SIZE + 1;
      const end = Math.min(unit * REVIEW_UNIT_SIZE, maxNumber);
      const studied = allWords.filter((w) => w.sourceNumber >= start && w.sourceNumber <= end
        && studentState.progress[w.id]?.lastStudiedDate).length;
      const option = document.createElement("option");
      option.value = `unit:${unit}`;
      option.textContent = `${unit}단원 · #${start}~#${end}${studied ? ` (학습 ${studied})` : ""}`;
      unitGroup.append(option);
    }
    el.reviewSelect.append(unitGroup);
  }
  el.reviewSelect.value = deckFilter === "review" ? reviewKey : "";
}

const scratchpad = el.padCanvas ? createVocabScratchpad(el.padCanvas) : null;
let padPenOnly = false;
let padEraserActive = false;
let padGuidesVisible = true;

let allWords = [];
const urlStudent = new URLSearchParams(location.search).get("student");
let activeStudent = (urlStudent === "chahye" || urlStudent === "nakyeong")
  ? urlStudent
  : (localStorage.getItem("harumaster.active-student") || "chahye");
localStorage.setItem("harumaster.active-student", activeStudent);
let studentState = getStudentState(activeStudent);
let activeTab = "study";
let deckFilter = "today";
let browseFilter = "all";
let searchQuery = "";
let deck = [];
let currentIndex = 0;
let revealed = false;
let showClozeHint = false;
let spellingInput = "";
let spellingMatched = null;
let sessionCompleted = false;
let expandedBrowseId = null;

function todayKey() {
  return localDateString();
}

function rebuildDeck(resetIndex = true) {
  const { settings, progress } = studentState;
  deck = deckFilter === "review"
    ? getReviewWords(reviewKey)
    : buildStudyDeck(allWords, progress, {
      filter: deckFilter,
      rangeStart: settings.rangeStart,
      rangeEnd: settings.rangeEnd,
      dailyGoal: settings.dailyGoal,
      todayDate: todayKey(),
    });
  if (resetIndex || currentIndex >= deck.length) {
    currentIndex = 0;
  }
  sessionCompleted = false;
  resetCardState();
}

function resetCardState({ clearPad = true } = {}) {
  revealed = false;
  showClozeHint = false;
  spellingInput = "";
  spellingMatched = null;
  stopSpeaking();
  if (clearPad) {
    scratchpad?.clear();
  }
}

function renderSummary() {
  const today = todayKey();
  const { progress, dailyStudied, settings } = studentState;
  const studiedToday = (dailyStudied[today] || []).length;
  let dueCount = 0;
  let unknownCount = 0;
  let favCount = 0;
  let studiedTotal = 0;

  for (const word of allWords) {
    const p = progress[word.id];
    if (!p) continue;
    if (isWordDue(p, today)) dueCount++;
    if (p.isUnknown) unknownCount++;
    if (p.isFavorite) favCount++;
    if (p.lastStudiedDate) studiedTotal++;
  }

  el.statToday.textContent = `${studiedToday} / ${settings.dailyGoal}`;
  el.statRange.textContent = `구간 #${settings.rangeStart} ~ #${settings.rangeEnd}`;
  el.statDue.textContent = `${dueCount}개`;
  el.statMarked.textContent = `${unknownCount} · ${favCount}`;
  el.statTotal.textContent = `누적 ${studiedTotal} / ${allWords.length.toLocaleString("ko-KR")}`;

  const percent = settings.dailyGoal ? Math.min(100, Math.round((studiedToday / settings.dailyGoal) * 100)) : 0;
  el.progressBar.style.width = `${percent}%`;
  syncReviewOptions();
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function highlightWordInExampleHtml(example, word) {
  const safeExample = escapeHtml(example);
  const trimmed = String(word ?? "").trim();
  if (!trimmed) return safeExample;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\b(${escaped}(?:s|es|ed|d|ing|er|est|ly)?)\\b`, "gi");
  return safeExample.replace(pattern, '<mark class="vocab-word-mark">$1</mark>');
}

function renderCard() {
  renderSummary();

  for (const btn of document.querySelectorAll("[data-mode]")) {
    btn.classList.toggle("is-active", btn.dataset.mode === studentState.settings.mode);
  }
  for (const btn of document.querySelectorAll("[data-deck]")) {
    btn.classList.toggle("is-active", btn.dataset.deck === deckFilter);
  }

  if (!allWords.length) {
    el.card.innerHTML = '<div class="loading-card">단어 1,800개를 불러오고 있어요…</div>';
    return;
  }

  if (!deck.length) {
    el.card.innerHTML = `
      <div class="vocab-empty">
        <h3>학습할 단어가 없어요</h3>
        <p class="muted">다른 필터를 고르거나 학습 범위를 조정해 보세요.</p>
        <button id="vocab-reset-today" class="button button-primary" type="button">오늘 학습으로 돌아가기</button>
      </div>
    `;
    el.card.querySelector("#vocab-reset-today")?.addEventListener("click", () => {
      deckFilter = "today";
      rebuildDeck(true);
      renderCard();
    });
    return;
  }

  if (sessionCompleted) {
    const studiedToday = (studentState.dailyStudied[todayKey()] || []).length;
    el.card.innerHTML = `
      <div class="vocab-empty">
        <p class="eyebrow">SESSION COMPLETE</p>
        <h3>이번 세트를 완료했어요!</h3>
        <p class="muted">오늘 학습한 단어: ${studiedToday}개</p>
        <button id="vocab-next-set" class="button button-primary" type="button">${deckFilter === "review" ? "이 복습 세트 한 번 더" : "다음 세트 이어서 학습"}</button>
      </div>
    `;
    el.card.querySelector("#vocab-next-set")?.addEventListener("click", () => {
      if (deckFilter === "review") {
        currentIndex = 0;
        sessionCompleted = false;
        resetCardState();
        renderCard();
        return;
      }
      rebuildDeck(true);
      renderCard();
    });
    return;
  }

  const word = deck[currentIndex];
  const p = studentState.progress[word.id] || {};
  const mode = studentState.settings.mode;
  const maskedExample = maskWordInExample(word.example, word.word);

  let promptHtml = "";
  if (mode === "en-to-ko") {
    promptHtml = `
      <div class="vocab-prompt-word">${escapeHtml(word.word)}</div>
      <div class="vocab-context-example">
        <div class="vocab-context-head">
          <span class="eyebrow" style="margin:0">예문으로 뜻 유추하기</span>
          <button id="vocab-speak-example-prompt" class="button button-quiet button-sm" type="button">예문 듣기</button>
        </div>
        <p class="vocab-context-text">${highlightWordInExampleHtml(word.example, word.word)}</p>
      </div>
      <p class="muted vocab-prompt-guide">예문을 해석해 보며 뜻을 유추하고, 오른쪽 연습장에 직접 써본 뒤 정답을 확인하세요.</p>
    `;
  } else if (mode === "ko-to-en") {
    promptHtml = `
      <div class="vocab-prompt-meaning">${escapeHtml(word.meaning)}</div>
      <div class="vocab-context-example">
        <div class="vocab-context-head">
          <span class="eyebrow" style="margin:0">문맥 예문 (빈칸)</span>
        </div>
        <p class="vocab-context-text">${escapeHtml(maskedExample)}</p>
      </div>
      <div class="vocab-input-wrap">
        <input id="vocab-spelling-input" class="vocab-spelling-input" type="text" autocomplete="off" spellcheck="false"
          placeholder="직접 필기하거나 키보드로 영어 철자 입력 (선택)" value="${escapeHtml(spellingInput)}" ${revealed ? "disabled" : ""}>
      </div>
    `;
  } else {
    promptHtml = `
      <div class="vocab-cloze-box">${escapeHtml(maskedExample)}</div>
      <div class="vocab-hint-row">
        <button id="vocab-toggle-hint" class="button button-quiet button-sm" type="button">
          ${showClozeHint ? "뜻 힌트 숨기기" : "뜻 힌트 보기"}
        </button>
        ${showClozeHint && !revealed ? `<span class="vocab-hint-text">뜻: ${escapeHtml(word.meaning)}</span>` : ""}
      </div>
      <div class="vocab-input-wrap">
        <input id="vocab-spelling-input" class="vocab-spelling-input" type="text" autocomplete="off" spellcheck="false"
          placeholder="빈칸에 들어갈 영어 단어 입력 (선택)" value="${escapeHtml(spellingInput)}" ${revealed ? "disabled" : ""}>
      </div>
    `;
  }

  let answerHtml = "";
  if (revealed) {
    let spellingBanner = "";
    if (spellingMatched !== null) {
      spellingBanner = spellingMatched
        ? '<div class="vocab-spelling-result is-match">철자가 정확히 일치해요!</div>'
        : `<div class="vocab-spelling-result is-diff">입력값 "${escapeHtml(spellingInput.trim())}" · 정답 "${escapeHtml(word.word)}"</div>`;
    }
    answerHtml = `
      <div class="vocab-answer-panel">
        ${spellingBanner}
        <div class="vocab-answer-head">
          <strong>${escapeHtml(word.word)}</strong>
          <span class="vocab-answer-meaning">${escapeHtml(word.meaning)}</span>
        </div>
        <div class="vocab-example-block">
          <div class="vocab-example-row">
            <p class="vocab-example-en">${escapeHtml(word.example)}</p>
            <button id="vocab-speak-example" class="button button-quiet button-sm" type="button">예문 듣기</button>
          </div>
          <p class="vocab-example-ko">${escapeHtml(word.exampleTranslation)}</p>
        </div>
      </div>
      <div class="vocab-grade-row">
        <button id="vocab-mark-wrong" class="button button-danger" type="button">모름 · 1일 뒤 복습</button>
        <button id="vocab-mark-correct" class="button button-success" type="button">알고 있음 · 다음 복습 예약</button>
      </div>
    `;
  } else {
    answerHtml = `
      <div class="vocab-reveal-row">
        <button id="vocab-reveal-btn" class="button button-primary vocab-reveal-btn" type="button">정답 확인</button>
      </div>
    `;
  }

  el.card.innerHTML = `
    <div class="vocab-card-top">
      <div class="vocab-card-badges">
        <span class="pill">#${word.sourceNumber}</span>
        <span class="muted vocab-card-pos">${currentIndex + 1} / ${deck.length}</span>
        ${p.nextReviewDate ? `<span class="tag">다음 복습 ${escapeHtml(p.nextReviewDate)}</span>` : ""}
      </div>
      <div class="vocab-card-tools">
        <button id="vocab-speak-word" class="button button-quiet button-sm" type="button">발음 듣기</button>
        <button id="vocab-fav-btn" class="button button-quiet button-sm ${p.isFavorite ? "is-marked-fav" : ""}" type="button">
          ${p.isFavorite ? "★ 즐겨찾기" : "☆ 즐겨찾기"}
        </button>
        <button id="vocab-unknown-btn" class="button button-quiet button-sm ${p.isUnknown ? "is-marked-unknown" : ""}" type="button">
          ${p.isUnknown ? "모름 표시됨" : "모름 표시"}
        </button>
      </div>
    </div>
    <div class="vocab-card-body">
      ${promptHtml}
      ${answerHtml}
    </div>
    <div class="vocab-card-nav">
      <button id="vocab-prev-btn" class="button button-quiet" type="button" ${currentIndex === 0 ? "disabled" : ""}>← 이전</button>
      <button id="vocab-skip-btn" class="button button-quiet" type="button" ${currentIndex + 1 >= deck.length ? "disabled" : ""}>건너뛰기 →</button>
    </div>
  `;

  const inputEl = el.card.querySelector("#vocab-spelling-input");
  inputEl?.addEventListener("input", (event) => {
    spellingInput = event.target.value;
  });
  inputEl?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !revealed) {
      event.preventDefault();
      revealCurrent(word);
    }
  });

  el.card.querySelector("#vocab-toggle-hint")?.addEventListener("click", () => {
    showClozeHint = !showClozeHint;
    renderCard();
  });

  el.card.querySelector("#vocab-reveal-btn")?.addEventListener("click", () => revealCurrent(word));
  el.card.querySelector("#vocab-mark-wrong")?.addEventListener("click", () => gradeCurrent(word, false));
  el.card.querySelector("#vocab-mark-correct")?.addEventListener("click", () => gradeCurrent(word, true));
  el.card.querySelector("#vocab-speak-word")?.addEventListener("click", () => {
    if (!speakEnglish(word.word)) {
      alert("이 브라우저에서는 영어 음성 재생을 지원하지 않아요.");
    }
  });
  el.card.querySelector("#vocab-speak-example")?.addEventListener("click", () => {
    if (!speakEnglish(word.example)) {
      alert("이 브라우저에서는 영어 음성 재생을 지원하지 않아요.");
    }
  });
  el.card.querySelector("#vocab-speak-example-prompt")?.addEventListener("click", () => {
    if (!speakEnglish(word.example)) {
      alert("이 브라우저에서는 영어 음성 재생을 지원하지 않아요.");
    }
  });
  el.card.querySelector("#vocab-fav-btn")?.addEventListener("click", () => {
    toggleFavorite(word);
    renderCard();
  });
  el.card.querySelector("#vocab-unknown-btn")?.addEventListener("click", () => {
    toggleUnknown(word);
    renderCard();
  });
  el.card.querySelector("#vocab-prev-btn")?.addEventListener("click", () => {
    if (currentIndex > 0) {
      currentIndex--;
      resetCardState();
      renderCard();
    }
  });
  el.card.querySelector("#vocab-skip-btn")?.addEventListener("click", () => {
    if (currentIndex + 1 < deck.length) {
      currentIndex++;
      resetCardState();
      renderCard();
    }
  });
}

function revealCurrent(word) {
  const mode = studentState.settings.mode;
  if ((mode === "ko-to-en" || mode === "cloze") && spellingInput.trim()) {
    spellingMatched = isSpellingMatch(spellingInput, word.word);
  } else {
    spellingMatched = null;
  }
  revealed = true;
  renderCard();
}

function gradeCurrent(word, knewIt) {
  const today = todayKey();
  studentState.progress[word.id] = applyReviewResult(studentState.progress[word.id], {
    knewIt,
    todayDate: today,
  });
  const list = Array.isArray(studentState.dailyStudied[today]) ? [...studentState.dailyStudied[today]] : [];
  if (!list.includes(word.id)) {
    list.push(word.id);
  }
  studentState.dailyStudied[today] = list;
  saveStudentState(activeStudent, studentState);

  try {
    startTask(activeStudent, today, VOCAB_TASK_ID);
    saveQuestionResult(
      activeStudent,
      today,
      VOCAB_TASK_ID,
      word.id,
      knewIt ? "correct" : "wrong",
      studentState.settings.dailyGoal || 30,
    );
  } catch (error) {
    console.error("Could not sync vocabulary result to studyRecords.", error);
  }

  if (currentIndex + 1 < deck.length) {
    currentIndex++;
    resetCardState();
  } else {
    sessionCompleted = true;
    resetCardState();
  }
  renderCard();
}

function toggleFavorite(word) {
  const current = studentState.progress[word.id] || {
    isFavorite: false,
    isUnknown: false,
    srsStep: 0,
    nextReviewDate: null,
    lastStudiedDate: null,
    correctCount: 0,
    wrongCount: 0,
  };
  studentState.progress[word.id] = { ...current, isFavorite: !current.isFavorite };
  saveStudentState(activeStudent, studentState);
}

function toggleUnknown(word) {
  const current = studentState.progress[word.id] || {
    isFavorite: false,
    isUnknown: false,
    srsStep: 0,
    nextReviewDate: null,
    lastStudiedDate: null,
    correctCount: 0,
    wrongCount: 0,
  };
  const nextUnknown = !current.isUnknown;
  studentState.progress[word.id] = {
    ...current,
    isUnknown: nextUnknown,
    srsStep: nextUnknown ? 0 : current.srsStep,
    nextReviewDate: nextUnknown ? addDaysToDateKey(todayKey(), 1) : current.nextReviewDate,
  };
  saveStudentState(activeStudent, studentState);
}

function renderBrowse() {
  for (const btn of document.querySelectorAll("[data-browse]")) {
    btn.classList.toggle("is-active", btn.dataset.browse === browseFilter);
  }

  const matched = filterBrowseWords(allWords, studentState.progress, {
    query: searchQuery,
    filter: browseFilter,
    rangeStart: studentState.settings.rangeStart,
    rangeEnd: studentState.settings.rangeEnd,
    todayDate: todayKey(),
  });

  const displayLimit = 120;
  const visible = matched.slice(0, displayLimit);
  el.browseCount.textContent = matched.length > displayLimit
    ? `검색 결과 ${matched.length.toLocaleString("ko-KR")}개 중 상위 ${displayLimit}개 표시 (번호나 단어를 입력해 좁혀 보세요)`
    : `검색 결과 ${matched.length.toLocaleString("ko-KR")}개`;

  if (!visible.length) {
    el.browseList.innerHTML = '<div class="loading-card">조건에 맞는 단어가 없어요.</div>';
    return;
  }

  el.browseList.innerHTML = visible.map((word) => {
    const p = studentState.progress[word.id] || {};
    const isExpanded = expandedBrowseId === word.id;
    return `
      <div class="vocab-browse-item ${isExpanded ? "is-expanded" : ""}" data-word-id="${word.id}">
        <button class="vocab-browse-row" type="button" data-expand-id="${word.id}">
          <span class="vocab-browse-num">#${word.sourceNumber}</span>
          <span class="vocab-browse-word"><strong>${escapeHtml(word.word)}</strong><small>${escapeHtml(word.meaning)}</small></span>
          <span class="vocab-browse-flags">
            ${p.isUnknown ? '<span class="tag tag-rose">모름</span>' : ""}
            ${p.isFavorite ? '<span class="tag tag-primary">★</span>' : ""}
          </span>
        </button>
        ${isExpanded ? `
          <div class="vocab-browse-detail">
            <p class="vocab-example-en">${escapeHtml(word.example)}</p>
            <p class="vocab-example-ko">${escapeHtml(word.exampleTranslation)}</p>
            <div class="button-row">
              <button class="button button-quiet button-sm" type="button" data-speak="${escapeHtml(word.word)}">단어 듣기</button>
              <button class="button button-quiet button-sm" type="button" data-speak="${escapeHtml(word.example)}">예문 듣기</button>
              <button class="button button-quiet button-sm" type="button" data-toggle-fav="${word.id}">${p.isFavorite ? "★ 즐겨찾기 해제" : "☆ 즐겨찾기"}</button>
              <button class="button button-quiet button-sm" type="button" data-toggle-unknown="${word.id}">${p.isUnknown ? "모름 해제" : "모름 표시"}</button>
            </div>
          </div>
        ` : ""}
      </div>
    `;
  }).join("");
}

function renderSettingsForm() {
  el.rangeStart.value = String(studentState.settings.rangeStart);
  el.rangeEnd.value = String(studentState.settings.rangeEnd);
  el.dailyGoal.value = String(studentState.settings.dailyGoal);
}

function switchTab(nextTab) {
  activeTab = nextTab;
  for (const tab of document.querySelectorAll(".vocab-tab")) {
    const isActive = tab.dataset.tab === activeTab;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  }
  el.panelStudy.hidden = activeTab !== "study";
  if (el.panelQuiz) el.panelQuiz.hidden = activeTab !== "quiz";
  el.panelBrowse.hidden = activeTab !== "browse";
  el.panelSettings.hidden = activeTab !== "settings";
  if (activeTab === "quiz") {
    syncQuizScopeOptions();
    if (!quizState) showQuizView("setup");
  }
  if (activeTab === "browse") renderBrowse();
  if (activeTab === "settings") renderSettingsForm();
}

function showQuizView(view) {
  if (!el.quizSetup || !el.quizActive || !el.quizResult) return;
  el.quizSetup.hidden = view !== "setup";
  el.quizActive.hidden = view !== "active";
  el.quizResult.hidden = view !== "result";
}

function getQuizScopeWords(scopeKey) {
  const { settings, progress, dailyStudied } = studentState;
  if (scopeKey === "all") return allWords;
  if (scopeKey === "range") {
    return allWords.filter((w) => w.sourceNumber >= settings.rangeStart && w.sourceNumber <= settings.rangeEnd);
  }
  if (scopeKey === "unknown") {
    return allWords.filter((w) => Boolean(progress[w.id]?.isUnknown));
  }
  if (scopeKey === "favorites") {
    return allWords.filter((w) => Boolean(progress[w.id]?.isFavorite));
  }
  if (scopeKey === "studied") {
    return allWords.filter((w) => Boolean(progress[w.id]?.lastStudiedDate));
  }
  if (scopeKey.startsWith("date:")) {
    const ids = new Set(dailyStudied[scopeKey.slice(5)] || []);
    return allWords.filter((w) => ids.has(w.id));
  }
  if (scopeKey.startsWith("unit:")) {
    const unit = Number(scopeKey.slice(5));
    const start = (unit - 1) * REVIEW_UNIT_SIZE + 1;
    const end = unit * REVIEW_UNIT_SIZE;
    return allWords.filter((w) => w.sourceNumber >= start && w.sourceNumber <= end);
  }
  return allWords;
}

function updateQuizScopeSummary() {
  if (!el.quizScope || !el.quizPoolBadge || !el.quizStartBtn) return;
  const words = getQuizScopeWords(el.quizScope.value || "all");
  el.quizPoolBadge.textContent = `출제 가능 ${words.length.toLocaleString("ko-KR")}단어`;
  el.quizStartBtn.disabled = words.length === 0;
  if (el.quizSetupNote) {
    el.quizSetupNote.textContent = words.length === 0
      ? "선택한 범위에 해당하는 단어가 없어요. 다른 범위를 골라 주세요."
      : "틀린 단어는 자동으로 모름 표시되며 시험 후 오답만 다시 풀 수 있어요.";
  }
}

function syncQuizScopeOptions() {
  if (!el.quizScope || !allWords.length) return;
  const { settings, progress, dailyStudied } = studentState;
  const dates = Object.keys(dailyStudied || {})
    .filter((d) => Array.isArray(dailyStudied[d]) && dailyStudied[d].length)
    .sort()
    .reverse();
  const unknownCount = allWords.filter((w) => progress[w.id]?.isUnknown).length;
  const favCount = allWords.filter((w) => progress[w.id]?.isFavorite).length;
  const studiedCount = allWords.filter((w) => progress[w.id]?.lastStudiedDate).length;
  const rangeCount = allWords.filter((w) => w.sourceNumber >= settings.rangeStart && w.sourceNumber <= settings.rangeEnd).length;

  const signature = [
    activeStudent,
    settings.rangeStart,
    settings.rangeEnd,
    unknownCount,
    favCount,
    studiedCount,
    dates.map((d) => `${d}:${dailyStudied[d].length}`).join(","),
  ].join("|");

  if (signature !== quizScopeSignature) {
    quizScopeSignature = signature;
    const prevValue = el.quizScope.value || "all";
    el.quizScope.replaceChildren();

    const basicGroup = document.createElement("optgroup");
    basicGroup.label = "기본 범위";
    const basicOptions = [
      ["all", `전체 ${allWords.length.toLocaleString("ko-KR")}단어`],
      ["range", `설정한 학습 구간 (#${settings.rangeStart}~#${settings.rangeEnd}, ${rangeCount}단어)`],
      ["studied", `지금까지 학습한 단어 (${studiedCount}단어)`],
      ["unknown", `모름 표시 단어 (${unknownCount}단어)`],
      ["favorites", `즐겨찾기 단어 (${favCount}단어)`],
    ];
    for (const [val, text] of basicOptions) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = text;
      basicGroup.append(opt);
    }
    el.quizScope.append(basicGroup);

    if (dates.length) {
      const dateGroup = document.createElement("optgroup");
      dateGroup.label = "학습한 날짜별";
      for (const d of dates) {
        const opt = document.createElement("option");
        opt.value = `date:${d}`;
        opt.textContent = `${formatDateLabel(d)} · ${dailyStudied[d].length}단어`;
        dateGroup.append(opt);
      }
      el.quizScope.append(dateGroup);
    }

    const unitGroup = document.createElement("optgroup");
    unitGroup.label = `단원별 (${REVIEW_UNIT_SIZE}단어씩)`;
    const maxNumber = allWords.reduce((max, w) => Math.max(max, w.sourceNumber), 0);
    const unitCount = Math.ceil(maxNumber / REVIEW_UNIT_SIZE);
    for (let unit = 1; unit <= unitCount; unit += 1) {
      const start = (unit - 1) * REVIEW_UNIT_SIZE + 1;
      const end = Math.min(unit * REVIEW_UNIT_SIZE, maxNumber);
      const opt = document.createElement("option");
      opt.value = `unit:${unit}`;
      opt.textContent = `${unit}단원 · #${start}~#${end}`;
      unitGroup.append(opt);
    }
    el.quizScope.append(unitGroup);

    const hasPrev = [...el.quizScope.options].some((o) => o.value === prevValue);
    el.quizScope.value = hasPrev ? prevValue : "all";
  }
  updateQuizScopeSummary();
}

function startQuiz(customWords = null) {
  const mode = el.quizMode?.value || "en-to-ko";
  const count = customWords ? "all" : (el.quizCount?.value || "20");
  const order = el.quizOrder?.value || "random";
  const scopeWords = customWords || getQuizScopeWords(el.quizScope?.value || "all");
  if (!scopeWords.length) return;

  const questions = buildQuizQuestions(scopeWords, allWords, {
    mode,
    count,
    order,
    choiceCount: 4,
  });
  if (!questions.length) return;

  quizState = {
    questions,
    index: 0,
    correctCount: 0,
    answered: false,
    pickedIndex: null,
    wrongs: [],
    mode,
  };
  showQuizView("active");
  renderQuizQuestion();
}

function recordQuizAnswer(word, isCorrect) {
  const today = todayKey();
  const updated = applyReviewResult(studentState.progress[word.id], {
    knewIt: isCorrect,
    todayDate: today,
  });
  studentState.progress[word.id] = updated;

  const list = Array.isArray(studentState.dailyStudied[today]) ? [...studentState.dailyStudied[today]] : [];
  if (!list.includes(word.id)) {
    list.push(word.id);
  }
  studentState.dailyStudied[today] = list;
  saveStudentState(activeStudent, studentState);

  try {
    startTask(activeStudent, today, VOCAB_TASK_ID);
    saveQuestionResult(
      activeStudent,
      today,
      VOCAB_TASK_ID,
      word.id,
      isCorrect ? "correct" : "wrong",
      studentState.settings.dailyGoal || 30,
    );
  } catch (error) {
    console.error("Could not sync vocabulary quiz result.", error);
  }
  renderSummary();
}

function renderQuizQuestion() {
  if (!quizState || !el.quizCard) return;
  const q = quizState.questions[quizState.index];
  const total = quizState.questions.length;
  const percent = Math.round(((quizState.index + (quizState.answered ? 1 : 0)) / total) * 100);

  el.quizPosition.textContent = `${quizState.index + 1} / ${total}`;
  el.quizLiveScore.textContent = `정답 ${quizState.correctCount}`;
  el.quizProgressBar.style.width = `${percent}%`;

  const isEnToKo = q.mode === "en-to-ko";
  const promptMarkup = isEnToKo
    ? `
      <span class="pill">#${q.word.sourceNumber} · 영어 → 한글 뜻</span>
      <div class="vocab-quiz-prompt-en">${escapeHtml(q.prompt)}</div>
      <button id="quiz-speak-word" class="button button-quiet button-sm" type="button">발음 듣기</button>
    `
    : `
      <span class="pill">#${q.word.sourceNumber} · 한글 뜻 → 영어</span>
      <div class="vocab-quiz-prompt-ko">${escapeHtml(q.prompt)}</div>
    `;

  const choicesMarkup = q.choices.map((choice, idx) => {
    let cls = "vocab-quiz-choice";
    if (quizState.answered) {
      if (idx === q.answerIndex) cls += " is-correct";
      else if (idx === quizState.pickedIndex) cls += " is-wrong";
    }
    return `
      <button class="${cls}" type="button" data-quiz-choice="${idx}" ${quizState.answered ? "disabled" : ""}>
        <span class="vocab-quiz-choice-num">${QUIZ_LABELS[idx] || idx + 1}</span>
        <span>${escapeHtml(choice.text)}</span>
      </button>
    `;
  }).join("");

  let feedbackMarkup = "";
  if (quizState.answered) {
    const isCorrect = quizState.pickedIndex === q.answerIndex;
    const isLast = quizState.index + 1 >= total;
    feedbackMarkup = `
      <div class="vocab-quiz-feedback ${isCorrect ? "is-correct" : "is-wrong"}">
        <div class="vocab-quiz-feedback-head">
          <strong>${isCorrect ? "정답입니다!" : `오답입니다 · 정답: ${QUIZ_LABELS[q.answerIndex]} ${escapeHtml(q.choices[q.answerIndex].text)}`}</strong>
          <button id="quiz-speak-answer" class="button button-quiet button-sm" type="button">단어 듣기</button>
        </div>
        <div class="vocab-example-block">
          <div class="vocab-example-row">
            <div>
              <p class="vocab-example-en">${highlightWordInExampleHtml(q.word.example, q.word.word)}</p>
              <p class="vocab-example-ko">${escapeHtml(q.word.exampleTranslation)}</p>
            </div>
            <button id="quiz-speak-example" class="button button-quiet button-sm" type="button">예문 듣기</button>
          </div>
        </div>
      </div>
      <div class="vocab-quiz-next-row">
        <button id="quiz-next-btn" class="button button-primary" type="button">${isLast ? "시험 결과 보기" : "다음 문제 →"}</button>
      </div>
    `;
  }

  el.quizCard.innerHTML = `
    <div class="vocab-quiz-prompt-box">${promptMarkup}</div>
    <div class="vocab-quiz-choices">${choicesMarkup}</div>
    ${feedbackMarkup}
  `;

  el.quizCard.querySelector("#quiz-speak-word")?.addEventListener("click", () => {
    speakEnglish(q.word.word);
  });
  el.quizCard.querySelector("#quiz-speak-answer")?.addEventListener("click", () => {
    speakEnglish(q.word.word);
  });
  el.quizCard.querySelector("#quiz-speak-example")?.addEventListener("click", () => {
    speakEnglish(q.word.example);
  });
  for (const btn of el.quizCard.querySelectorAll("[data-quiz-choice]")) {
    btn.addEventListener("click", () => handleQuizChoice(Number(btn.dataset.quizChoice)));
  }
  el.quizCard.querySelector("#quiz-next-btn")?.addEventListener("click", advanceQuiz);
}

function handleQuizChoice(choiceIndex) {
  if (!quizState || quizState.answered) return;
  const q = quizState.questions[quizState.index];
  if (choiceIndex < 0 || choiceIndex >= q.choices.length) return;

  quizState.answered = true;
  quizState.pickedIndex = choiceIndex;
  const isCorrect = choiceIndex === q.answerIndex;
  if (isCorrect) {
    quizState.correctCount += 1;
  } else {
    quizState.wrongs.push({
      word: q.word,
      pickedText: q.choices[choiceIndex].text,
      correctText: q.choices[q.answerIndex].text,
    });
  }
  recordQuizAnswer(q.word, isCorrect);
  renderQuizQuestion();
}

function advanceQuiz() {
  if (!quizState) return;
  stopSpeaking();
  if (quizState.index + 1 >= quizState.questions.length) {
    renderQuizResult();
    return;
  }
  quizState.index += 1;
  quizState.answered = false;
  quizState.pickedIndex = null;
  renderQuizQuestion();
}

function renderQuizResult() {
  if (!quizState || !el.quizResult) return;
  const total = quizState.questions.length;
  const correct = quizState.correctCount;
  const wrongCount = quizState.wrongs.length;
  const accuracy = total ? Math.round((correct / total) * 100) : 0;

  const wrongListMarkup = wrongCount
    ? `
      <div>
        <h3 style="margin: 0 0 10px; font-size: 16px;">틀린 단어 복습 (${wrongCount}개)</h3>
        <div class="vocab-quiz-wrong-list">
          ${quizState.wrongs.map((item) => `
            <div class="vocab-quiz-wrong-item">
              <div class="vocab-quiz-wrong-word">
                <strong>#${item.word.sourceNumber} ${escapeHtml(item.word.word)} · ${escapeHtml(item.word.meaning)}</strong>
                <span class="vocab-quiz-wrong-picked">내가 고른 답: ${escapeHtml(item.pickedText)}</span>
              </div>
              <button class="button button-quiet button-sm" type="button" data-quiz-speak="${escapeHtml(item.word.word)}">발음 듣기</button>
            </div>
          `).join("")}
        </div>
      </div>
    `
    : '<p class="muted" style="text-align:center; margin:0;">틀린 단어가 없어요. 완벽합니다!</p>';

  el.quizResult.innerHTML = `
    <div class="vocab-quiz-score-banner">
      <p class="eyebrow">TEST COMPLETE</p>
      <h2>${correct} / ${total}점 (${accuracy}%)</h2>
      <p class="muted">정답 ${correct}개 · 오답 ${wrongCount}개</p>
    </div>
    <div class="practice-result-breakdown">
      <div class="practice-result-stat"><strong>${total}</strong><span>출제 문항</span></div>
      <div class="practice-result-stat"><strong>${correct}</strong><span>정답</span></div>
      <div class="practice-result-stat"><strong>${accuracy}%</strong><span>정답률</span></div>
    </div>
    ${wrongListMarkup}
    <div class="button-row" style="justify-content:center;">
      ${wrongCount ? '<button id="quiz-retry-wrong" class="button button-primary" type="button">틀린 단어만 다시 시험</button>' : ""}
      <button id="quiz-retry-same" class="button ${wrongCount ? "button-quiet" : "button-primary"}" type="button">같은 설정으로 다시 시험</button>
      <button id="quiz-to-setup" class="button button-quiet" type="button">시험 설정으로</button>
    </div>
  `;

  for (const btn of el.quizResult.querySelectorAll("[data-quiz-speak]")) {
    btn.addEventListener("click", () => speakEnglish(btn.dataset.quizSpeak));
  }
  el.quizResult.querySelector("#quiz-retry-wrong")?.addEventListener("click", () => {
    const wrongWords = quizState.wrongs.map((item) => item.word);
    startQuiz(wrongWords);
  });
  el.quizResult.querySelector("#quiz-retry-same")?.addEventListener("click", () => startQuiz());
  el.quizResult.querySelector("#quiz-to-setup")?.addEventListener("click", () => {
    quizState = null;
    syncQuizScopeOptions();
    showQuizView("setup");
  });

  showQuizView("result");
}

function switchStudent(nextStudent) {
  finishTaskSession(activeStudent, todayKey(), VOCAB_TASK_ID);
  activeStudent = nextStudent;
  localStorage.setItem("harumaster.active-student", activeStudent);
  studentState = getStudentState(activeStudent);
  for (const tab of document.querySelectorAll(".student-tab")) {
    tab.classList.toggle("is-active", tab.dataset.student === activeStudent);
  }
  rebuildDeck(true);
  renderCard();
  quizState = null;
  if (activeTab === "quiz") {
    syncQuizScopeOptions();
    showQuizView("setup");
  }
  if (activeTab === "browse") renderBrowse();
  if (activeTab === "settings") renderSettingsForm();
  startTask(activeStudent, todayKey(), VOCAB_TASK_ID);
}

for (const tab of document.querySelectorAll(".student-tab")) {
  tab.classList.toggle("is-active", tab.dataset.student === activeStudent);
  tab.addEventListener("click", () => switchStudent(tab.dataset.student));
}

for (const tab of document.querySelectorAll(".vocab-tab")) {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
}

for (const btn of document.querySelectorAll("[data-mode]")) {
  btn.addEventListener("click", () => {
    studentState.settings = clampVocabSettings({
      ...studentState.settings,
      mode: btn.dataset.mode,
    });
    saveStudentState(activeStudent, studentState);
    resetCardState();
    renderCard();
  });
}

for (const btn of document.querySelectorAll("[data-deck]")) {
  btn.addEventListener("click", () => {
    deckFilter = btn.dataset.deck;
    reviewKey = "";
    rebuildDeck(true);
    renderCard();
  });
}

el.reviewSelect?.addEventListener("change", () => {
  const value = el.reviewSelect.value;
  if (!value) {
    deckFilter = "today";
    reviewKey = "";
  } else {
    deckFilter = "review";
    reviewKey = value;
  }
  rebuildDeck(true);
  renderCard();
});

el.quizScope?.addEventListener("change", updateQuizScopeSummary);
el.quizStartBtn?.addEventListener("click", () => startQuiz());
el.quizAbortBtn?.addEventListener("click", () => {
  if (quizState && !window.confirm("진행 중인 시험을 그만두고 설정 화면으로 돌아갈까요?")) {
    return;
  }
  stopSpeaking();
  quizState = null;
  syncQuizScopeOptions();
  showQuizView("setup");
});

window.addEventListener("keydown", (event) => {
  if (activeTab !== "quiz" || !quizState || el.quizActive?.hidden) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (!quizState.answered && ["1", "2", "3", "4"].includes(event.key)) {
    handleQuizChoice(Number(event.key) - 1);
  } else if (quizState.answered && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    advanceQuiz();
  }
});

for (const btn of document.querySelectorAll("[data-browse]")) {
  btn.addEventListener("click", () => {
    browseFilter = btn.dataset.browse;
    renderBrowse();
  });
}

el.searchInput.addEventListener("input", (event) => {
  searchQuery = event.target.value;
  renderBrowse();
});

el.browseList.addEventListener("click", (event) => {
  const expandBtn = event.target.closest("[data-expand-id]");
  if (expandBtn) {
    const id = expandBtn.dataset.expandId;
    expandedBrowseId = expandedBrowseId === id ? null : id;
    renderBrowse();
    return;
  }
  const speakBtn = event.target.closest("[data-speak]");
  if (speakBtn) {
    if (!speakEnglish(speakBtn.dataset.speak)) {
      alert("이 브라우저에서는 영어 음성 재생을 지원하지 않아요.");
    }
    return;
  }
  const favBtn = event.target.closest("[data-toggle-fav]");
  if (favBtn) {
    const word = allWords.find((w) => w.id === favBtn.dataset.toggleFav);
    if (word) {
      toggleFavorite(word);
      renderSummary();
      renderBrowse();
    }
    return;
  }
  const unknownBtn = event.target.closest("[data-toggle-unknown]");
  if (unknownBtn) {
    const word = allWords.find((w) => w.id === unknownBtn.dataset.toggleUnknown);
    if (word) {
      toggleUnknown(word);
      renderSummary();
      renderBrowse();
    }
  }
});

for (const btn of document.querySelectorAll("[data-preset]")) {
  btn.addEventListener("click", () => {
    const [start, end] = btn.dataset.preset.split(",");
    el.rangeStart.value = start;
    el.rangeEnd.value = end;
  });
}

el.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const start = Number.parseInt(el.rangeStart.value, 10);
  const end = Number.parseInt(el.rangeEnd.value, 10);
  const goal = Number.parseInt(el.dailyGoal.value, 10);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > 1800 || start > end) {
    el.settingsFeedback.textContent = "시작 번호와 끝 번호는 1~1800 사이이며 시작 ≤ 끝이어야 해요.";
    return;
  }
  studentState.settings = clampVocabSettings({
    ...studentState.settings,
    rangeStart: start,
    rangeEnd: end,
    dailyGoal: goal,
  });
  saveStudentState(activeStudent, studentState);
  rebuildDeck(true);
  renderCard();
  el.settingsFeedback.textContent = "저장했어요!";
});

window.addEventListener("harumaster:sync-state", (event) => {
  const badge = document.querySelector("#sync-state");
  if (badge) {
    badge.textContent = event.detail.message;
    badge.title = event.detail.message;
  }
});

if (scratchpad) {
  for (const dot of document.querySelectorAll("[data-pad-color]")) {
    dot.addEventListener("click", () => {
      padEraserActive = false;
      scratchpad.setColor(dot.dataset.padColor);
      el.padEraser?.classList.remove("is-marked-unknown");
      for (const item of document.querySelectorAll("[data-pad-color]")) {
        item.classList.toggle("is-active", item === dot);
      }
    });
  }
  el.padPenOnly?.addEventListener("click", () => {
    padPenOnly = !padPenOnly;
    scratchpad.setPenOnly(padPenOnly);
    el.padPenOnly.classList.toggle("is-active", padPenOnly);
    el.padPenOnly.textContent = padPenOnly ? "S펜 전용: 켜짐" : "S펜 전용: 꺼짐";
  });
  el.padEraser?.addEventListener("click", () => {
    padEraserActive = !padEraserActive;
    scratchpad.setTool(padEraserActive ? "eraser" : "pen");
    el.padEraser.classList.toggle("is-marked-unknown", padEraserActive);
  });
  el.padGuides?.addEventListener("click", () => {
    padGuidesVisible = !padGuidesVisible;
    scratchpad.setShowGuideLines(padGuidesVisible);
    el.padGuides.classList.toggle("is-marked-fav", padGuidesVisible);
  });
  el.padUndo?.addEventListener("click", () => scratchpad.undo());
  el.padClear?.addEventListener("click", () => scratchpad.clear());
}

watchFirebaseSession(() => {}, { requireAuth: true });

loadVocabularyData()
  .then((dataset) => {
    allWords = dataset.words;
    rebuildDeck(true);
    renderCard();
    renderSettingsForm();
    syncQuizScopeOptions();
    const initialTab = new URLSearchParams(location.search).get("tab");
    if (initialTab === "quiz" || initialTab === "browse" || initialTab === "settings") {
      switchTab(initialTab);
    }
    startTask(activeStudent, todayKey(), VOCAB_TASK_ID);
  })
  .catch((error) => {
    el.error.textContent = error.message;
    el.error.hidden = false;
    el.card.innerHTML = "";
    console.error("Could not load vocabulary dataset.", error);
  });

window.addEventListener("pagehide", () => {
  finishTaskSession(activeStudent, todayKey(), VOCAB_TASK_ID);
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    finishTaskSession(activeStudent, todayKey(), VOCAB_TASK_ID);
  } else if (allWords.length) {
    startTask(activeStudent, todayKey(), VOCAB_TASK_ID);
  }
});
