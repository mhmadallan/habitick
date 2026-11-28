import {
  requireUser,
  fetchTasks,
  addCompletion,
  fetchCompletionDates,
  fetchLastCompletion,
} from "./api.js";

// ---------- DOM ----------
const mustLoginBox = document.getElementById("mustLoginBox");
const refreshBtn = document.getElementById("refreshBtn");

const dueList = document.getElementById("dueList");
const emptyDue = document.getElementById("emptyDue");


// ---------- period helpers ----------
function toMidnight(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, days) {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}


function daysLeftUntil(date) {
  const ms = new Date(date) - new Date();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}


function startOfWeek(date) {
  // Monday-start week
  const d = toMidnight(date);
  const day = d.getDay(); // 0 Sun, 1 Mon...
  const diff = (day === 0 ? -6 : 1) - day;
  return addDays(d, diff);
}

function startOfMonth(date) {
  const d = toMidnight(date);
  d.setDate(1);
  return d;
}

function periodRange(unit, now = new Date()) {
  const start =
    unit === "daily"
      ? toMidnight(now)
      : unit === "weekly"
        ? startOfWeek(now)
        : startOfMonth(now);

  let end;
  if (unit === "daily") end = addDays(start, 1);
  if (unit === "weekly") end = addDays(start, 7);
  if (unit === "monthly") {
    end = new Date(start);
    end.setMonth(end.getMonth() + 1);
  }
  return { start, end };
}

// ---------- compute due tasks ----------
async function computeDueTasks(tasks) {
  const now = new Date();
  const due = [];

  for (const task of tasks) {
    if (!task.is_active) continue;

    const unit = task.frequency_unit || "daily";
    const target = Number(task.times_per_frequency || 1);

    const { start, end } = periodRange(unit, now);
    const rows = await fetchCompletionDates(task.id, start.toISOString(), end.toISOString());
    const doneCount = rows.length;

    if (doneCount < target) {
      due.push({ ...task, doneCount });
    }
  }

  return due;
}

// ---------- UI render ----------
function renderDue(tasks) {
  dueList.innerHTML = "";

  if (!tasks.length) {
    emptyDue.classList.remove("hidden");
    return;
  }
  emptyDue.classList.add("hidden");

  tasks.forEach(task => {
    const row = document.createElement("div");
    row.className = "flex items-center justify-between gap-3 border rounded-xl px-3 py-3 sm:py-2";

    const left = document.createElement("div");
    left.className = "flex flex-col min-w-0";

    const title = document.createElement("div");
    title.className = "break-words font-semibold";
    title.textContent = task.name;

    const meta = document.createElement("div");
    meta.className = "text-xs text-slate-500";
    meta.textContent = `${task.frequency_unit} · ${task.doneCount ?? 0}/${task.times_per_frequency} this period · points ${task.points}`;

    left.appendChild(title);
    left.appendChild(meta);

    const right = document.createElement("div");
    right.className = "flex gap-2 shrink-0";

    const doneBtn = document.createElement("button");
    doneBtn.className = "px-4 py-2 sm:px-3 sm:py-1 rounded-lg bg-green-600 text-white text-sm sm:text-xs";
    doneBtn.textContent = "Mark done";
    /* doneBtn.onclick = async () => {
       doneBtn.disabled = true;
       doneBtn.textContent = "Saving...";
       try {
         // await addCompletion(task);
         function addDays(date, days) {
           const d = new Date(date);
           d.setDate(d.getDate() + days);
           return d;
         }
 
         function daysLeftUntil(date) {
           const ms = new Date(date) - new Date();
           return Math.ceil(ms / (1000 * 60 * 60 * 24));
         }
         await loadAndRender();
       } finally {
         doneBtn.disabled = false;
         doneBtn.textContent = "Mark done";
       }
     };*/
    doneBtn.onclick = async () => {
      doneBtn.disabled = true;
      doneBtn.textContent = "Saving...";
      try {
        const gap = Number(task.min_gap_days || 0);

        if (gap > 0) {
          const last = await fetchLastCompletion(task.id);
          if (last?.done_at) {
            const nextAllowed = addDays(last.done_at, gap);
            if (new Date() < nextAllowed) {
              const left = daysLeftUntil(nextAllowed);
              alert(`Too soon. You can log this task again in ${left} day(s).`);
              return;
            }
          }
        }

        await addCompletion(task);
        await loadAndRender();
      } finally {
        doneBtn.disabled = false;
        doneBtn.textContent = "Mark done";
      }
    };


    right.appendChild(doneBtn);

    row.appendChild(left);
    row.appendChild(right);
    dueList.appendChild(row);
  });
}

// ---------- load ----------
async function loadAndRender() {
  try {
    mustLoginBox.classList.add("hidden");
    await requireUser();

    const tasks = await fetchTasks();

    const due = await computeDueTasks(tasks);
    renderDue(due);
  } catch (err) {
    console.error(err);
    // show login box only if not logged in (simple approach)
    mustLoginBox.classList.remove("hidden");
    dueList.innerHTML = "";
    emptyDue.classList.add("hidden");
  }
}

// ---------- events ----------
refreshBtn?.addEventListener("click", loadAndRender);
loadAndRender();
