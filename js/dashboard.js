import { loadStudentData, loadVocabularyData } from "./data-service.js?v=20261217c";
import { createDailyPlan, examDaysRemaining } from "./daily-plan.js?v=20261218a";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const VOCAB_TASK_ID = "vocab-daily";
const students = [
  { id: "chahye", name: "李⑦삙", exam: "以묓븰援?1?숇뀈 湲곕쭚怨좎궗", tone: "peach" },
  { id: "nakyeong", name: "?섍꼍", exam: "怨좊벑?숆탳 吏꾨떒?됯?", tone: "lavender" },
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
  const accuracy = checked.length ? `${Math.round((correct / checked.length) * 100)}%` : "??;
  const minutes = Math.floor(seconds / 60);
  const goal = plan.totalMinutes || 90;

  const vocabRecord = recordsByTask.get(VOCAB_TASK_ID);
  const vocabResults = getTaskResults(vocabRecord);
  const vocabChecked = vocabResults.filter((item) => item.result === "correct" || item.result === "wrong");
  const vocabCorrect = vocabChecked.filter((item) => item.result === "correct").length;
  const vocabSeconds = vocabRecord ? getElapsedSeconds(vocabRecord) : 0;
  const vocabMinutes = Math.floor(vocabSeconds / 60);
  const vocabWordCount = Math.max(vocabChecked.length, readLocalVocabCount(dataset.studentId, targetDate));
  const vocabAccuracy = vocabChecked.length ? `${Math.round((vocabCorrect / vocabChecked.length) * 100)}%` : "??;

  const card = createElement(
    "article",
    `card student-dashboard-card student-${students.find((student) => student.id === dataset.studentId)?.tone || "peach"}`,
  );
  const heading = createElement("div", "student-card-heading");
  const identity = createElement("div");
  const title = createElement("h3", "", dataset.studentName);
  const student = students.find((item) => item.id === dataset.studentId);
  const subtitle = createElement("p", "dashboard-subtitle", student?.exam || "?숈뒿 ?꾪솴");
  identity.append(title, subtitle);
  const daysLeft = examDaysRemaining(dataset.studentId, dateAtNoon(targetDate));
  const examBadge = createElement("span", "exam-countdown", `D-${daysLeft}`);
  examBadge.setAttribute("aria-label", `?쒗뿕源뚯? ${daysLeft}??);
  heading.append(identity, examBadge);

  const stats = createElement("div", "dashboard-stats");
  stats.append(
    createStat("?숈뒿 ?쒓컙", `${minutes}遺?),
    createStat("?꾨즺 釉붾줉", `${completed} / ${plan.tasks.length}`),
    createStat("湲곕줉 ?뺣떟瑜?, accuracy),
  );

  const progress = createElement("div", "progress-track dashboard-progress");
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", `${dataset.studentName} 紐⑺몴 ?숈뒿 ?쒓컙`);
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", String(goal));
  progress.setAttribute("aria-valuenow", String(Math.min(goal, minutes)));
  const fill = createElement("span");
  fill.style.width = `${Math.min(100, Math.floor((minutes / goal) * 100))}%`;
  progress.append(fill);
  const caption = createElement("p", "dashboard-goal-caption", `紐⑺몴 ${goal}遺?쨌 ${minutes}遺??숈뒿 쨌 ?곸뼱 ?⑥뼱 ${vocabWordCount}媛?);

  const taskList = createElement("div", "dashboard-task-list");
  if (!plan.tasks.length) {
    taskList.append(createElement("p", "empty-state", "?좏깮???좎쭨??怨꾪쉷???숈뒿 ??ぉ???놁뼱??"));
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
      createElement("span", "", `${task.minutes}遺?紐⑺몴 쨌 ${Math.floor(taskSeconds / 60)}遺??숈뒿 쨌 ${answered}/${task.questions.length}臾명빆 湲곕줉`),
    );
    const state = record?.completed
      ? "?꾨즺"
      : (taskSeconds || answered ? "吏꾪뻾 以? : "?湲?);
    const status = createElement("span", `dashboard-task-status${record?.completed ? " is-done" : ""}`, state);
    const link = createElement("a", "task-open-link", record?.completed ? "?ㅼ떆 蹂닿린" : "?닿린");
    link.href = `study.html?student=${encodeURIComponent(dataset.studentId)}&date=${encodeURIComponent(targetDate)}&task=${index}`;
    link.setAttribute("aria-label", `${task.subjectName} ${record?.completed ? "?ㅼ떆 蹂닿린" : "?숈뒿 ?닿린"}`);
    row.append(info, status, link);
    taskList.append(row);
  }

  // English vocabulary row
  const vocabRow = createElement("div", "dashboard-task-row dashboard-vocab-row");
  const vocabInfo = createElement("div", "dashboard-task-info");
  const vocabSummaryText = vocabWordCount
    ? `${vocabMinutes}遺??숈뒿 쨌 ${vocabWordCount}?⑥뼱 ?숈뒿 쨌 ?뺣떟瑜?${vocabAccuracy}`
    : "?꾩쭅 ?숈뒿???⑥뼱媛 ?놁뼱??;
  vocabInfo.append(
    createElement("strong", "", "?곸뼱 ?⑥뼱 ?숈뒿"),
    createElement("span", "", vocabSummaryText),
  );
  const vocabState = vocabRecord?.completed
    ? "?꾨즺"
    : (vocabWordCount || vocabSeconds ? "吏꾪뻾 以? : "?湲?);
  const vocabStatus = createElement("span", `dashboard-task-status${vocabRecord?.completed ? " is-done" : ""}`, vocabState);
  const vocabLink = createElement("a", "task-open-link", "?닿린");
  vocabLink.href = `vocabulary.html?student=${encodeURIComponent(dataset.studentId)}`;
  vocabLink.setAttribute("aria-label", `${dataset.studentName} ?곸뼱 ?⑥뼱 ?숈뒿 ?닿린`);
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

  document.querySelector("#family-study-time").textContent = `${totals.minutes}遺?;
  document.querySelector("#family-completion").textContent = `${totals.completed} / ${totals.taskCount}`;
  document.querySelector("#family-accuracy").textContent = totals.checked
    ? `${Math.round((totals.correct / totals.checked) * 100)}%`
    : "??;
  document.querySelector("#family-answer-count").textContent = totals.checked
    ? `${totals.checked}嫄?梨꾩젏 湲곕줉`
    : "梨꾩젏 湲곕줉???꾩쭅 ?놁뼱??;

  const vocabCountEl = document.querySelector("#family-vocab-count");
  const vocabDetailEl = document.querySelector("#family-vocab-detail");
  if (vocabCountEl && vocabDetailEl) {
    vocabCountEl.textContent = `${totals.vocabWords}?⑥뼱`;
    if (totals.vocabChecked) {
      const pct = Math.round((totals.vocabCorrect / totals.vocabChecked) * 100);
      vocabDetailEl.textContent = `?뚭퀬 ?덉쓬 ${pct}% 쨌 ${totals.vocabMinutes}遺??숈뒿`;
    } else if (totals.vocabWords) {
      vocabDetailEl.textContent = `${totals.vocabMinutes}遺??숈뒿`;
    } else {
      vocabDetailEl.textContent = "?꾩쭅 ?⑥뼱 湲곕줉???놁뼱??;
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
    column.title = `${dayString} 湲곕줉 蹂닿린`;
    column.addEventListener("click", () => setSelectedDate(dayString));
    const bars = createElement("div", "weekly-bars");
    for (const [index, student] of students.entries()) {
      const minutes = minutesByStudent[index];
      const bar = createElement("span", `weekly-bar weekly-bar-${student.tone}`);
      bar.style.height = `${Math.min(100, Math.max(minutes ? 5 : 0, Math.round((minutes / 90) * 100)))}%`;
      bar.title = `${student.name} 쨌 ${minutes}遺?;
      bar.setAttribute("aria-label", `${student.name} ${minutes}遺?);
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

const choiceLabels = ["??, "??, "??, "??, "??];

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
    recentCount.textContent = `${dayResults.length}嫄?;
  }
  recent.replaceChildren();
  if (!dayResults.length) {
    const formatted = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(dateAtNoon(targetDate));
    recent.append(createElement("div", "empty-state", `${formatted}?먮뒗 梨꾩젏쨌?⑥뼱 湲곕줉???놁뼱??`));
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
      titleText = `${studentNames.get(item.studentId) || "?숈깮"} 쨌 ${wordText}`;
      subjectName = "?곸뼱 ?⑥뼱";
    } else {
      const picked = typeof item.selectedAnswer === "number" && choiceLabels[item.selectedAnswer]
        ? ` 쨌 ?좏깮 ${choiceLabels[item.selectedAnswer]}`
        : "";
      titleText = `${studentNames.get(item.studentId) || "?숈깮"} 쨌 ${item.questionId}${picked}`;
      const dataset = datasets.find((itemDataset) => itemDataset.studentId === item.studentId);
      subjectName = dataset?.subjects.find((subject) =>
        item.taskId.startsWith(`${subject.id}-`) || item.taskId.startsWith(`practice-${subject.id}-`),
      )?.name || "臾명빆";
    }
    const title = createElement("span", "", titleText);
    const detail = createElement("small", "", `${subjectName} 쨌 ${formatRecentDate(item.updatedAt, item.date)}`);
    label.append(title, detail);
    const statusLabel = isVocab
      ? (item.result === "correct" ? "?뚭퀬 ?덉쓬" : "紐⑤쫫")
      : (item.result === "correct" ? "留욎쓬" : "?由?);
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
  dashboardDate.textContent = isToday ? `${formattedFull} (?ㅻ뒛)` : formattedFull;
  if (sectionTitle) {
    sectionTitle.textContent = isToday ? "?ㅻ뒛???숈뒿 ?꾪솴" : `${formattedShort} ?숈뒿 ?꾪솴`;
  }
  if (weeklyTitle) {
    weeklyTitle.textContent = isToday ? "理쒓렐 7???숈뒿 ?쒓컙" : `${formattedShort} 湲곗? 理쒓렐 7???숈뒿 ?쒓컙`;
  }
  if (recentTitle) {
    recentTitle.textContent = isToday ? "?ㅻ뒛 ???쨌 ?⑥뼱 湲곕줉" : `${formattedShort} ???쨌 ?⑥뼱 湲곕줉`;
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

document.querySelector("#sync-state").textContent = "?곌껐 ?뺤씤 以묅?;
window.addEventListener("harumaster:sync-state", (event) => {
  document.querySelector("#sync-state").textContent = event.detail.message;
});
window.addEventListener("harumaster:records-merged", renderDashboard);
window.addEventListener("harumaster:records-changed", renderDashboard);
watchFirebaseSession(() => {}, { requireAuth: true });
initialize();
