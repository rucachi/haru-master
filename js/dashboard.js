import { loadStudentData, loadVocabularyData } from "./data-service.js?v=20261217c";
import { createDailyPlan, examDaysRemaining } from "./daily-plan.js?v=20261218b";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const VOCAB_TASK_ID = "vocab-daily";
const students = [
  { id: "chahye", name: "차혜", exam: "중학교 1학년 기말고사", tone: "peach" },
  { id: "nakyeong", name: "나경", exam: "고등학교 진단평가", tone: "lavender" },
];

const dashboardDate = document.querySelector("#dashboard-date");
const dateInput = document.querySelector("#dashboard-date-input");
const prevDayBtn = document.querySelector("#dashboard-prev-day");
const nextDayBtn = document.querySelector("#dashboard-next-day");
const todayBtn = document.querySelector("#dashboard-today-btn");
const sectionTitle = document.querySelector("#dashboard-section-title");
const weeklyTitle = document.querySelector("#weekly-title");
const recentTitle = document.querySelector("#recent-title");
const recentCount = document.querySelector("#recent-count");
const grid = document.querySelector("#dashboard-grid");
const recent = document.querySelector("#recent-results");
const weekly = document.querySelector("#weekly-study");
const errorMessage = document.querySelector("#dashboard-error");

function localDateString(value = new Date()) {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function dateAtNoon(dateString) {
  return new Date(`${dateString}T12:00:00`);
}

function shiftDate(dateString, deltaDays) {
  const shifted = dateAtNoon(dateString);
  shifted.setDate(shifted.getDate() + deltaDays);
  return localDateString(shifted);
}

const todayString = localDateString(new Date());
const initialParamDate = new URLSearchParams(location.search).get("date");
let selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(initialParamDate || "") ? initialParamDate : todayString;
let cachedDatasets = null;
let vocabById = new Map();

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createStat(label, value) {
  const box = createElement("div", "dashboard-stat");
  box.append(createElement("strong", "", value), createElement("span", "", label));
  return box;
}

function getTaskResults(record) {
  return Object.values(record?.questionResults || {});
}

function readLocalVocabCount(studentId, dateKey) {
  try {
    const all = JSON.parse(localStorage.getItem("harumaster.vocab.v1") || "{}");
    const list = all?.[studentId]?.dailyStudied?.[dateKey];
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

function renderStudent(dataset, records, targetDate) {
  const plan = createDailyPlan(dataset, targetDate);
  const taskRecords = records.filter((record) =>
    record.studentId === dataset.studentId && record.date === targetDate,
  );
  const recordsByTask = new Map(taskRecords.map((record) => [record.taskId, record]));
  const plannedRecords = plan.tasks.map((task) => recordsByTask.get(task.id));
  const completed = plannedRecords.filter((record) => record?.completed).length;
  const seconds = taskRecords.reduce((sum, record) => sum + getElapsedSeconds(record), 0);
  const results = taskRecords.flatMap(getTaskResults);
  const checked = results.filter((item) => item.result === "correct" || item.result === "wrong");
  const correct = checked.filter((item) => item.result === "correct").length;
  const accuracy = checked.length ? `${Math.round((correct / checked.length) * 100)}%` : "—";
  const minutes = Math.floor(seconds / 60);
  const goal = plan.totalMinutes || 90;

  const vocabRecord = recordsByTask.get(VOCAB_TASK_ID);
  const vocabResults = getTaskResults(vocabRecord);
  const vocabChecked = vocabResults.filter((item) => item.result === "correct" || item.result === "wrong");
  const vocabCorrect = vocabChecked.filter((item) => item.result === "correct").length;
  const vocabSeconds = vocabRecord ? getElapsedSeconds(vocabRecord) : 0;
  const vocabMinutes = Math.floor(vocabSeconds / 60);
  const vocabWordCount = Math.max(vocabChecked.length, readLocalVocabCount(dataset.studentId, targetDate));
  const vocabAccuracy = vocabChecked.length ? `${Math.round((vocabCorrect / vocabChecked.length) * 100)}%` : "—";

  const card = createElement(
    "article",
    `card student-dashboard-card student-${students.find((student) => student.id === dataset.studentId)?.tone || "peach"}`,
  );
  const heading = createElement("div", "student-card-heading");
  const identity = createElement("div");
  const title = createElement("h3", "", dataset.studentName);
  const student = students.find((item) => item.id === dataset.studentId);
  const subtitle = createElement("p", "dashboard-subtitle", student?.exam || "학습 현황");
  identity.append(title, subtitle);
  const daysLeft = examDaysRemaining(dataset.studentId, dateAtNoon(targetDate));
  const examBadge = createElement("span", "exam-countdown", `D-${daysLeft}`);
  examBadge.setAttribute("aria-label", `시험까지 ${daysLeft}일`);
  heading.append(identity, examBadge);

  const stats = createElement("div", "dashboard-stats");
  stats.append(
    createStat("학습 시간", `${minutes}분`),
    createStat("완료 블록", `${completed} / ${plan.tasks.length}`),
    createStat("기록 정답률", accuracy),
  );

  const progress = createElement("div", "progress-track dashboard-progress");
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", `${dataset.studentName} 목표 학습 시간`);
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", String(goal));
  progress.setAttribute("aria-valuenow", String(Math.min(goal, minutes)));
  const fill = createElement("span");
  fill.style.width = `${Math.min(100, Math.floor((minutes / goal) * 100))}%`;
  progress.append(fill);
  const caption = createElement("p", "dashboard-goal-caption", `목표 ${goal}분 · ${minutes}분 학습 · 영어 단어 ${vocabWordCount}개`);

  const taskList = createElement("div", "dashboard-task-list");
  if (!plan.tasks.length) {
    taskList.append(createElement("p", "empty-state", "선택한 날짜에 계획된 학습 항목이 없어요."));
  }
  for (const [index, task] of plan.tasks.entries()) {
    const record = recordsByTask.get(task.id);
    const taskSeconds = record ? getElapsedSeconds(record) : 0;
    const taskResults = getTaskResults(record);
    const answered = taskResults.filter((item) =>
      item.result === "correct" || item.result === "wrong" || item.result === "skipped",
    ).length;
    const row = createElement("div", "dashboard-task-row");
    const info = createElement("div", "dashboard-task-info");
    info.append(
      createElement("strong", "", task.subjectName),
      createElement("span", "", `${task.minutes}분 목표 · ${Math.floor(taskSeconds / 60)}분 학습 · ${answered}/${task.questions.length}문항 기록`),
    );
    const state = record?.completed
      ? "완료"
      : (taskSeconds || answered ? "진행 중" : "대기");
    const status = createElement("span", `dashboard-task-status${record?.completed ? " is-done" : ""}`, state);
    const link = createElement("a", "task-open-link", record?.completed ? "다시 보기" : "열기");
    link.href = `study.html?student=${encodeURIComponent(dataset.studentId)}&date=${encodeURIComponent(targetDate)}&task=${index}`;
    link.setAttribute("aria-label", `${task.subjectName} ${record?.completed ? "다시 보기" : "학습 열기"}`);
    row.append(info, status, link);
    taskList.append(row);
  }

  // English vocabulary row
  const vocabRow = createElement("div", "dashboard-task-row dashboard-vocab-row");
  const vocabInfo = createElement("div", "dashboard-task-info");
  const vocabSummaryText = vocabWordCount
    ? `${vocabMinutes}분 학습 · ${vocabWordCount}단어 학습 · 정답률 ${vocabAccuracy}`
    : "아직 학습한 단어가 없어요";
  vocabInfo.append(
    createElement("strong", "", "영어 단어 학습"),
    createElement("span", "", vocabSummaryText),
  );
  const vocabState = vocabRecord?.completed
    ? "완료"
    : (vocabWordCount || vocabSeconds ? "진행 중" : "대기");
  const vocabStatus = createElement("span", `dashboard-task-status${vocabRecord?.completed ? " is-done" : ""}`, vocabState);
  const vocabLink = createElement("a", "task-open-link", "열기");
  vocabLink.href = `vocabulary.html?student=${encodeURIComponent(dataset.studentId)}`;
  vocabLink.setAttribute("aria-label", `${dataset.studentName} 영어 단어 학습 열기`);
  vocabRow.append(vocabInfo, vocabStatus, vocabLink);
  taskList.append(vocabRow);

  card.append(heading, stats, progress, caption, taskList);
  return {
    card,
    minutes,
    completed,
    taskCount: plan.tasks.length,
    correct,
    checked: checked.length,
    vocabWords: vocabWordCount,
    vocabCorrect,
    vocabChecked: vocabChecked.length,
    vocabMinutes,
  };
}

function renderFamilySummary(studentResults) {
  const totals = studentResults.reduce((sum, item) => ({
    minutes: sum.minutes + item.minutes,
    completed: sum.completed + item.completed,
    taskCount: sum.taskCount + item.taskCount,
    correct: sum.correct + item.correct,
    checked: sum.checked + item.checked,
    vocabWords: sum.vocabWords + item.vocabWords,
    vocabCorrect: sum.vocabCorrect + item.vocabCorrect,
    vocabChecked: sum.vocabChecked + item.vocabChecked,
    vocabMinutes: sum.vocabMinutes + item.vocabMinutes,
  }), {
    minutes: 0,
    completed: 0,
    taskCount: 0,
    correct: 0,
    checked: 0,
    vocabWords: 0,
    vocabCorrect: 0,
    vocabChecked: 0,
    vocabMinutes: 0,
  });

  document.querySelector("#family-study-time").textContent = `${totals.minutes}분`;
  document.querySelector("#family-completion").textContent = `${totals.completed} / ${totals.taskCount}`;
  document.querySelector("#family-accuracy").textContent = totals.checked
    ? `${Math.round((totals.correct / totals.checked) * 100)}%`
    : "—";
  document.querySelector("#family-answer-count").textContent = totals.checked
    ? `${totals.checked}건 채점 기록`
    : "채점 기록이 아직 없어요";

  const vocabCountEl = document.querySelector("#family-vocab-count");
  const vocabDetailEl = document.querySelector("#family-vocab-detail");
  if (vocabCountEl && vocabDetailEl) {
    vocabCountEl.textContent = `${totals.vocabWords}단어`;
    if (totals.vocabChecked) {
      const pct = Math.round((totals.vocabCorrect / totals.vocabChecked) * 100);
      vocabDetailEl.textContent = `알고 있음 ${pct}% · ${totals.vocabMinutes}분 학습`;
    } else if (totals.vocabWords) {
      vocabDetailEl.textContent = `${totals.vocabMinutes}분 학습`;
    } else {
      vocabDetailEl.textContent = "아직 단어 기록이 없어요";
    }
  }
}

function renderWeeklyStudy(records, targetDate) {
  weekly.replaceChildren();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = dateAtNoon(targetDate);
    day.setDate(day.getDate() - offset);
    const dayString = localDateString(day);
    const minutesByStudent = students.map((student) => {
      const seconds = records
        .filter((record) => record.studentId === student.id && record.date === dayString)
        .reduce((sum, record) => sum + getElapsedSeconds(record), 0);
      return Math.floor(seconds / 60);
    });
    const column = createElement("button", `weekly-day${dayString === targetDate ? " is-selected" : ""}`);
    column.type = "button";
    column.setAttribute("role", "listitem");
    column.title = `${dayString} 기록 보기`;
    column.addEventListener("click", () => setSelectedDate(dayString));
    const bars = createElement("div", "weekly-bars");
    for (const [index, student] of students.entries()) {
      const minutes = minutesByStudent[index];
      const bar = createElement("span", `weekly-bar weekly-bar-${student.tone}`);
      bar.style.height = `${Math.min(100, Math.max(minutes ? 5 : 0, Math.round((minutes / 90) * 100)))}%`;
      bar.title = `${student.name} · ${minutes}분`;
      bar.setAttribute("aria-label", `${student.name} ${minutes}분`);
      bars.append(bar);
    }
    const label = createElement("span", "weekly-day-label", new Intl.DateTimeFormat("ko-KR", {
      month: "numeric",
      day: "numeric",
    }).format(day));
    column.append(bars, label);
    weekly.append(column);
  }
}

function formatRecentDate(updatedAt, fallbackDate) {
  const parsedDate = updatedAt ? new Date(updatedAt) : dateAtNoon(fallbackDate);
  const value = Number.isNaN(parsedDate.getTime()) ? dateAtNoon(fallbackDate) : parsedDate;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

const choiceLabels = ["①", "②", "③", "④", "⑤"];

function isActiveSubjectRecord(record) {
  const taskId = String(record?.taskId || "");
  return !taskId.startsWith("math-") && !taskId.startsWith("practice-math-");
}

function renderDateResults(records, datasets, targetDate) {
  const studentNames = new Map(students.map((student) => [student.id, student.name]));
  const dayResults = records
    .filter((record) => record.date === targetDate)
    .flatMap((record) =>
      Object.entries(record.questionResults || {}).map(([questionId, entry]) => ({
        ...entry,
        studentId: record.studentId,
        date: record.date,
        taskId: record.taskId,
        questionId,
      })),
    )
    .filter((item) => item.result === "correct" || item.result === "wrong")
    .sort((a, b) => (Date.parse(b.updatedAt || "") || 0) - (Date.parse(a.updatedAt || "") || 0))
    .slice(0, 30);

  if (recentCount) {
    recentCount.textContent = `${dayResults.length}건`;
  }
  recent.replaceChildren();
  if (!dayResults.length) {
    const formatted = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(dateAtNoon(targetDate));
    recent.append(createElement("div", "empty-state", `${formatted}에는 채점·단어 기록이 없어요.`));
    return;
  }
  for (const item of dayResults) {
    const row = createElement("div", "recent-row");
    const label = createElement("div", "recent-result-label");
    const isVocab = item.taskId === VOCAB_TASK_ID || item.questionId.startsWith("word-");
    let titleText;
    let subjectName;
    if (isVocab) {
      const wordEntry = vocabById.get(item.questionId);
      const wordText = wordEntry ? `${wordEntry.word} (${wordEntry.meaning})` : item.questionId;
      titleText = `${studentNames.get(item.studentId) || "학생"} · ${wordText}`;
      subjectName = "영어 단어";
    } else {
      const picked = typeof item.selectedAnswer === "number" && choiceLabels[item.selectedAnswer]
        ? ` · 선택 ${choiceLabels[item.selectedAnswer]}`
        : "";
      titleText = `${studentNames.get(item.studentId) || "학생"} · ${item.questionId}${picked}`;
      const dataset = datasets.find((itemDataset) => itemDataset.studentId === item.studentId);
      subjectName = dataset?.subjects.find((subject) =>
        item.taskId.startsWith(`${subject.id}-`) || item.taskId.startsWith(`practice-${subject.id}-`),
      )?.name || "문항";
    }
    const title = createElement("span", "", titleText);
    const detail = createElement("small", "", `${subjectName} · ${formatRecentDate(item.updatedAt, item.date)}`);
    label.append(title, detail);
    const statusLabel = isVocab
      ? (item.result === "correct" ? "알고 있음" : "모름")
      : (item.result === "correct" ? "맞음" : "틀림");
    const status = createElement("strong", item.result === "correct" ? "result-correct" : "result-wrong", statusLabel);
    row.append(label, status);
    recent.append(row);
  }
}

function renderDashboard() {
  if (!cachedDatasets) return;
  const records = getAllTaskRecords().filter(isActiveSubjectRecord);
  const studentResults = cachedDatasets.map((dataset) => renderStudent(dataset, records, selectedDate));
  grid.replaceChildren(...studentResults.map((item) => item.card));

  const isToday = selectedDate === todayString;
  const formattedFull = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full" }).format(dateAtNoon(selectedDate));
  const formattedShort = new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" }).format(dateAtNoon(selectedDate));
  dashboardDate.textContent = isToday ? `${formattedFull} (오늘)` : formattedFull;
  if (sectionTitle) {
    sectionTitle.textContent = isToday ? "오늘의 학습 현황" : `${formattedShort} 학습 현황`;
  }
  if (weeklyTitle) {
    weeklyTitle.textContent = isToday ? "최근 7일 학습 시간" : `${formattedShort} 기준 최근 7일 학습 시간`;
  }
  if (recentTitle) {
    recentTitle.textContent = isToday ? "오늘 풀이 · 단어 기록" : `${formattedShort} 풀이 · 단어 기록`;
  }
  if (dateInput) dateInput.value = selectedDate;
  if (todayBtn) todayBtn.disabled = isToday;

  renderFamilySummary(studentResults);
  renderWeeklyStudy(records, selectedDate);
  renderDateResults(records, cachedDatasets, selectedDate);
  errorMessage.hidden = true;
}

function setSelectedDate(nextDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
  selectedDate = nextDate;
  renderDashboard();
}

async function initialize() {
  try {
    if (!cachedDatasets) {
      const [datasets, vocabDataset] = await Promise.all([
        Promise.all(students.map((student) => loadStudentData(student.id))),
        loadVocabularyData().catch(() => null),
      ]);
      cachedDatasets = datasets;
      if (vocabDataset?.words) {
        vocabById = new Map(vocabDataset.words.map((w) => [w.id, w]));
      }
    }
    renderDashboard();
  } catch (error) {
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
    grid.replaceChildren();
    console.error("Could not load dashboard data.", error);
  }
}

dateInput?.addEventListener("change", () => {
  if (dateInput.value) setSelectedDate(dateInput.value);
});
prevDayBtn?.addEventListener("click", () => setSelectedDate(shiftDate(selectedDate, -1)));
nextDayBtn?.addEventListener("click", () => setSelectedDate(shiftDate(selectedDate, 1)));
todayBtn?.addEventListener("click", () => setSelectedDate(todayString));

document.querySelector("#sync-state").textContent = "연결 확인 중…";
window.addEventListener("harumaster:sync-state", (event) => {
  document.querySelector("#sync-state").textContent = event.detail.message;
});
window.addEventListener("harumaster:records-merged", renderDashboard);
window.addEventListener("harumaster:records-changed", renderDashboard);
watchFirebaseSession(() => {}, { requireAuth: true });
initialize();
