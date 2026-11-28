import { requireUser, fetchTasks, createTask, updateTask, deleteTask } from "./api.js";

// ---------- DOM ----------
const mustLoginBox = document.getElementById("mustLoginBox");
const allTasksList = document.getElementById("allTasksList");
const emptyAll = document.getElementById("emptyAll");
const newTaskBtn = document.getElementById("newTaskBtn");

const taskFormSection = document.getElementById("taskFormSection");
const formTitle = document.getElementById("formTitle");
const saveBtn = document.getElementById("saveBtn");
const formMsg = document.getElementById("formMsg");
const taskForm = document.getElementById("taskForm");
const resetBtn = document.getElementById("resetBtn");

const taskId = document.getElementById("taskId");
const nameEl = document.getElementById("name");
const frequencyUnitEl = document.getElementById("frequencyUnit");
const timesPerFrequencyEl = document.getElementById("timesPerFrequency");
const difficultyEl = document.getElementById("difficulty");

// The tasks table only allows these pairs (check constraint tasks_difficulty_points_check)
const DIFFICULTY_POINTS = { easy: 3, medium: 6, hard: 10 };

// Older tasks may have no difficulty saved; work it out from their points
function difficultyOf(task) {
  if (DIFFICULTY_POINTS[task.difficulty]) return task.difficulty;
  const pts = Number(task.points) || 0;
  if (pts >= 10) return "hard";
  if (pts >= 6) return "medium";
  return "easy";
}
const categoryEl = document.getElementById("category");
const estimatedMinutesEl = document.getElementById("estimatedMinutes");
const notesEl = document.getElementById("notes");
const isActiveEl = document.getElementById("isActive");
const minGapDaysEl = document.getElementById("minGapDays");

// ---------- list ----------
function renderAll(tasks) {
  allTasksList.innerHTML = "";

  if (!tasks.length) {
    emptyAll.classList.remove("hidden");
    return;
  }
  emptyAll.classList.add("hidden");

  tasks.forEach(task => {
    const row = document.createElement("div");
    row.className = "flex items-center justify-between gap-3 border rounded-xl px-3 py-3 sm:py-2";

    const left = document.createElement("div");
    left.className = "flex flex-col min-w-0";

    // Name opens the task detail page (completions this period, study log)
    const title = document.createElement("a");
    title.href = `task.html?id=${task.id}`;
    title.className = "break-words font-semibold hover:underline hover:text-blue-600 dark:hover:text-blue-400";
    title.textContent = task.name;

    const meta = document.createElement("div");
    meta.className = "text-xs text-slate-500";
    meta.textContent = `${task.frequency_unit} · target ${task.times_per_frequency} · ${difficultyOf(task)} (${task.points} pts) · ${task.is_active ? "active" : "paused"}`;

    left.appendChild(title);
    left.appendChild(meta);

    const right = document.createElement("div");
    right.className = "flex gap-2 shrink-0";

    const editBtn = document.createElement("button");
    editBtn.className = "px-4 py-2 sm:px-3 sm:py-1 rounded-lg border text-sm sm:text-xs";
    editBtn.textContent = "Edit";
    editBtn.onclick = () => {
      fillForm(task);
      focusForm();
    };

    const delBtn = document.createElement("button");
    delBtn.className = "px-4 py-2 sm:px-3 sm:py-1 rounded-lg border border-red-500 text-red-600 text-sm sm:text-xs";
    delBtn.textContent = "Delete";
    delBtn.onclick = async () => {
      if (!confirm("Delete this task?")) return;
      try {
        await deleteTask(task.id);
        // Don't leave the form pointing at a task that no longer exists.
        if (Number(taskId.value) === task.id) resetForm();
        await loadAndRender();
      } catch (err) {
        console.error(err);
        alert(`Could not delete the task: ${errorText(err)}`);
      }
    };

    right.appendChild(editBtn);
    right.appendChild(delBtn);

    row.appendChild(left);
    row.appendChild(right);
    allTasksList.appendChild(row);
  });
}

// ---------- form ----------
function focusForm() {
  taskFormSection?.scrollIntoView({ behavior: "smooth", block: "start" });
  nameEl.focus({ preventScroll: true });

  // Brief highlight so it's obvious the form is ready, even when it was already on screen
  taskFormSection?.classList.add("ring-2", "ring-blue-500");
  setTimeout(() => taskFormSection?.classList.remove("ring-2", "ring-blue-500"), 1200);
}

function setFormMode(editingName) {
  formTitle.textContent = editingName ? `Edit task: ${editingName}` : "Add a task";
  saveBtn.textContent = editingName ? "Save changes" : "Add task";
}

function showFormMsg(text, kind) {
  formMsg.textContent = text;
  formMsg.className = "text-sm rounded-lg px-3 py-2 " + (kind === "error"
    ? "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300"
    : "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300");
}

function hideFormMsg() {
  formMsg.classList.add("hidden");
}

// Supabase errors carry a message (and sometimes details/hint)
function errorText(err) {
  if (!err) return "Unknown error";
  if (err.message === "Not signed in") return "you are not signed in. Please sign in again.";
  return [err.message, err.details, err.hint].filter(Boolean).join(" — ") || String(err);
}

function fillForm(task) {
  hideFormMsg();
  setFormMode(task.name || "task");
  taskId.value = task.id;
  nameEl.value = task.name || "";
  frequencyUnitEl.value = task.frequency_unit || "daily";
  timesPerFrequencyEl.value = task.times_per_frequency ?? 1;
  difficultyEl.value = difficultyOf(task);
  categoryEl.value = task.category || "";
  estimatedMinutesEl.value = task.estimated_minutes ?? "";
  notesEl.value = task.notes || "";
  isActiveEl.checked = !!task.is_active;
  minGapDaysEl.value = task.min_gap_days ?? 0;
}

function resetForm() {
  setFormMode(null);
  taskId.value = "";
  taskForm.reset();

  frequencyUnitEl.value = "daily";
  timesPerFrequencyEl.value = 1;
  difficultyEl.value = "easy";
  isActiveEl.checked = true;
  minGapDaysEl.value = 0;
}

// ---------- load ----------
async function loadAndRender() {
  try {
    mustLoginBox.classList.add("hidden");
    await requireUser();

    const tasks = await fetchTasks();
    renderAll(tasks);
  } catch (err) {
    console.error(err);
    mustLoginBox.classList.remove("hidden");
    allTasksList.innerHTML = "";
    emptyAll.classList.add("hidden");
  }
}

// ---------- events ----------
resetBtn?.addEventListener("click", () => {
  resetForm();
  hideFormMsg();
});

newTaskBtn?.addEventListener("click", () => {
  resetForm();
  hideFormMsg();
  focusForm();
});

taskForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideFormMsg();

  const payload = {
    name: nameEl.value.trim(),
    frequency_unit: frequencyUnitEl.value,
    times_per_frequency: Number(timesPerFrequencyEl.value),
    difficulty: difficultyEl.value,
    points: DIFFICULTY_POINTS[difficultyEl.value],
    category: categoryEl.value.trim(),
    estimated_minutes: estimatedMinutesEl.value ? Number(estimatedMinutesEl.value) : null,
    notes: notesEl.value.trim(),
    is_active: isActiveEl.checked,
    min_gap_days: Number(minGapDaysEl.value) || 0,
  };

  if (!payload.name) {
    alert("Please enter a name");
    return;
  }

  if (!payload.frequency_unit) {
    alert("Please choose frequency");
    return;
  }

  if (!payload.times_per_frequency || payload.times_per_frequency < 1) {
    alert("Times per frequency must be at least 1");
    return;
  }

  const id = taskId.value;
  const label = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = "Saving…";

  try {
    if (id) {
      await updateTask(Number(id), payload);
    } else {
      await createTask(payload);
    }

    resetForm();
    showFormMsg(id ? `Saved "${payload.name}" ✓` : `Task "${payload.name}" added ✓`, "ok");
    await loadAndRender();
  } catch (err) {
    // Previously this failed silently, which looked like "nothing happens"
    console.error(err);
    showFormMsg(`Could not save the task: ${errorText(err)}`, "error");
    saveBtn.textContent = label;
  } finally {
    saveBtn.disabled = false;
  }
});

// start
loadAndRender();
