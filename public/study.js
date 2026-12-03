// Study tab: upload PDFs to your account (Supabase Storage) and read them with PDF.js.
// Setup: run supabase/study_pdfs.sql once in the Supabase SQL Editor.
import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
import { supabase } from "./auth.js";
import {
  fetchStudyPdfs,
  fetchStudyPdf,
  uploadStudyPdf,
  downloadStudyPdf,
  updateStudyPdf,
  deleteStudyPdf,
} from "./study-api.js";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

const MAX_BYTES = 50 * 1024 * 1024; // matches the bucket limit in study_pdfs.sql

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const libraryView = $("libraryView");
const readerView = $("readerView");
const uploadBtn = $("uploadBtn");
const fileInput = $("fileInput");
const dropZone = $("dropZone");
const signedOutNote = $("signedOutNote");
const migrateBanner = $("migrateBanner");
const migrateText = $("migrateText");
const migrateBtn = $("migrateBtn");
const uploadStatus = $("uploadStatus");
const pdfList = $("pdfList");
const listLoading = $("listLoading");
const emptyState = $("emptyState");
const studyError = $("studyError");
const readerTitle = $("readerTitle");
const readerLoading = $("readerLoading");
const canvas = $("pdfCanvas");
const canvasWrap = $("canvasWrap");
const pageInput = $("pageInput");
const pageCountEl = $("pageCount");
const zoomLabel = $("zoomLabel");

function showError(msg) {
  studyError.textContent = msg;
  studyError.classList.toggle("hidden", !msg);
}

function setStatus(msg) {
  uploadStatus.textContent = msg;
  uploadStatus.classList.toggle("hidden", !msg);
}

function describeError(err, fallback) {
  const msg = String(err?.message || err || "");
  if (/bucket not found|relation .*study_pdfs.* does not exist|study_pdfs/i.test(msg)) {
    return "The Study tab isn't set up yet. Run supabase/study_pdfs.sql in the Supabase SQL Editor.";
  }
  if (/exceeded the maximum allowed size|payload too large/i.test(msg)) {
    return `${fallback} The file is larger than 50 MB.`;
  }
  return `${fallback}${msg ? ` (${msg})` : ""}`;
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- Library ----------
async function renderLibrary() {
  listLoading.classList.remove("hidden");
  emptyState.classList.add("hidden");
  let items = [];
  try {
    items = await fetchStudyPdfs();
  } catch (err) {
    console.error(err);
    showError(describeError(err, "Could not load your PDFs."));
  }
  listLoading.classList.add("hidden");

  pdfList.innerHTML = "";
  emptyState.classList.toggle("hidden", items.length > 0);

  for (const item of items) {
    const li = document.createElement("li");
    li.className =
      "bg-white dark:bg-slate-800 dark:text-white rounded-xl shadow p-4 flex items-center gap-3";

    const icon = document.createElement("div");
    icon.className = "text-2xl";
    icon.textContent = "📄";

    const info = document.createElement("button");
    info.className = "flex-1 min-w-0 text-left";
    const name = document.createElement("div");
    name.className = "font-semibold truncate";
    name.textContent = item.name;
    const meta = document.createElement("div");
    meta.className = "text-xs text-slate-500 dark:text-slate-400";
    const progress = item.page_count ? ` · page ${item.last_page || 1} of ${item.page_count}` : "";
    meta.textContent = `${formatSize(item.size_bytes)}${progress}`;
    info.append(name, meta);
    info.addEventListener("click", () => openReader(item.id));

    const del = document.createElement("button");
    del.className =
      "px-3 py-2 rounded-lg border text-sm text-red-600 dark:text-red-400 dark:border-slate-600 hover:bg-red-50 dark:hover:bg-red-900/20";
    del.textContent = "Delete";
    del.addEventListener("click", async () => {
      if (!confirm(`Delete "${item.name}"?`)) return;
      try {
        await deleteStudyPdf(item);
      } catch (err) {
        console.error(err);
        showError(describeError(err, `Could not delete "${item.name}".`));
      }
      renderLibrary();
    });

    li.append(icon, info, del);
    pdfList.appendChild(li);
  }
}

// Uploads files one by one; returns the files that were saved.
async function uploadFiles(files) {
  const saved = [];
  for (const [i, file] of files.entries()) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showError(`"${file.name}" is not a PDF.`);
      continue;
    }
    if (file.size > MAX_BYTES) {
      showError(`"${file.name}" is larger than 50 MB and can't be uploaded.`);
      continue;
    }
    setStatus(`Uploading "${file.name}"${files.length > 1 ? ` (${i + 1} of ${files.length})` : ""}…`);
    try {
      await uploadStudyPdf(file, file.name.replace(/\.pdf$/i, ""));
      saved.push(file);
    } catch (err) {
      console.error(err);
      showError(describeError(err, `Could not upload "${file.name}".`));
    }
  }
  setStatus("");
  return saved;
}

async function addFiles(files) {
  showError("");
  if (!files.length) return;
  await uploadFiles(files);
  renderLibrary();
}

fileInput.addEventListener("change", () => {
  const files = [...fileInput.files];
  fileInput.value = "";
  addFiles(files);
});

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("border-blue-500");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("border-blue-500"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("border-blue-500");
  addFiles([...e.dataTransfer.files]);
});

// ---------- PDFs saved on this device by the earlier version of the tab ----------
const LOCAL_DB = "habitick-study";

function openLocalDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LOCAL_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("pdfs", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function localStore(mode, fn) {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction("pdfs", mode);
    const request = fn(t.objectStore("pdfs"));
    t.oncomplete = () => { db.close(); resolve(request.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

async function checkLocalPdfs() {
  if (!window.indexedDB) return;
  let local = [];
  try {
    local = await localStore("readonly", (s) => s.getAll());
  } catch {
    return;
  }
  if (!local.length) return migrateBanner.classList.add("hidden");

  migrateText.textContent = `${local.length} PDF${local.length > 1 ? "s are" : " is"} saved only on this device.`;
  migrateBanner.classList.remove("hidden");
  migrateBtn.onclick = async () => {
    migrateBtn.disabled = true;
    showError("");
    for (const rec of local) {
      const file = new File([rec.data], `${rec.name}.pdf`, { type: "application/pdf" });
      const saved = await uploadFiles([file]);
      if (saved.length) await localStore("readwrite", (s) => s.delete(rec.id));
    }
    migrateBtn.disabled = false;
    await checkLocalPdfs();
    renderLibrary();
  };
}

// ---------- Reader ----------
let current = null; // { record, doc, page, scale }
let renderTask = null;
let saveTimer = null;
let openToken = 0;

async function openReader(id) {
  showError("");
  const token = ++openToken;
  libraryView.classList.add("hidden");
  readerView.classList.remove("hidden");
  readerTitle.textContent = "";
  pageCountEl.textContent = "—";
  canvas.classList.add("hidden");
  readerLoading.classList.remove("hidden");
  history.replaceState(null, "", `#${id}`);

  let record, doc;
  try {
    record = await fetchStudyPdf(id);
    if (!record) throw new Error("This PDF no longer exists.");
    readerTitle.textContent = record.name;
    const blob = await downloadStudyPdf(record.storage_path);
    doc = await pdfjsLib.getDocument({ data: await blob.arrayBuffer() }).promise;
  } catch (err) {
    console.error(err);
    if (token !== openToken) return;
    closeReader();
    showError(describeError(err, `Could not open${record ? ` "${record.name}"` : " this PDF"}.`));
    return;
  }
  if (token !== openToken) return doc.destroy(); // user went back while loading

  current = {
    record,
    doc,
    page: Math.min(Math.max(record.last_page || 1, 1), doc.numPages),
    scale: record.zoom || 0, // 0 = fit to width
  };
  pageCountEl.textContent = doc.numPages;
  pageInput.max = doc.numPages;
  readerLoading.classList.add("hidden");
  canvas.classList.remove("hidden");

  await renderPage();
}

function fitWidthScale(page) {
  const available = canvasWrap.clientWidth - 32;
  return Math.max(0.25, available / page.getViewport({ scale: 1 }).width);
}

// Saves page/zoom to Supabase a moment after the last change, so flipping
// through pages doesn't send a request for every page.
function scheduleProgressSave() {
  clearTimeout(saveTimer);
  const { record, doc, page, scale } = current;
  const patch = {
    last_page: page,
    page_count: doc.numPages,
    zoom: scale || null,
    last_opened_at: new Date().toISOString(),
  };
  saveTimer = setTimeout(() => {
    saveTimer = null;
    updateStudyPdf(record.id, patch).catch(console.error);
  }, 800);
  current.pendingSave = () => updateStudyPdf(record.id, patch).catch(console.error);
}

function flushProgressSave() {
  if (saveTimer && current?.pendingSave) {
    clearTimeout(saveTimer);
    saveTimer = null;
    current.pendingSave();
  }
}

async function renderPage() {
  if (!current) return;
  const { doc } = current;
  const page = await doc.getPage(current.page);
  if (current?.doc !== doc) return;
  const scale = current.scale || fitWidthScale(page);
  const viewport = page.getViewport({ scale });
  const ratio = window.devicePixelRatio || 1;

  renderTask?.cancel();
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  renderTask = page.render({
    canvasContext: canvas.getContext("2d"),
    viewport,
    transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null,
  });
  try {
    await renderTask.promise;
  } catch (err) {
    if (err?.name !== "RenderingCancelledException") console.error(err);
  }
  if (!current) return;

  pageInput.value = current.page;
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  $("prevBtn").disabled = current.page <= 1;
  $("nextBtn").disabled = current.page >= doc.numPages;

  scheduleProgressSave();
}

function goTo(n) {
  if (!current) return;
  const target = Math.min(Math.max(n, 1), current.doc.numPages);
  if (target === current.page) return;
  current.page = target;
  canvasWrap.scrollTop = 0;
  window.scrollTo({ top: readerView.offsetTop - 8 });
  renderPage();
}

async function zoom(factor) {
  if (!current) return;
  const page = await current.doc.getPage(current.page);
  const scale = current.scale || fitWidthScale(page);
  current.scale = Math.min(4, Math.max(0.25, scale * factor));
  renderPage();
}

function closeReader() {
  openToken++;
  flushProgressSave();
  renderTask?.cancel();
  current?.doc.destroy();
  current = null;
  readerView.classList.add("hidden");
  libraryView.classList.remove("hidden");
  history.replaceState(null, "", location.pathname);
  renderLibrary();
}

$("prevBtn").addEventListener("click", () => current && goTo(current.page - 1));
$("nextBtn").addEventListener("click", () => current && goTo(current.page + 1));
$("zoomInBtn").addEventListener("click", () => zoom(1.2));
$("zoomOutBtn").addEventListener("click", () => zoom(1 / 1.2));
$("backBtn").addEventListener("click", closeReader);
pageInput.addEventListener("change", () => goTo(parseInt(pageInput.value, 10) || 1));
window.addEventListener("pagehide", flushProgressSave);

document.addEventListener("keydown", (e) => {
  if (!current || e.target === pageInput) return;
  if (e.key === "ArrowRight" || e.key === "PageDown") goTo(current.page + 1);
  if (e.key === "ArrowLeft" || e.key === "PageUp") goTo(current.page - 1);
  if (e.key === "Escape") closeReader();
});

// Swipe left/right on touch devices to change pages (only when not zoomed in)
let touchX = null;
canvasWrap.addEventListener("touchstart", (e) => {
  touchX = e.touches.length === 1 ? e.touches[0].clientX : null;
}, { passive: true });
canvasWrap.addEventListener("touchend", (e) => {
  if (touchX === null || !current || canvasWrap.scrollWidth > canvasWrap.clientWidth + 4) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 60) goTo(current.page + (dx < 0 ? 1 : -1));
  touchX = null;
});

let resizeTimer;
window.addEventListener("resize", () => {
  if (!current || current.scale) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderPage, 150);
});

// ---------- Start ----------
// undefined (not null) so the first call always sets up the page, even when signed out
let signedInUserId;

function applySession(session) {
  const userId = session?.user?.id || null;
  if (userId === signedInUserId) return;
  signedInUserId = userId;

  const signedIn = Boolean(userId);
  signedOutNote.classList.toggle("hidden", signedIn);
  uploadBtn.classList.toggle("hidden", !signedIn);
  dropZone.classList.toggle("hidden", !signedIn);

  if (!signedIn) {
    openToken++;
    clearTimeout(saveTimer);
    saveTimer = null;
    renderTask?.cancel();
    current?.doc.destroy();
    current = null;
    history.replaceState(null, "", location.pathname);
    showError("");
    pdfList.innerHTML = "";
    emptyState.classList.add("hidden");
    listLoading.classList.add("hidden");
    migrateBanner.classList.add("hidden");
    readerView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    return;
  }

  checkLocalPdfs();
  const startId = location.hash.slice(1);
  if (startId) openReader(startId);
  else renderLibrary();
}

const { data: { session } } = await supabase.auth.getSession();
applySession(session);
supabase.auth.onAuthStateChange((_event, newSession) => applySession(newSession));
