// Study tab: upload PDFs, keep them on this device (IndexedDB), read them with PDF.js.
import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

// ---------- IndexedDB storage ----------
const DB_NAME = "habitick-study";
const STORE = "pdfs";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const request = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(request.result);
    t.onerror = () => reject(t.error);
  });
}

const savePdf = (rec) => tx("readwrite", (s) => s.put(rec));
const getPdf = (id) => tx("readonly", (s) => s.get(id));
const deletePdf = (id) => tx("readwrite", (s) => s.delete(id));
const getAllPdfs = () => tx("readonly", (s) => s.getAll());

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const libraryView = $("libraryView");
const readerView = $("readerView");
const fileInput = $("fileInput");
const dropZone = $("dropZone");
const pdfList = $("pdfList");
const emptyState = $("emptyState");
const studyError = $("studyError");
const readerTitle = $("readerTitle");
const canvas = $("pdfCanvas");
const canvasWrap = $("canvasWrap");
const pageInput = $("pageInput");
const pageCountEl = $("pageCount");
const zoomLabel = $("zoomLabel");

function showError(msg) {
  studyError.textContent = msg;
  studyError.classList.toggle("hidden", !msg);
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- Library ----------
async function renderLibrary() {
  let items = [];
  try {
    items = await getAllPdfs();
  } catch (err) {
    console.error(err);
    showError("Could not open local storage for PDFs on this device.");
  }
  items.sort((a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt));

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
    const progress = item.pageCount ? ` · page ${item.lastPage || 1} of ${item.pageCount}` : "";
    meta.textContent = `${formatSize(item.size)}${progress}`;
    info.append(name, meta);
    info.addEventListener("click", () => openReader(item.id));

    const del = document.createElement("button");
    del.className =
      "px-3 py-2 rounded-lg border text-sm text-red-600 dark:text-red-400 dark:border-slate-600 hover:bg-red-50 dark:hover:bg-red-900/20";
    del.textContent = "Delete";
    del.addEventListener("click", async () => {
      if (!confirm(`Delete "${item.name}"?`)) return;
      await deletePdf(item.id);
      renderLibrary();
    });

    li.append(icon, info, del);
    pdfList.appendChild(li);
  }
}

async function addFiles(files) {
  showError("");
  for (const file of files) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showError(`"${file.name}" is not a PDF.`);
      continue;
    }
    try {
      const data = await file.arrayBuffer();
      await savePdf({
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        name: file.name.replace(/\.pdf$/i, ""),
        size: file.size,
        data,
        addedAt: Date.now(),
        lastPage: 1,
      });
    } catch (err) {
      console.error(err);
      showError(`Could not save "${file.name}". The device may be out of storage space.`);
    }
  }
  renderLibrary();
}

fileInput.addEventListener("change", () => {
  addFiles([...fileInput.files]);
  fileInput.value = "";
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

// ---------- Reader ----------
let current = null; // { record, doc, page, scale }
let renderTask = null;

async function openReader(id) {
  showError("");
  const record = await getPdf(id);
  if (!record) return renderLibrary();

  let doc;
  try {
    // PDF.js takes ownership of the buffer, so give it a copy
    doc = await pdfjsLib.getDocument({ data: record.data.slice(0) }).promise;
  } catch (err) {
    console.error(err);
    showError(`Could not open "${record.name}". The file may be damaged.`);
    return;
  }

  current = {
    record,
    doc,
    page: Math.min(Math.max(record.lastPage || 1, 1), doc.numPages),
    scale: record.scale || 0, // 0 = fit to width
  };
  record.pageCount = doc.numPages;

  readerTitle.textContent = record.name;
  pageCountEl.textContent = doc.numPages;
  pageInput.max = doc.numPages;

  libraryView.classList.add("hidden");
  readerView.classList.remove("hidden");
  history.replaceState(null, "", `#${id}`);
  await renderPage();
}

function fitWidthScale(page) {
  const available = canvasWrap.clientWidth - 32;
  return Math.max(0.25, available / page.getViewport({ scale: 1 }).width);
}

async function renderPage() {
  if (!current) return;
  const page = await current.doc.getPage(current.page);
  const scale = current.scale || fitWidthScale(page);
  const viewport = page.getViewport({ scale });
  const ratio = window.devicePixelRatio || 1;

  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  renderTask?.cancel();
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

  pageInput.value = current.page;
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  $("prevBtn").disabled = current.page <= 1;
  $("nextBtn").disabled = current.page >= current.doc.numPages;

  // Remember where you left off
  current.record.lastPage = current.page;
  current.record.lastOpened = Date.now();
  savePdf(current.record).catch(console.error);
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
  current.record.scale = current.scale;
  renderPage();
}

function closeReader() {
  current?.doc.destroy();
  current = null;
  readerView.classList.add("hidden");
  libraryView.classList.remove("hidden");
  history.replaceState(null, "", location.pathname);
  renderLibrary();
}

$("prevBtn").addEventListener("click", () => goTo(current.page - 1));
$("nextBtn").addEventListener("click", () => goTo(current.page + 1));
$("zoomInBtn").addEventListener("click", () => zoom(1.2));
$("zoomOutBtn").addEventListener("click", () => zoom(1 / 1.2));
$("backBtn").addEventListener("click", closeReader);
pageInput.addEventListener("change", () => goTo(parseInt(pageInput.value, 10) || 1));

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
const startId = location.hash.slice(1);
renderLibrary().then(() => {
  if (startId) openReader(startId);
});
