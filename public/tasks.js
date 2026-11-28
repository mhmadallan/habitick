import { requireUser, fetchTasks, createTask, updateTask, deleteTask } from "./api.js";
import { apiUrl } from "./config.js";

// ---------- DOM ----------
const mustLoginBox = document.getElementById("mustLoginBox");
const allTasksList = document.getElementById("allTasksList");
const emptyAll = document.getElementById("emptyAll");
const newTaskBtn = document.getElementById("newTaskBtn");

const taskFormSection = document.getElementById("taskFormSection");
const taskForm = document.getElementById("taskForm");
const resetBtn = document.getElementById("resetBtn");

const taskId = document.getElementById("taskId");
const nameEl = document.getElementById("name");
const frequencyUnitEl = document.getElementById("frequencyUnit");
const timesPerFrequencyEl = document.getElementById("timesPerFrequency");
const pointsEl = document.getElementById("points");
const categoryEl = document.getElementById("category");
const estimatedMinutesEl = document.getElementById("estimatedMinutes");
const notesEl = document.getElementById("notes");
const isActiveEl = document.getElementById("isActive");
const minGapDaysEl = document.getElementById("minGapDays");

const aiPointsBtn = document.getElementById("aiPointsBtn");
const aiReason = document.getElementById("aiReason");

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
    row.className = "flex items-center justify-between border rounded-xl px-3 py-2";

    const left = document.createElement("div");
    left.className = "flex flex-col";

    // Name opens the task detail page (completions this period, study log)
    const title = document.createElement("a");
    title.href = `task.html?id=${task.id}`;
    title.className = "font-semibold hover:underline hover:text-blue-600 dark:hover:text-blue-400";
    title.textContent = task.name;

    const meta = document.createElement("div");
    meta.className = "text-xs text-slate-500";
    meta.textContent = `${task.frequency_unit} · target ${task.times_per_frequency} · points ${task.points} · ${task.is_active ? "active" : "paused"}`;

    left.appendChild(title);
    left.appendChild(meta);

    const right = document.createElement("div");
    right.className = "flex gap-2";

    const editBtn = document.createElement("button");
    editBtn.className = "px-3 py-1 rounded-lg border text-xs";
    editBtn.textContent = "Edit";
    editBtn.onclick = () => {
      fillForm(task);
      focusForm();
    };

    const delBtn = document.createElement("button");
    delBtn.className = "px-3 py-1 rounded-lg border border-red-500 text-red-600 text-xs";
    delBtn.textContent = "Delete";
    delBtn.onclick = async () => {
      if (!confirm("Delete this task?")) return;
      await deleteTask(task.id);
      // Don't leave the form pointing at a task that no longer exists.
      if (Number(taskId.value) === task.id) resetForm();
      await loadAndRender();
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
}

function fillForm(task) {
  taskId.value = task.id;
  nameEl.value = task.name || "";
  frequencyUnitEl.value = task.frequency_unit || "daily";
  timesPerFrequencyEl.value = task.times_per_frequency ?? 1;
  pointsEl.value = task.points ?? 0;
  categoryEl.value = task.category || "";
  estimatedMinutesEl.value = task.estimated_minutes ?? "";
  notesEl.value = task.notes || "";
  isActiveEl.checked = !!task.is_active;
  minGapDaysEl.value = task.min_gap_days ?? 0;

  aiReason.classList.add("hidden");
  aiReason.textContent = "";
}

function resetForm() {
  taskId.value = "";
  taskForm.reset();

  frequencyUnitEl.value = "daily";
  timesPerFrequencyEl.value = 1;
  pointsEl.value = 0;
  isActiveEl.checked = true;
  minGapDaysEl.value = 0;

  aiReason.classList.add("hidden");
  aiReason.textContent = "";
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
resetBtn?.addEventListener("click", resetForm);

newTaskBtn?.addEventListener("click", () => {
  resetForm();
  focusForm();
});

taskForm?.addEventListener("submit", async (e) => {
  e.preventDefault();

  const payload = {
    name: nameEl.value.trim(),
    frequency_unit: frequencyUnitEl.value,
    times_per_frequency: Number(timesPerFrequencyEl.value),
    points: Number(pointsEl.value) || 0,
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
  if (id) {
    await updateTask(Number(id), payload);
  } else {
    await createTask(payload);
  }

  resetForm();
  await loadAndRender();
});

// AI points (calls Node backend)
aiPointsBtn?.addEventListener("click", async () => {
  try {
    await requireUser();

    const payload = {
      name: nameEl.value.trim(),
      frequencyUnit: frequencyUnitEl.value,
      timesPerFrequency: Number(timesPerFrequencyEl.value),
      category: categoryEl.value.trim(),
      estimatedMinutes: estimatedMinutesEl.value ? Number(estimatedMinutesEl.value) : null
    };

    if (!payload.name) {
      alert("Enter a task name first");
      return;
    }

    aiPointsBtn.disabled = true;
    aiPointsBtn.textContent = "Thinking...";

    const res = await fetch(apiUrl("/api/ai/points"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!res.ok) throw new Error("AI points failed");
    const data = await res.json();

    pointsEl.value = data.points ?? 0;
    if (data.reason) {
      aiReason.textContent = data.reason;
      aiReason.classList.remove("hidden");
    }
  } catch (err) {
    console.error(err);
    alert("AI points failed (or you are not signed in).");
  } finally {
    aiPointsBtn.disabled = false;
    aiPointsBtn.textContent = "AI points";
  }
});

// start
loadAndRender();
