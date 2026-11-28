import { supabase } from "./auth.js";

export async function requireUser() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user || null;
  if (!user) throw new Error("Not signed in");
  return user;
}

// TASKS
export async function fetchTasks() {
  await requireUser();
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function createTask(task) {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("tasks")
    .insert({ user_id: user.id, ...task })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function updateTask(id, patch) {
  await requireUser();
  const { data, error } = await supabase
    .from("tasks")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTask(id) {
  await requireUser();
  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) throw error;
}

// COMPLETIONS
// doneAt (optional ISO string) lets you log a completion on a past day;
// without it the database records the current time.
export async function addCompletion(task, doneAt) {
  const user = await requireUser();
  const row = {
    user_id: user.id,
    task_id: task.id,
    points_at_completion: task.points
  };
  // Only a date string counts as a backdated time
  if (typeof doneAt === "string") row.done_at = doneAt;

  const { data, error } = await supabase
    .from("completions")
    .insert(row)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCompletion(id) {
  await requireUser();
  const { data, error } = await supabase
    .from("completions")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw error;
  // Row-level security silently deletes nothing if there's no delete policy
  if (!data?.length) throw new Error("Completion was not deleted (no permission?)");
}

// ✅ Needed by Progress and by Due logic
export async function fetchCompletionDates(taskId, startISO, endISO) {
  await requireUser();
  const { data, error } = await supabase
    .from("completions")
    .select("done_at, points_at_completion")
    .eq("task_id", taskId)
    .gte("done_at", startISO)
    .lt("done_at", endISO)
    .order("done_at", { ascending: true });
  if (error) throw error;
  return data;
}

// Get all completions for the current user in a time range (for points totals)
export async function fetchCompletionsInRange(startISO, endISO) {
  await requireUser();

  const { data, error } = await supabase
    .from("completions")
    .select("id, done_at, points_at_completion, task_id")
    .gte("done_at", startISO)
    .lt("done_at", endISO)
    .order("done_at", { ascending: false });

  if (error) throw error;
  return data;
}

// Get completions for a single task since a given date (for streak calc)
export async function fetchTaskCompletionsSince(taskId, startISO) {
  await requireUser();

  const { data, error } = await supabase
    .from("completions")
    .select("done_at, points_at_completion")
    .eq("task_id", taskId)
    .gte("done_at", startISO)
    .order("done_at", { ascending: false });

  if (error) throw error;
  return data;
}

export async function fetchLastCompletion(taskId) {
  await requireUser();

  const { data, error } = await supabase
    .from("completions")
    .select("done_at")
    .eq("task_id", taskId)
    .order("done_at", { ascending: false })
    .limit(1);

  if (error) throw error;
  return data?.[0] || null; // { done_at } or null
}

// STUDY ITEMS (per-task learning log)
export async function fetchStudyItems(taskId) {
  await requireUser();
  const { data, error } = await supabase
    .from("study_items")
    .select("*")
    .eq("task_id", taskId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function addStudyItem(taskId, item) {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("study_items")
    .insert({
      user_id: user.id,
      task_id: taskId,
      item_type: item.item_type,
      item_text: item.item_text
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteStudyItem(itemId) {
  await requireUser();
  const { error } = await supabase.from("study_items").delete().eq("id", itemId);
  if (error) throw error;
}

// ENCOURAGEMENT PHRASES (shared list; see supabase/encouragement_phrases.sql)
// Ordered by id so the daily pick stays stable across devices.
export async function fetchEncouragements() {
  const { data, error } = await supabase
    .from("encouragement_phrases")
    .select("id, text")
    .order("id", { ascending: true });
  if (error) throw error;
  return data;
}


