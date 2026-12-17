export const DEFAULT_EXAM_DATES = {
  chahye: "2026-12-31",
  nakyeong: "2027-03-05",
};

const DAILY_MINUTES = 90;
const DEFAULT_QUESTION_MINUTES = 5;

function getQuestionMinutes(question) {
  const minutes = Number(question.estimatedMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_QUESTION_MINUTES;
}

function getQuestionsForTask(subject, dateNumber, minutes) {
  const questions = subject.questions;
  const questionCount = Math.max(1, Math.floor(minutes / DEFAULT_QUESTION_MINUTES));
  const start = (dateNumber * questionCount) % questions.length;
  const selected = [];
  let plannedMinutes = 0;

  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[(start + index) % questions.length];
    const questionMinutes = getQuestionMinutes(question);
    if (selected.length && plannedMinutes + questionMinutes > minutes) break;
    selected.push(question);
    plannedMinutes += questionMinutes;
  }
  return selected;
}

function dayNumber(dateString) {
  const date = new Date(`${dateString}T00:00:00`);
  return Math.floor(date.getTime() / 86400000);
}

export function examDaysRemaining(studentId, today = new Date()) {
  const target = new Date(`${DEFAULT_EXAM_DATES[studentId]}T00:00:00`);
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.ceil((target - current) / 86400000));
}

function addDays(dateString, days) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function formatKoreanDate(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}월 ${d}일 (${weekday})`;
}

/**
 * Extends a finished weekly schedule with review days up to the day before the exam.
 * Sundays are skipped like the original schedule; original days are spread evenly.
 */
export function buildExtendedSchedule(dataset) {
  const base = Array.isArray(dataset?.weeklySchedule) ? dataset.weeklySchedule : [];
  if (!base.length) return [];
  const examDate = DEFAULT_EXAM_DATES[dataset.studentId];
  if (!examDate) return base;
  const lastDate = base[base.length - 1].date;
  const reviewDates = [];
  for (let cursor = addDays(lastDate, 1); cursor < examDate; cursor = addDays(cursor, 1)) {
    const [y, m, d] = cursor.split("-").map(Number);
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0) continue;
    reviewDates.push(cursor);
  }
  if (!reviewDates.length) return base;

  const originalDays = base.map((entry) => entry.day);
  const lastReviewIndex = reviewDates.length - 1;
  // Reserve the final review date for a full wrap-up when there is room.
  const spreadCount = reviewDates.length >= 3 ? reviewDates.length - 1 : reviewDates.length;
  const reviewEntries = reviewDates.map((date, index) => {
    let reviewDays;
    let title;
    if (index < spreadCount) {
      reviewDays = originalDays.filter((_, dayIndex) =>
        Math.floor((dayIndex * spreadCount) / originalDays.length) === index);
      title = `${reviewDays[0]}~${reviewDays[reviewDays.length - 1]}일차 복습`;
      if (reviewDays.length === 1) title = `${reviewDays[0]}일차 복습`;
    } else {
      reviewDays = [...originalDays];
      title = "시험 전 총정리";
    }
    return {
      week: "review",
      day: `review-${index + 1}`,
      date,
      isReview: true,
      isFinal: index === lastReviewIndex && index >= spreadCount,
      reviewDays,
      label: `복습 ${index + 1}일차 · ${title} (${formatKoreanDate(date)})`,
    };
  });
  return [...base, ...reviewEntries];
}

function pickEvenly(items, count) {
  if (items.length <= count) return items;
  const picked = [];
  for (let i = 0; i < count; i += 1) {
    picked.push(items[Math.floor((i * items.length) / count)]);
  }
  return picked;
}

export function resolveWeeklyScheduleEntry(schedule, dateString) {
  if (!Array.isArray(schedule) || !schedule.length) return null;
  const exact = schedule.find((entry) => entry.date === dateString);
  if (exact) return exact;
  const upcoming = schedule.find((entry) => entry.date >= dateString);
  return upcoming || schedule[schedule.length - 1];
}

export function createDailyPlan(dataset, dateString) {
  const availableSubjects = (dataset.subjects || []).filter(
    (subject) => Array.isArray(subject.questions) && subject.questions.length > 0,
  );
  if (!availableSubjects.length) {
    return { date: dateString, totalMinutes: DAILY_MINUTES, tasks: [] };
  }

  if (Array.isArray(dataset.weeklySchedule) && dataset.weeklySchedule.length > 0) {
    const schedule = buildExtendedSchedule(dataset);
    const entry = resolveWeeklyScheduleEntry(schedule, dateString);
    const baseMinutes = Math.floor(DAILY_MINUTES / availableSubjects.length);
    const extraMinutes = DAILY_MINUTES % availableSubjects.length;
    const tasks = [];

    for (let slot = 0; slot < availableSubjects.length; slot += 1) {
      const subject = availableSubjects[slot];
      let dayQuestions;
      if (entry.isReview) {
        const pool = subject.questions.filter((q) => entry.reviewDays.includes(q.day));
        dayQuestions = entry.isFinal ? pickEvenly(pool, 15) : pool;
      } else {
        dayQuestions = subject.questions.filter((q) => q.day === entry.day);
      }
      if (!dayQuestions.length) continue;
      const minutes = baseMinutes + (slot < extraMinutes ? 1 : 0);
      const reviewScope = entry.isReview
        ? (entry.isFinal
          ? "1~21일차 전체에서 고르게 뽑은 시험 전 총정리"
          : `${entry.reviewDays.join("·")}일차 문제 다시 풀기`)
        : "";
      tasks.push({
        id: entry.isReview ? `${subject.id}-${entry.day}` : `${subject.id}-day-${entry.day}`,
        subjectId: subject.id,
        subjectName: subject.name,
        minutes,
        day: entry.day,
        week: entry.week,
        dayLabel: entry.label,
        scope: reviewScope || dayQuestions[0]?.scope || "",
        questions: dayQuestions,
      });
    }

    return {
      date: dateString,
      scheduleEntry: entry,
      totalMinutes: tasks.reduce((sum, task) => sum + task.minutes, 0),
      tasks,
    };
  }

  const offset = ((dayNumber(dateString) % availableSubjects.length) + availableSubjects.length)
    % availableSubjects.length;
  const baseMinutes = Math.floor(DAILY_MINUTES / availableSubjects.length);
  const extraMinutes = DAILY_MINUTES % availableSubjects.length;
  const tasks = [];

  for (let slot = 0; slot < availableSubjects.length; slot += 1) {
    const subject = availableSubjects[slot];
    const minutes = baseMinutes + (slot < extraMinutes ? 1 : 0);
    const legacySlot = (slot - offset + availableSubjects.length) % availableSubjects.length;
    tasks.push({
      id: `${subject.id}-${legacySlot + 1}`,
      subjectId: subject.id,
      subjectName: subject.name,
      minutes,
      questions: getQuestionsForTask(subject, dayNumber(dateString), minutes),
    });
  }

  return {
    date: dateString,
    totalMinutes: tasks.reduce((sum, task) => sum + task.minutes, 0),
    tasks,
  };
}
