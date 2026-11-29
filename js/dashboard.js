import { loadStudentData } from "./data-service.js";
import { createDailyPlan, examDaysRemaining } from "./daily-plan.js";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const students = [
  { id: "chahye", name: "차혜", exam: "중학교 1학년 기말고사", tone: "peach" },
  { id: "nakyeong", name: "나경", exam: "고등학교 진단평가", tone: "lavender" },
];
const today = new Date();
const date = localDateString(today);
const dashboardDate = document.querySelector("#dashboard-date");
const grid = document.querySelector("#dashboard-grid");
const recent = document.querySelector("#recent-results");
const weekly = document.querySelector("#weekly-study");
const errorMessage = document.querySelector("#dashboard-error");

function localDateString(value) {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function dateAtNoon(dateString) {
  return new Date(`${dateString}T12:00:00`);
}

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

function renderStudent(dataset, records) {
  const plan = createDailyPlan(dataset, date);
  const taskRecords = records.filter((record) =>
    record.studentId === dataset.studentId && record.date === date,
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

  const card = createElement("article", `card student-dashboard-card student-${students.find((student) => student.id === dataset.studentId)?.tone || "peach"}`);
  const heading = createElement("div", "student-card-heading");
  const identity = createElement("div");
  const title = createElement("h3", "", dataset.studentName);
  const student = students.find((item) => item.id === dataset.studentId);
  const subtitle = createElement("p", "dashboard-subtitle", student?.exam || "학습 현황");
  identity.append(title, subtitle);
  const daysLeft = examDaysRemaining(dataset.studentId, dateAtNoon(date));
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
  progress.setAttribute("aria-label", `${dataset.studentName} 오늘 목표 학습 시간`);
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", String(goal));
  progress.setAttribute("aria-valuenow", String(Math.min(goal, minutes)));
  const fill = createElement("span");
  fill.style.width = `${Math.min(100, Math.floor((minutes / goal) * 100))}%`;
  progress.append(fill);
  const caption = createElement("p", "dashboard-goal-caption", `오늘 목표 ${goal}분 · ${minutes}분 학습`);

  const taskList = createElement("div", "dashboard-task-list");
  if (!plan.tasks.length) {
    taskList.append(createElement("p", "empty-state", "오늘 계획된 학습 항목이 없어요."));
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
    link.href = `study.html?student=${encodeURIComponent(dataset.studentId)}&date=${encodeURIComponent(date)}&task=${index}`;
    link.setAttribute("aria-label", `${task.subjectName} ${record?.completed ? "다시 보기" : "학습 열기"}`);
    row.append(info, status, link);
    taskList.append(row);
  }

  card.append(heading, stats, progress, caption, taskList);
  return {
    card,
    minutes,
    completed,
    taskCount: plan.tasks.length,
    correct,
    checked: checked.length,
  };
}

function renderFamilySummary(studentResults) {
  const totals = studentResults.reduce((sum, item) => ({
    minutes: sum.minutes + item.minutes,
    completed: sum.completed + item.completed,
    taskCount: sum.taskCount + item.taskCount,
    correct: sum.correct + item.correct,
    checked: sum.checked + item.checked,
  }), { minutes: 0, completed: 0, taskCount: 0, correct: 0, checked: 0 });

  document.querySelector("#family-study-time").textContent = `${totals.minutes}분`;
  document.querySelector("#family-completion").textContent = `${totals.completed} / ${totals.taskCount}`;
  document.querySelector("#family-accuracy").textContent = totals.checked
    ? `${Math.round((totals.correct / totals.checked) * 100)}%`
    : "—";
  document.querySelector("#family-answer-count").textContent = totals.checked
    ? `${totals.checked}문항 채점 기록`
    : "채점 기록이 아직 없어요";
}

function renderWeeklyStudy(records) {
  weekly.replaceChildren();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = dateAtNoon(date);
    day.setDate(day.getDate() - offset);
    const dayString = localDateString(day);
    const minutesByStudent = students.map((student) => {
      const seconds = records
        .filter((record) => record.studentId === student.id && record.date === dayString)
        .reduce((sum, record) => sum + getElapsedSeconds(record), 0);
      return Math.floor(seconds / 60);
    });
    const column = createElement("div", "weekly-day");
    column.setAttribute("role", "listitem");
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

function renderRecentResults(records, datasets) {
  const studentNames = new Map(students.map((student) => [student.id, student.name]));
  const allResults = records.flatMap((record) =>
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
    .slice(0, 12);

  recent.replaceChildren();
  if (!allResults.length) {
    recent.append(createElement("div", "empty-state", "아직 풀이 기록이 없어요. 학습을 시작하면 여기에 표시됩니다."));
    return;
  }
  for (const item of allResults) {
    const row = createElement("div", "recent-row");
    const label = createElement("div", "recent-result-label");
    const picked = typeof item.selectedAnswer === "number" && choiceLabels[item.selectedAnswer]
      ? ` · 선택 ${choiceLabels[item.selectedAnswer]}`
      : "";
    const title = createElement("span", "", `${studentNames.get(item.studentId) || "학생"} · ${item.questionId}${picked}`);
    const dataset = datasets.find((itemDataset) => itemDataset.studentId === item.studentId);
    const subjectName = dataset?.subjects.find((subject) =>
      item.taskId.startsWith(`${subject.id}-`) || item.taskId.startsWith(`practice-${subject.id}-`),
    )?.name || "문항";
    const detail = createElement("small", "", `${subjectName} · ${formatRecentDate(item.updatedAt, item.date)}`);
    label.append(title, detail);
    const status = createElement("strong", item.result === "correct" ? "result-correct" : "result-wrong",
      item.result === "correct" ? "맞음" : "틀림");
    row.append(label, status);
    recent.append(row);
  }
}

async function initialize() {
  try {
    const datasets = await Promise.all(students.map((student) => loadStudentData(student.id)));
    const records = getAllTaskRecords().filter(isActiveSubjectRecord);
    const studentResults = datasets.map((dataset) => renderStudent(dataset, records));
    grid.replaceChildren(...studentResults.map((item) => item.card));
    dashboardDate.textContent = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full" }).format(dateAtNoon(date));
    renderFamilySummary(studentResults);
    renderWeeklyStudy(records);
    renderRecentResults(records, datasets);
    errorMessage.hidden = true;
  } catch (error) {
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
    grid.replaceChildren();
    console.error("Could not load dashboard data.", error);
  }
}

document.querySelector("#sync-state").textContent = "연결 확인 중…";
window.addEventListener("harumaster:sync-state", (event) => {
  document.querySelector("#sync-state").textContent = event.detail.message;
});
window.addEventListener("harumaster:records-merged", initialize);
window.addEventListener("harumaster:records-changed", initialize);
watchFirebaseSession(() => {}, { requireAuth: true });
initialize();
