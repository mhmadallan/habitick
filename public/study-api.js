// Study tab storage: PDFs in Supabase Storage + reading progress in study_pdfs.
// Kept in its own file (not api.js) so a browser holding an older cached api.js
// can't break the Study page.
import { supabase } from "./auth.js";
import { requireUser } from "./api.js";
// STUDY PDFS (Study tab; see supabase/study_pdfs.sql)
// Files live in the private "study-pdfs" bucket under <user id>/<pdf id>.pdf;
// the study_pdfs table holds their names and reading progress.
const STUDY_BUCKET = "study-pdfs";

export async function fetchStudyPdfs() {
  await requireUser();
  const { data, error } = await supabase
    .from("study_pdfs")
    .select("*")
    .order("last_opened_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function fetchStudyPdf(id) {
  await requireUser();
  const { data, error } = await supabase.from("study_pdfs").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function uploadStudyPdf(file, name) {
  const user = await requireUser();
  const id = crypto.randomUUID();
  const path = `${user.id}/${id}.pdf`;

  const { error: uploadError } = await supabase.storage
    .from(STUDY_BUCKET)
    .upload(path, file, { contentType: "application/pdf" });
  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from("study_pdfs")
    .insert({ id, user_id: user.id, name, storage_path: path, size_bytes: file.size })
    .select("*")
    .single();
  if (error) {
    // Don't leave an orphaned file behind if the row could not be saved
    await supabase.storage.from(STUDY_BUCKET).remove([path]);
    throw error;
  }
  return data;
}

export async function downloadStudyPdf(storagePath) {
  await requireUser();
  const { data, error } = await supabase.storage.from(STUDY_BUCKET).download(storagePath);
  if (error) throw error;
  return data; // Blob
}

export async function updateStudyPdf(id, patch) {
  await requireUser();
  const { error } = await supabase.from("study_pdfs").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteStudyPdf(pdf) {
  await requireUser();
  const { error: fileError } = await supabase.storage.from(STUDY_BUCKET).remove([pdf.storage_path]);
  if (fileError) throw fileError;
  const { error } = await supabase.from("study_pdfs").delete().eq("id", pdf.id);
  if (error) throw error;
}
