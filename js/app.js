import { loadStudentData } from "./data-service.js";
import { createDailyPlan, DEFAULT_EXAM_DATES, examDaysRemaining } from "./daily-plan.js";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const studentLabels = {
  chahye: { name: "차혜", exam: "중학교 1학년 기말고사" },
  nakyeong: { name: "나경", exam: "고등학교 진단평가" },
};

const elements = {
  date: document.querySelector("#study-date"),
  weeklyDayWrap: document.querySelector("#weekly-day-wrap"),
  weeklyDaySelect: document.querySelector("#weekly-day-select"),
  list: document.querySelector("#worksheet-list"),
  error: document.querySelector("#load-error"),
  total: document.querySelector("#question-total"),
  examTitle: document.querySelector("#exam-title"),
  examDate: document.querySelector("#exam-date"),
  progressLabel: document.querySelector("#progress-label"),
  progressBar: document.querySelector("#progress-bar"),
  progressCaption: document.querySelector("#progress-caption"),
};

let activeStudent = localStorage.getItem("harumaster.active-student") || "chahye";
let activeDataset = null;
let activePlan = null;

function localDateString(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function renderProgress(plan) {
  const records = getAllTaskRecords().filter(
    (record) => record.studentId === activeStudent && record.date === plan.date,
  );
  const completed = records.filter((record) => record.completed).length;
  const elapsed = records.reduce((sum, record) => sum + getElapsedSeconds(record), 0);
  const minutes = Math.min(90, Math.floor(elapsed / 60));
  const percent = Math.min(100, Math.round((minutes / 90) * 100));
  elements.progressLabel.textContent = `${minutes} / 90분`;
  elements.progressBar.style.width = `${percent}%`;
  elements.progressCaption.textContent = completed
    ? `${completed}개 학습 블록을 완료했어요.`
    : "학습지를 시작하면 진행 상황이 여기에 표시돼요.";
}

function renderTasks(dataset, plan) {
  elements.list.replaceChildren();
  const dayPrefix = plan.scheduleEntry ? `${plan.scheduleEntry.label} · ` : "";
  elements.total.textContent = `${dayPrefix}${plan.tasks.length}개 학습 블록 · ${plan.tasks.reduce((n, task) => n + task.questions.length, 0)}문항`;

  if (!plan.tasks.length) {
    elements.list.innerHTML = '<div class="card empty-state">아직 학습할 문항이 없어요.</div>';
    return;
  }

  for (const [index, task] of plan.tasks.entries()) {
    const record = getAllTaskRecords().find(
      (item) => item.studentId === activeStudent && item.date === plan.date && item.taskId === task.id,
    );
    const card = document.createElement("article");
    card.className = "card worksheet-card";
    const time = document.createElement("div");
    time.className = "task-time";
    time.innerHTML = `<strong>${task.minutes}</strong><small>분</small>`;

    const info = document.createElement("div");
    info.className = "task-info";
    const title = document.createElement("h3");
    title.textContent = `${index + 1}. ${task.subjectName} 학습`;
    const description = document.createElement("p");
    description.textContent = task.scope
      ? `범위: ${task.scope}`
      : `${task.questions.length}문항을 풀고 바로 채점·기록할 수 있어요.`;
    const badges = document.createElement("div");
    badges.className = "task-badges";
    const subjectBadge = document.createElement("span");
    subjectBadge.className = "tag";
    subjectBadge.textContent = task.subjectName;
    const countBadge = document.createElement("span");
    countBadge.className = "tag";
    countBadge.textContent = `${task.questions.length}문항`;
    badges.append(subjectBadge, countBadge);
    info.append(title, description, badges);

    const status = document.createElement("div");
    status.className = "task-status";
    if (record && record.completed) {
      const done = document.createElement("span");
      done.className = "done-label";
      done.textContent = "완료";
      status.append(done);
    }
    const start = document.createElement("a");
    start.className = "button button-primary";
    start.href = `study.html?student=${encodeURIComponent(activeStudent)}&date=${encodeURIComponent(plan.date)}&task=${index}`;
    start.textContent = record && record.completed ? "다시 보기" : "학습 시작";
    status.append(start);
    card.append(time, info, status);
    elements.list.append(card);
  }
  renderProgress(plan);
}

function syncWeeklySelector(dataset, plan) {
  const schedule = dataset.weeklySchedule;
  if (!Array.isArray(schedule) || !schedule.length) {
    elements.weeklyDayWrap.hidden = true;
    elements.weeklyDaySelect.replaceChildren();
    return;
  }
  elements.weeklyDayWrap.hidden = false;
  elements.weeklyDaySelect.replaceChildren();
  for (const entry of schedule) {
    const option = document.createElement("option");
    option.value = entry.date;
    option.textContent = entry.label;
    elements.weeklyDaySelect.append(option);
  }
  if (plan.scheduleEntry) {
    elements.weeklyDaySelect.value = plan.scheduleEntry.date;
  }
}

async function render() {
  elements.error.hidden = true;
  const date = elements.date.value || localDateString();
  const profile = studentLabels[activeStudent];
  elements.examTitle.textContent = `${profile.name} · ${profile.exam}`;
  const days = examDaysRemaining(activeStudent, new Date(`${date}T00:00:00`));
  elements.examDate.textContent = `${new Date(`${DEFAULT_EXAM_DATES[activeStudent]}T00:00:00`).toLocaleDateString("ko-KR")} 목표 · D-${days}`;
  elements.list.innerHTML = '<div class="card loading-card">오늘의 학습지를 준비하고 있어요…</div>';

  try {
    activeDataset = await loadStudentData(activeStudent);
    activePlan = createDailyPlan(activeDataset, date);
    syncWeeklySelector(activeDataset, activePlan);
    renderTasks(activeDataset, activePlan);
  } catch (error) {
    elements.weeklyDayWrap.hidden = true;
    elements.list.replaceChildren();
    elements.error.textContent = error.message;
    elements.error.hidden = false;
    elements.total.textContent = "자료 없음";
    console.error("Could not render the daily worksheet.", error);
  }
}

for (const tab of document.querySelectorAll(".student-tab")) {
  tab.addEventListener("click", () => {
    activeStudent = tab.dataset.student;
    localStorage.setItem("harumaster.active-student", activeStudent);
    for (const item of document.querySelectorAll(".student-tab")) {
      item.classList.toggle("is-active", item === tab);
    }
    render();
  });
}

elements.date.value = localDateString();
elements.date.addEventListener("change", render);
elements.weeklyDaySelect.addEventListener("change", () => {
  if (elements.weeklyDaySelect.value) {
    elements.date.value = elements.weeklyDaySelect.value;
    render();
  }
});
for (const tab of document.querySelectorAll(".student-tab")) {
  tab.classList.toggle("is-active", tab.dataset.student === activeStudent);
}
window.addEventListener("harumaster:sync-state", (event) => {
  const badge = document.querySelector("#sync-state");
  badge.textContent = event.detail.message;
  badge.title = event.detail.message;
});
window.addEventListener("harumaster:records-merged", () => {
  if (activeDataset && activePlan) renderTasks(activeDataset, activePlan);
});
watchFirebaseSession(() => {}, { requireAuth: true });
render();
