import {
  requireUser,
  fetchTasks,
  fetchCompletionsInRange,
  fetchTaskCompletionsSince,
  addCompletion,
  deleteCompletion,
} from "./api.js";

// ---------- DOM ----------
const mustLoginBox = document.getElementById("mustLoginBox");
const monthLabel = document.getElementById("monthLabel");
const monthSummary = document.getElementById("monthSummary");
const calendarGrid = document.getElementById("calendarGrid");
const prevMonthBtn = document.getElementById("prevMonthBtn");
const nextMonthBtn = document.getElementById("nextMonthBtn");
const todayBtn = document.getElementById("todayBtn");

const dayTitle = document.getElementById("dayTitle");
const dayPoints = document.getElementById("dayPoints");
const dayCount = document.getElementById("dayCount");
const dayList = document.getElementById("dayList");
const dayEmpty = document.getElementById("dayEmpty");

const pointsTodayEl = document.getElementById("pointsToday");
const pointsWeekEl = document.getElementById("pointsWeek");
const pointsMonthEl = document.getElementById("pointsMonth");
const weeklyPercentEl = document.getElementById("weeklyPercent");
const weeklyPercentMetaEl = document.getElementById("weeklyPercentMeta");
const topHabitNameEl = document.getElementById("topHabitName");
const topHabitMetaEl = document.getElementById("topHabitMeta");
const streakList = document.getElementById("streakList");
const streakEmpty = document.getElementById("streakEmpty");
const streakMoreBtn = document.getElementById("streakMoreBtn");
const streakTotal = document.getElementById("streakTotal");
const streakDropdown = document.getElementById("streakDropdown");
const streakAllList = document.getElementById("streakAllList");

const logForm = document.getElementById("logForm");
const logTask = document.getElementById("logTask");
const logTime = document.getElementById("logTime");
const logBtn = document.getElementById("logBtn");
const logError = document.getElementById("logError");

// ---------- state ----------
let viewMonth = startOfMonth(new Date()); // first day of the month shown
let selectedDay = toMidnight(new Date());
let tasksById = new Map();
let completionsByDay = new Map(); // "YYYY-MM-DD" -> [{ done_at, points_at_completion, task_id }]

// ---------- date helpers ----------
function toMidnight(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d) {
  const x = toMidnight(d);
  x.setDate(1);
  return x;
}

function addMonths(d, n) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
}

// Local-time key so a completion lands on the day the user actually did it.
function dayKey(d) {
  const x = new Date(d);
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${x.getFullYear()}-${m}-${day}`;
}

function sameDay(a, b) {
  return dayKey(a) === dayKey(b);
}

// e.g. "Tuesday 20.11.2026"
function formatDayTitle(d) {
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${weekday} ${dd}.${mm}.${d.getFullYear()}`;
}

function formatTime(d) {
  return new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function sumPoints(rows) {
  return rows.reduce((acc, r) => acc + (Number(r.points_at_completion) || 0), 0);
}

function addDays(d, days) {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}

function startOfWeek(date) {
  // Monday-start week
  const d = toMidnight(date);
  const diff = (d.getDay() === 0 ? -6 : 1) - d.getDay();
  return addDays(d, diff);
}

function periodRange(unit, now = new Date()) {
  const start =
    unit === "daily" ? toMidnight(now)
      : unit === "weekly" ? startOfWeek(now)
        : startOfMonth(now);

  const end =
    unit === "daily" ? addDays(start, 1)
      : unit === "weekly" ? addDays(start, 7)
        : addMonths(start, 1);

  return { start, end };
}

function prevPeriodStart(unit, start) {
  if (unit === "daily") return addDays(start, -1);
  if (unit === "weekly") return addDays(start, -7);
  return addMonths(start, -1);
}

function countInRange(rows, start, end) {
  const s = start.getTime();
  const e = end.getTime();
  return rows.filter(r => {
    const t = new Date(r.done_at).getTime();
    return t >= s && t < e;
  }).length;
}

// ---------- stats ----------
/**
 * Streak = consecutive periods (day/week/month, per the task's frequency)
 * where the task hit its target. The current period only breaks the streak
 * once it's over — if today's target isn't met yet, yesterday's streak still counts.
 */
async function computeStreak(task, now) {
  const unit = task.frequency_unit || "daily";
  const target = Number(task.times_per_frequency || 1);

  const lookback = new Date(now);
  if (unit === "daily") lookback.setDate(lookback.getDate() - 120);
  else if (unit === "weekly") lookback.setDate(lookback.getDate() - 7 * 104);
  else lookback.setMonth(lookback.getMonth() - 60);

  const rows = await fetchTaskCompletionsSince(task.id, lookback.toISOString());

  let { start, end } = periodRange(unit, now);
  let streak = 0;

  // Current period: counts if already met, otherwise skip it without breaking.
  if (countInRange(rows, start, end) >= target) streak++;
  end = start;
  start = prevPeriodStart(unit, start);

  while (start >= lookback && countInRange(rows, start, end) >= target) {
    streak++;
    end = start;
    start = prevPeriodStart(unit, start);
  }

  return streak;
}

// Daily and weekly tasks only; monthly tasks would make the weekly math confusing.
function weeklyTargetFor(task) {
  const t = Number(task.times_per_frequency || 1);
  if (task.frequency_unit === "weekly") return t;
  if (task.frequency_unit === "daily") return t * 7;
  return 0;
}

function periodWord(unit, n) {
  const word = unit === "weekly" ? "week" : unit === "monthly" ? "month" : "day";
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

const STREAKS_INLINE = 5; // how many chips show in the row before "All N ▾"

function renderStreaks(items) {
  streakList.innerHTML = "";
  streakAllList.innerHTML = "";
  closeStreakDropdown();

  const active = items.filter(i => i.streak > 0).sort((a, b) => b.streak - a.streak);
  streakEmpty.classList.toggle("hidden", active.length > 0);
  streakList.classList.toggle("hidden", active.length === 0);

  // Inline row: top streaks only
  active.slice(0, STREAKS_INLINE).forEach(({ task, streak }) => {
    const chip = document.createElement("a");
    chip.href = `task.html?id=${task.id}`;
    chip.className = "shrink-0 whitespace-nowrap flex items-center gap-2 border dark:border-slate-700 rounded-full px-3 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-700";

    const name = document.createElement("span");
    name.className = "font-semibold";
    name.textContent = task.name;

    const count = document.createElement("span");
    count.className = "text-orange-600 dark:text-orange-400";
    count.textContent = `🔥 ${periodWord(task.frequency_unit, streak)}`;

    chip.appendChild(name);
    chip.appendChild(count);
    streakList.appendChild(chip);
  });

  // Dropdown: every streak, ranked
  const hasMore = active.length > STREAKS_INLINE;
  streakMoreBtn.classList.toggle("hidden", !hasMore);
  streakTotal.textContent = String(active.length);

  active.forEach(({ task, streak }, i) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `task.html?id=${task.id}`;
    a.className = "flex items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700";

    const name = document.createElement("span");
    name.className = "min-w-0 truncate";
    name.textContent = `${i + 1}. ${task.name}`;

    const count = document.createElement("span");
    count.className = "shrink-0 text-orange-600 dark:text-orange-400";
    count.textContent = `🔥 ${periodWord(task.frequency_unit, streak)}`;

    a.appendChild(name);
    a.appendChild(count);
    li.appendChild(a);
    streakAllList.appendChild(li);
  });
}

function openStreakDropdown() {
  streakDropdown.classList.remove("hidden");
  streakMoreBtn.setAttribute("aria-expanded", "true");
}

function closeStreakDropdown() {
  streakDropdown.classList.add("hidden");
  streakMoreBtn.setAttribute("aria-expanded", "false");
}

streakMoreBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (streakDropdown.classList.contains("hidden")) openStreakDropdown();
  else closeStreakDropdown();
});

// Close on outside click or Escape
document.addEventListener("click", (e) => {
  if (!streakDropdown.contains(e.target)) closeStreakDropdown();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeStreakDropdown();
});

async function loadStats(tasks) {
  const now = new Date();
  const day = periodRange("daily", now);
  const week = periodRange("weekly", now);
  const month = periodRange("monthly", now);

  // Week can start in the previous month, so fetch from whichever is earlier.
  const from = week.start < month.start ? week.start : month.start;
  const to = week.end > month.end ? week.end : month.end;
  const rows = await fetchCompletionsInRange(from.toISOString(), to.toISOString());

  const inRange = ({ start, end }) => rows.filter(r => {
    const t = new Date(r.done_at);
    return t >= start && t < end;
  });
  const weekRows = inRange(week);

  pointsTodayEl.textContent = String(sumPoints(inRange(day)));
  pointsWeekEl.textContent = String(sumPoints(weekRows));
  pointsMonthEl.textContent = String(sumPoints(inRange(month)));

  // Weekly completion %
  let totalDone = 0;
  let totalTarget = 0;
  for (const task of tasks) {
    if (!task.is_active) continue;
    const target = weeklyTargetFor(task);
    if (!target) continue;
    totalDone += weekRows.filter(r => r.task_id === task.id).length;
    totalTarget += target;
  }
  if (totalTarget > 0) {
    weeklyPercentEl.textContent = `${Math.round((totalDone / totalTarget) * 100)}%`;
    weeklyPercentMetaEl.textContent = `${totalDone} / ${totalTarget} (daily + weekly tasks)`;
  } else {
    weeklyPercentEl.textContent = "—";
    weeklyPercentMetaEl.textContent = "No daily/weekly tasks";
  }

  // Top habit this week: most points, tie-break by completions
  const byTask = new Map();
  weekRows.forEach(r => {
    const s = byTask.get(r.task_id) || { points: 0, count: 0 };
    s.points += Number(r.points_at_completion) || 0;
    s.count += 1;
    byTask.set(r.task_id, s);
  });

  let top = null;
  for (const task of tasks) {
    const s = byTask.get(task.id);
    if (!s) continue;
    if (!top || s.points > top.points || (s.points === top.points && s.count > top.count)) {
      top = { task, ...s };
    }
  }
  if (top) {
    topHabitNameEl.textContent = top.task.name;
    topHabitMetaEl.textContent = `${top.points} points · ${top.count} completions`;
  } else {
    topHabitNameEl.textContent = "—";
    topHabitMetaEl.textContent = "No completions this week yet";
  }

  // Streaks (active tasks only), fetched in parallel
  const activeTasks = tasks.filter(t => t.is_active);
  const streaks = await Promise.all(activeTasks.map(t => computeStreak(t, now)));
  renderStreaks(activeTasks.map((task, i) => ({ task, streak: streaks[i] })));
}

// ---------- render ----------
function renderCalendar() {
  monthLabel.textContent = viewMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const allRows = [...completionsByDay.values()].flat();
  monthSummary.textContent = `${allRows.length} task${allRows.length === 1 ? "" : "s"} done · ${sumPoints(allRows)} points`;

  calendarGrid.innerHTML = "";

  // Monday-start week: blank cells before the 1st
  const leading = (viewMonth.getDay() + 6) % 7;
  for (let i = 0; i < leading; i++) {
    calendarGrid.appendChild(document.createElement("div"));
  }

  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
  const today = new Date();

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const date = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), dayNum);
    const rows = completionsByDay.get(dayKey(date)) || [];
    const isSelected = sameDay(date, selectedDay);
    const isToday = sameDay(date, today);
    const isFuture = date > today;

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = [
      "cal-cell rounded-lg border p-1 sm:h-16 flex flex-col items-start text-left text-xs transition-colors",
      rows.length
        ? "bg-green-50 dark:bg-green-900/30 border-green-300 dark:border-green-700 hover:bg-green-100 dark:hover:bg-green-900/50"
        : "dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700",
      isSelected ? "ring-2 ring-blue-500" : "",
      isFuture ? "opacity-50" : "",
    ].join(" ");

    const num = document.createElement("span");
    num.className = isToday ? "font-bold text-blue-600 dark:text-blue-400" : "font-semibold";
    num.textContent = dayNum;
    cell.appendChild(num);

    if (rows.length) {
      const pts = document.createElement("span");
      pts.className = "mt-auto font-semibold text-green-700 dark:text-green-400";
      pts.textContent = window.matchMedia("(max-width: 639px)").matches ? String(sumPoints(rows)) : `${sumPoints(rows)} pts`;

      const cnt = document.createElement("span");
      cnt.className = "hidden sm:inline text-slate-500 dark:text-slate-400";
      cnt.textContent = `${rows.length} done`;

      cell.appendChild(pts);
      cell.appendChild(cnt);
    }

    cell.onclick = () => {
      selectedDay = date;
      renderCalendar();
      renderDay();
    };

    calendarGrid.appendChild(cell);
  }
}

function renderDay() {
  dayTitle.textContent = formatDayTitle(selectedDay);

  // Oldest first so the day reads in order
  const rows = [...(completionsByDay.get(dayKey(selectedDay)) || [])]
    .sort((a, b) => new Date(a.done_at) - new Date(b.done_at));

  dayPoints.textContent = String(sumPoints(rows));
  dayCount.textContent = String(rows.length);

  dayList.innerHTML = "";
  dayEmpty.classList.toggle("hidden", rows.length > 0);

  rows.forEach(r => {
    const task = tasksById.get(r.task_id);

    const li = document.createElement("li");
    li.className = "flex items-center justify-between border dark:border-slate-700 rounded-xl px-3 py-2";

    const left = document.createElement("div");
    left.className = "flex flex-col";

    const name = document.createElement("div");
    name.className = "font-semibold";
    name.textContent = task?.name || "Deleted task";

    const meta = document.createElement("div");
    meta.className = "text-xs text-slate-500 dark:text-slate-400";
    meta.textContent = [formatTime(r.done_at), task?.category].filter(Boolean).join(" · ");

    left.appendChild(name);
    left.appendChild(meta);

    const right = document.createElement("div");
    right.className = "flex items-center gap-3 shrink-0";

    const pts = document.createElement("div");
    pts.className = "text-sm font-semibold text-green-700 dark:text-green-400";
    pts.textContent = `+${Number(r.points_at_completion) || 0}`;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "px-3 py-2 sm:px-2 sm:py-1 rounded-lg border border-red-500 text-red-600 text-sm sm:text-xs";
    removeBtn.textContent = "Remove";
    removeBtn.onclick = async () => {
      if (!confirm(`Remove "${task?.name || "this task"}" from ${formatDayTitle(selectedDay)}?`)) return;
      removeBtn.disabled = true;
      try {
        await deleteCompletion(r.id);
        await refresh();
      } catch (err) {
        console.error(err);
        alert("Could not remove it. Your database may not allow deleting completions yet.");
        removeBtn.disabled = false;
      }
    };

    right.appendChild(pts);
    right.appendChild(removeBtn);

    li.appendChild(left);
    li.appendChild(right);
    dayList.appendChild(li);
  });

  renderLogForm();
}

// ---------- log a completion on the selected day ----------
function pad2(n) {
  return String(n).padStart(2, "0");
}

function fillTaskOptions() {
  const tasks = [...tasksById.values()].sort((a, b) =>
    (b.is_active - a.is_active) || a.name.localeCompare(b.name)
  );

  logTask.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = tasks.length ? "Choose a task…" : "No tasks yet";
  logTask.appendChild(placeholder);

  tasks.forEach(t => {
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = `${t.name} (+${t.points ?? 0})${t.is_active ? "" : " · paused"}`;
    logTask.appendChild(opt);
  });
}

function renderLogForm() {
  const today = toMidnight(new Date());
  const isFuture = selectedDay > today;
  logForm.classList.toggle("hidden", isFuture || tasksById.size === 0);
  logError.classList.add("hidden");

  // Today: current time. Past day: midday.
  const now = new Date();
  logTime.value = sameDay(selectedDay, now) ? `${pad2(now.getHours())}:${pad2(now.getMinutes())}` : "12:00";
}

logForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  logError.classList.add("hidden");

  const task = tasksById.get(Number(logTask.value));
  if (!task) {
    logError.textContent = "Choose a task first.";
    logError.classList.remove("hidden");
    return;
  }

  const [h, m] = (logTime.value || "12:00").split(":").map(Number);
  const doneAt = new Date(selectedDay);
  doneAt.setHours(h, m, 0, 0);

  if (doneAt > new Date()) {
    logError.textContent = "That time is in the future.";
    logError.classList.remove("hidden");
    return;
  }

  logBtn.disabled = true;
  logBtn.textContent = "Saving…";
  try {
    await addCompletion(task, doneAt.toISOString());
    logTask.value = "";
    await refresh();
  } catch (err) {
    console.error(err);
    logError.textContent = "Could not save. Please try again.";
    logError.classList.remove("hidden");
  } finally {
    logBtn.disabled = false;
    logBtn.textContent = "Mark done";
  }
});

// ---------- load ----------
async function loadMonth() {
  try {
    mustLoginBox.classList.add("hidden");
    await requireUser();

    const start = viewMonth;
    const end = addMonths(viewMonth, 1);

    const rows = await fetchCompletionsInRange(start.toISOString(), end.toISOString());

    completionsByDay = new Map();
    rows.forEach(r => {
      const key = dayKey(r.done_at);
      if (!completionsByDay.has(key)) completionsByDay.set(key, []);
      completionsByDay.get(key).push(r);
    });

    renderCalendar();
    renderDay();
  } catch (err) {
    console.error(err);
    mustLoginBox.classList.remove("hidden");
  }
}

function goToMonth(month, day) {
  viewMonth = startOfMonth(month);
  selectedDay = toMidnight(day);
  loadMonth();
}

// ---------- events ----------
prevMonthBtn.addEventListener("click", () => {
  const m = addMonths(viewMonth, -1);
  goToMonth(m, m);
});

nextMonthBtn.addEventListener("click", () => {
  const m = addMonths(viewMonth, 1);
  goToMonth(m, m);
});

todayBtn.addEventListener("click", () => goToMonth(new Date(), new Date()));

// start
async function init() {
  try {
    mustLoginBox.classList.add("hidden");
    await requireUser();

    const tasks = await fetchTasks();
    tasksById = new Map(tasks.map(t => [t.id, t]));
    fillTaskOptions();

    await refresh();
  } catch (err) {
    console.error(err);
    mustLoginBox.classList.remove("hidden");
  }
}

// Reload the calendar, the selected day and the stats/streaks after a change
async function refresh() {
  await Promise.all([
    loadMonth(),
    loadStats([...tasksById.values()]).catch(err => console.error("Stats failed", err)),
  ]);
}

init();
