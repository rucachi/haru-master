import { loadStudentData } from "./data-service.js";
import { createDailyPlan } from "./daily-plan.js";
import { watchFirebaseSession } from "./firebase-sync.js";
import { getAllTaskRecords, getElapsedSeconds } from "./storage.js";

const students = [
  { id: "chahye", name: "차혜", exam: "중학교 1학년 기말고사" },
  { id: "nakyeong", name: "나경", exam: "고등학교 진단평가" },
];
const today = new Date();
const date = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function createStat(label, value) {
  const box = document.createElement("div");
  box.className = "dashboard-stat";
  const strong = document.createElement("strong");
  strong.textContent = value;
  const small = document.createElement("span");
  small.textContent = label;
  box.append(strong, small);
  return box;
}

function renderStudent(dataset) {
  const plan = createDailyPlan(dataset, date);
  const records = getAllTaskRecords().filter((record) => record.studentId === dataset.studentId && record.date === date);
  const completed = records.filter((record) => record.completed).length;
  const seconds = records.reduce((sum, record) => sum + getElapsedSeconds(record), 0);
  const results = records.flatMap((record) => Object.entries(record.questionResults || {}).map(([questionId, entry]) => ({
    questionId,
    result: entry.result,
    updatedAt: entry.updatedAt,
  })));
  const checked = results.filter((item) => item.result === "correct" || item.result === "wrong");
  const correct = checked.filter((item) => item.result === "correct").length;
  const accuracy = checked.length ? `${Math.round((correct / checked.length) * 100)}%` : "—";

  const card = document.createElement("article");
  card.className = "card student-dashboard-card";
  const title = document.createElement("h2");
  title.textContent = dataset.studentName;
  const subtitle = document.createElement("p");
  subtitle.className = "dashboard-subtitle";
  subtitle.textContent = students.find((student) => student.id === dataset.studentId)?.exam || "학습 현황";
  const stats = document.createElement("div");
  stats.className = "dashboard-stats";
  stats.append(
    createStat("학습 시간", `${Math.floor(seconds / 60)}분`),
    createStat("완료 블록", `${completed} / ${plan.tasks.length}`),
    createStat("기록 정답률", accuracy),
  );
  const progress = document.createElement("div");
  progress.className = "progress-track dashboard-progress";
  const fill = document.createElement("span");
  const percentage = Math.min(100, Math.floor((seconds / 60 / 90) * 100));
  fill.style.width = `${percentage}%`;
  progress.append(fill);
  const caption = document.createElement("p");
  caption.textContent = `오늘 목표 90분 · ${Math.min(90, Math.floor(seconds / 60))}분 학습`;
  card.append(title, subtitle, stats, progress, caption);
  return { card, results };
}

async function initialize() {
  const grid = document.querySelector("#dashboard-grid");
  const recent = document.querySelector("#recent-results");
  try {
    const datasets = await Promise.all(students.map((student) => loadStudentData(student.id)));
    grid.replaceChildren();
    const results = datasets.map(renderStudent);
    for (const item of results) grid.append(item.card);

    const allResults = getAllTaskRecords().flatMap((record) => Object.entries(record.questionResults || {}).map(([questionId, entry]) => ({
      studentId: record.studentId,
      date: record.date,
      questionId,
      result: entry.result,
      updatedAt: entry.updatedAt,
    })))
      .filter((item) => item.result === "correct" || item.result === "wrong")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 12);
    recent.replaceChildren();
    if (!allResults.length) {
      recent.innerHTML = '<div class="empty-state">아직 기록된 풀이가 없어요. 학습을 시작하면 여기에 표시됩니다.</div>';
    } else {
      for (const item of allResults) {
        const row = document.createElement("div");
        row.className = "recent-row";
        const label = document.createElement("div");
        const title = document.createElement("span");
        title.textContent = `${students.find((student) => student.id === item.studentId)?.name || "학생"} · ${item.questionId}`;
        const dateLabel = document.createElement("small");
        dateLabel.textContent = item.date;
        label.append(title, dateLabel);
        const status = document.createElement("strong");
        status.className = item.result === "correct" ? "result-correct" : "result-wrong";
        status.textContent = item.result === "correct" ? "맞음" : "틀림";
        row.append(label, status);
        recent.append(row);
      }
    }
  } catch (error) {
    document.querySelector("#dashboard-error").textContent = error.message;
    document.querySelector("#dashboard-error").hidden = false;
    grid.replaceChildren();
    console.error("Could not load dashboard data.", error);
  }
}

document.querySelector("#sync-state").textContent = "이 기기에 저장됨 · Firebase 미연결";
window.addEventListener("harumaster:sync-state", (event) => {
  document.querySelector("#sync-state").textContent = event.detail.message;
});
window.addEventListener("harumaster:records-merged", initialize);
window.addEventListener("harumaster:records-changed", initialize);
watchFirebaseSession(() => {});
initialize();
