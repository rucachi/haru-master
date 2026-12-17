import { loadStudentData } from "./data-service.js";
import { buildExtendedSchedule, createDailyPlan, DEFAULT_EXAM_DATES, examDaysRemaining } from "./daily-plan.js?v=20261218a";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const studentLabels = {
  chahye: { name: "李⑦삙", exam: "以묓븰援?1?숇뀈 湲곕쭚怨좎궗" },
  nakyeong: { name: "?섍꼍", exam: "怨좊벑?숆탳 吏꾨떒?됯?" },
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
  vocabPill: document.querySelector("#vocab-home-pill"),
  vocabDesc: document.querySelector("#vocab-home-desc"),
  vocabBadges: document.querySelector("#vocab-home-badges"),
  vocabLink: document.querySelector("#vocab-home-link"),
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
  elements.progressLabel.textContent = `${minutes} / 90遺?;
  elements.progressBar.style.width = `${percent}%`;
  elements.progressCaption.textContent = completed
    ? `${completed}媛??숈뒿 釉붾줉???꾨즺?덉뼱??`
    : "?숈뒿吏瑜??쒖옉?섎㈃ 吏꾪뻾 ?곹솴???ш린???쒖떆?쇱슂.";
}

function renderTasks(dataset, plan) {
  elements.list.replaceChildren();
  const dayPrefix = plan.scheduleEntry ? `${plan.scheduleEntry.label} 쨌 ` : "";
  elements.total.textContent = `${dayPrefix}${plan.tasks.length}媛??숈뒿 釉붾줉 쨌 ${plan.tasks.reduce((n, task) => n + task.questions.length, 0)}臾명빆`;

  if (!plan.tasks.length) {
    elements.list.innerHTML = '<div class="card empty-state">?꾩쭅 ?숈뒿??臾명빆???놁뼱??</div>';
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
    time.innerHTML = `<strong>${task.minutes}</strong><small>遺?/small>`;

    const info = document.createElement("div");
    info.className = "task-info";
    const title = document.createElement("h3");
    title.textContent = `${index + 1}. ${task.subjectName} ?숈뒿`;
    const description = document.createElement("p");
    description.textContent = task.scope
      ? `踰붿쐞: ${task.scope}`
      : `${task.questions.length}臾명빆???怨?諛붾줈 梨꾩젏쨌湲곕줉?????덉뼱??`;
    const badges = document.createElement("div");
    badges.className = "task-badges";
    const subjectBadge = document.createElement("span");
    subjectBadge.className = "tag";
    subjectBadge.textContent = task.subjectName;
    const countBadge = document.createElement("span");
    countBadge.className = "tag";
    countBadge.textContent = `${task.questions.length}臾명빆`;
    badges.append(subjectBadge, countBadge);
    info.append(title, description, badges);

    const status = document.createElement("div");
    status.className = "task-status";
    if (record && record.completed) {
      const done = document.createElement("span");
      done.className = "done-label";
      done.textContent = "?꾨즺";
      status.append(done);
    }
    const start = document.createElement("a");
    start.className = "button button-primary";
    start.href = `study.html?student=${encodeURIComponent(activeStudent)}&date=${encodeURIComponent(plan.date)}&task=${index}`;
    start.textContent = record && record.completed ? "?ㅼ떆 蹂닿린" : "?숈뒿 ?쒖옉";
    status.append(start);
    card.append(time, info, status);
    elements.list.append(card);
  }
  renderProgress(plan);
}

function syncWeeklySelector(dataset, plan) {
  const schedule = buildExtendedSchedule(dataset);
  if (!schedule.length) {
    elements.weeklyDayWrap.hidden = true;
    elements.weeklyDaySelect.replaceChildren();
    return;
  }
  elements.weeklyDayWrap.hidden = false;
  elements.weeklyDaySelect.replaceChildren();
  const studyGroup = document.createElement("optgroup");
  studyGroup.label = "吏꾨룄 ?숈뒿";
  const reviewGroup = document.createElement("optgroup");
  reviewGroup.label = "湲곕쭚怨좎궗 ?鍮?蹂듭뒿";
  for (const entry of schedule) {
    const option = document.createElement("option");
    option.value = entry.date;
    option.textContent = entry.label;
    (entry.isReview ? reviewGroup : studyGroup).append(option);
  }
  elements.weeklyDaySelect.append(studyGroup);
  if (reviewGroup.children.length) elements.weeklyDaySelect.append(reviewGroup);
  if (plan.scheduleEntry) {
    elements.weeklyDaySelect.value = plan.scheduleEntry.date;
  }
}

function renderVocabCard(date) {
  if (!elements.vocabLink) return;
  elements.vocabLink.href = `vocabulary.html?student=${encodeURIComponent(activeStudent)}`;

  let state = null;
  try {
    const all = JSON.parse(localStorage.getItem("harumaster.vocab.v1") || "{}");
    state = all && typeof all === "object" ? all[activeStudent] : null;
  } catch {
    state = null;
  }

  const settings = state?.settings || { rangeStart: 1, rangeEnd: 1800, dailyGoal: 30 };
  const rangeStart = settings.rangeStart || 1;
  const rangeEnd = settings.rangeEnd || 1800;
  const dailyGoal = settings.dailyGoal || 30;
  const studiedToday = Array.isArray(state?.dailyStudied?.[date]) ? state.dailyStudied[date].length : 0;
  const progressValues = Object.values(state?.progress || {});
  const dueCount = progressValues.filter((p) => p?.nextReviewDate && String(p.nextReviewDate) <= date).length;
  const unknownCount = progressValues.filter((p) => p?.isUnknown).length;

  elements.vocabPill.textContent = dueCount > 0
    ? `?ㅻ뒛 ${studiedToday} / ${dailyGoal}媛?쨌 蹂듭뒿 ?덉젙 ${dueCount}媛?
    : `?ㅻ뒛 ${studiedToday} / ${dailyGoal}媛?쨌 1,800?⑥뼱`;
  elements.vocabDesc.textContent =
    `${studentLabels[activeStudent].name} ?숈뒿 援ш컙 #${rangeStart}~#${rangeEnd} 쨌 ?곸뼱?믩쑜, ?삘넂?곸뼱, ?덈Ц 鍮덉뭏 ?뚯긽怨?1쨌3쨌7쨌14??蹂듭뒿`;

  elements.vocabBadges.replaceChildren();
  const labels = [
    `援ш컙 #${rangeStart}~#${rangeEnd}`,
    `?ㅻ뒛 ${studiedToday} / ${dailyGoal}媛?,
    ...(dueCount > 0 ? [`蹂듭뒿 ?덉젙 ${dueCount}媛?] : []),
    ...(unknownCount > 0 ? [`紐⑤쫫 ${unknownCount}媛?] : []),
  ];
  for (const label of labels) {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = label;
    elements.vocabBadges.append(tag);
  }
}

async function render() {
  elements.error.hidden = true;
  const date = elements.date.value || localDateString();
  renderVocabCard(date);
  const profile = studentLabels[activeStudent];
  elements.examTitle.textContent = `${profile.name} 쨌 ${profile.exam}`;
  const days = examDaysRemaining(activeStudent, new Date(`${date}T00:00:00`));
  elements.examDate.textContent = `${new Date(`${DEFAULT_EXAM_DATES[activeStudent]}T00:00:00`).toLocaleDateString("ko-KR")} 紐⑺몴 쨌 D-${days}`;
  elements.list.innerHTML = '<div class="card loading-card">?ㅻ뒛???숈뒿吏瑜?以鍮꾪븯怨??덉뼱?붴?/div>';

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
    elements.total.textContent = "?먮즺 ?놁쓬";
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
