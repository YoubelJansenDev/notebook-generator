// ==========================================
// 1. KONFIGURASI TEMA, UKURAN & PALET WARNA
// ==========================================
const THEMES = {
  blueprint: { label: "Blueprint", bg: "#2E62B5", line: "#5988D1", dot: "#76A0E3", defaultPen: "#FFFFFF" },
  white:     { label: "Putih",     bg: "#FFFFFF", line: "#E3E5E8", dot: "#C9CDD4", defaultPen: "#1A1C20" },
  cream:     { label: "Cream",     bg: "#FAF7F0", line: "#E2DBCC", dot: "#C7BEA9", defaultPen: "#1A1C20" },
  dark:      { label: "Dark",      bg: "#1E1F24", line: "#333640", dot: "#4D5261", defaultPen: "#F3F4F6" }
};

const PAPER_SIZES = {
  a4: [210, 297],
  b5: [176, 250],
  a5: [148, 210]
};

const PEN_COLORS = ["#FFFFFF", "#1A1C20", "#38BDF8", "#F87171", "#FACC15"];
const HIGHLIGHT_COLORS = ["#FACC15", "#4ADE80", "#38BDF8", "#F472B6"];

// Ketebalan dalam milimeter kertas
const STROKE_WIDTHS = {
  pen:         { thin: 0.32, medium: 0.52, thick: 0.85 },
  highlighter: { thin: 3.0,  medium: 4.8,  thick: 7.0  }
};

// State global aplikasi
let selectedTheme = "blueprint";
let currentBook = null;
let activePageIndex = 0;

let toolState = {
  tool: "pen",        // "pen" | "highlighter" | "eraser"
  penColor: "#FFFFFF",
  hlColor: "#FACC15",
  size: "medium",     // "thin" | "medium" | "thick"
  pencilOnly: true    // Palm rejection: kunci sentuhan jari
};

// Riwayat Undo/Redo per halaman (disimpan di memori sesi)
let pageHistory = {}; // { [pageIndex]: { undo: [], redo: [] } }
let pageViews = [];   // Referensi canvas setiap halaman

// ==========================================
// 2. INDEXEDDB (AUTO-SAVE LOKAL OFFLINE)
// ==========================================
const DB_NAME = "LocalNotesDB";
const STORE_NAME = "notebooks";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveBookToDB(book) {
  setSaveStatus("Menyimpan...");
  book.updatedAt = Date.now();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(book);
    tx.oncomplete = () => {
      setSaveStatus("Tersimpan");
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllBooksFromDB() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const sorted = req.result.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(sorted);
    };
    req.onerror = () => reject(req.error);
  });
}

async function deleteBookFromDB(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function setSaveStatus(text) {
  const el = document.getElementById("saveStatus");
  if (el) el.textContent = text;
}

// ==========================================
// 3. NAVIGASI HOME & LIBRARY
// ==========================================
const homeView = document.getElementById("homeView");
const editorView = document.getElementById("editorView");

document.querySelectorAll(".theme-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".theme-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedTheme = btn.dataset.theme;
  });
});

document.getElementById("pattern").addEventListener("change", (e) => {
  const spacingEl = document.getElementById("spacing");
  const groupEl = document.getElementById("spacingGroup");
  groupEl.style.opacity = e.target.value === "blank" ? "0.4" : "1";
  spacingEl.disabled = e.target.value === "blank";
  if (e.target.value === "lined") spacingEl.value = "8";
  else if (e.target.value === "grid" || e.target.value === "dotted") spacingEl.value = "5";
});

document.getElementById("btnCreateBook").addEventListener("click", async () => {
  const title = document.getElementById("bookTitle").value.trim() || "Catatan Tanpa Judul";
  const pattern = document.getElementById("pattern").value;
  const sizeKey = document.getElementById("paperSize").value;
  const orientation = document.getElementById("orientation").value;
  const spacing = parseFloat(document.getElementById("spacing").value);
  const count = Math.max(1, Math.min(50, parseInt(document.getElementById("initialPages").value, 10) || 1));

  const [baseW, baseH] = PAPER_SIZES[sizeKey];
  const widthMm = orientation === "portrait" ? baseW : baseH;
  const heightMm = orientation === "portrait" ? baseH : baseW;

  const pages = [];
  for (let i = 0; i < count; i++) {
    pages.push({ id: `p_${Date.now()}_${i}`, strokes: [] });
  }

  const newBook = {
    id: `book_${Date.now()}`,
    title,
    themeKey: selectedTheme,
    pattern,
    sizeKey,
    orientation,
    widthMm,
    heightMm,
    spacing,
    pages,
    updatedAt: Date.now()
  };

  await saveBookToDB(newBook);
  openBookEditor(newBook);
});

async function renderLibrary() {
  const listEl = document.getElementById("savedBooksList");
  const books = await getAllBooksFromDB();

  if (books.length === 0) {
    listEl.innerHTML = `<div class="empty-state">Belum ada buku tersimpan. Buat buku pertamamu di panel kiri.</div>`;
    return;
  }

  const patternNames = { blank: "Polos", dotted: "Dotted", grid: "Grid", lined: "Buku Tulis" };
  listEl.innerHTML = "";

  books.forEach((book) => {
    const theme = THEMES[book.themeKey] || THEMES.white;
    const card = document.createElement("div");
    card.className = "book-card";

    card.innerHTML = `
      <div class="book-cover-preview" style="background:${theme.bg}; color:${theme.defaultPen};">
        ${book.sizeKey.toUpperCase()} • ${patternNames[book.pattern]}
      </div>
      <h3>${escapeHtml(book.title)}</h3>
      <div class="book-meta">${book.pages.length} halaman • ${book.orientation === "portrait" ? "Vertikal" : "Horizontal"}</div>
      <div class="book-actions">
        <button type="button" class="btn-open">Buka</button>
        <button type="button" class="btn-delete-book">Hapus</button>
      </div>
    `;

    card.querySelector(".btn-open").addEventListener("click", () => openBookEditor(book));
    card.querySelector(".btn-delete-book").addEventListener("click", async () => {
      if (confirm(`Hapus buku "${book.title}"?`)) {
        await deleteBookFromDB(book.id);
        renderLibrary();
      }
    });

    listEl.appendChild(card);
  });
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// ==========================================
// 4. WORKSPACE EDITOR & TOOLBAR
// ==========================================
function openBookEditor(book) {
  currentBook = book;
  activePageIndex = 0;
  pageHistory = {};

  // Sesuaikan warna pena default agar kontras dengan warna kertas
  const theme = THEMES[book.themeKey] || THEMES.white;
  toolState.penColor = theme.defaultPen;
  toolState.tool = "pen";

  document.getElementById("activeBookTitle").value = book.title;
  homeView.classList.add("hidden");
  editorView.classList.remove("hidden");

  updateToolbarUI();
  renderAllPages();
}

document.getElementById("btnBackHome").addEventListener("click", async () => {
  if (currentBook) {
    currentBook.title = document.getElementById("activeBookTitle").value.trim() || "Catatan";
    await saveBookToDB(currentBook);
  }
  currentBook = null;
  editorView.classList.add("hidden");
  homeView.classList.remove("hidden");
  renderLibrary();
});

document.getElementById("activeBookTitle").addEventListener("change", (e) => {
  if (!currentBook) return;
  currentBook.title = e.target.value.trim() || "Catatan";
  saveBookToDB(currentBook);
});

// Pilih alat (Pena, Stabilo, Hapus)
document.querySelectorAll("[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => {
    toolState.tool = btn.dataset.tool;
    updateToolbarUI();
  });
});

// Pilih ukuran ketebalan
document.querySelectorAll("[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => {
    toolState.size = btn.dataset.size;
    updateToolbarUI();
  });
});

// Toggle Palm Rejection (Pencil Only)
const btnPencilOnly = document.getElementById("btnPencilOnly");
btnPencilOnly.addEventListener("click", () => {
  toolState.pencilOnly = !toolState.pencilOnly;
  btnPencilOnly.textContent = `Pencil Only: ${toolState.pencilOnly ? "ON" : "OFF"}`;
  btnPencilOnly.classList.toggle("active", toolState.pencilOnly);

  // Jika Pencil Only ON, jari dipakai untuk scroll (pan-x pan-y). Jika OFF, sentuhan dipakai menggambar (none).
  pageViews.forEach((pv) => {
    pv.activeCanvas.style.touchAction = toolState.pencilOnly ? "pan-x pan-y" : "none";
  });
});

function updateToolbarUI() {
  document.querySelectorAll("[data-tool]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tool === toolState.tool);
  });
  document.querySelectorAll("[data-size]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.size === toolState.size);
  });

  // Render palet warna sesuai alat
  const paletteEl = document.getElementById("colorPalette");
  paletteEl.innerHTML = "";

  if (toolState.tool === "eraser") {
    paletteEl.innerHTML = `<span style="font-size:0.78rem; color:#9aa0aa; padding:0 8px;">Sentuh coretan untuk hapus</span>`;
    return;
  }

  const colors = toolState.tool === "pen" ? PEN_COLORS : HIGHLIGHT_COLORS;
  const activeColor = toolState.tool === "pen" ? toolState.penColor : toolState.hlColor;

  colors.forEach((hex) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `color-dot ${hex === activeColor ? "active" : ""}`;
    dot.style.background = hex;
    if (hex === "#1A1C20") dot.style.borderColor = "#4b5563";

    dot.addEventListener("click", () => {
      if (toolState.tool === "pen") toolState.penColor = hex;
      else toolState.hlColor = hex;
      updateToolbarUI();
    });
    paletteEl.appendChild(dot);
  });
}

// ==========================================
// 5. RENDER HALAMAN & LAPISAN KANVAS
// ==========================================
function getDisplayScale() {
  // Sesuaikan lebar halaman agar nyaman di layar iPad maupun laptop
  const maxWidth = Math.min(window.innerWidth - 36, 860);
  return maxWidth / currentBook.widthMm;
}

function renderAllPages() {
  const container = document.getElementById("pagesContainer");
  container.innerHTML = "";
  pageViews = [];

  const scale = getDisplayScale();
  const displayW = Math.round(currentBook.widthMm * scale);
  const displayH = Math.round(currentBook.heightMm * scale);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

  currentBook.pages.forEach((page, index) => {
    if (!pageHistory[index]) {
      pageHistory[index] = { undo: [], redo: [] };
    }

    const wrapper = document.createElement("div");
    wrapper.className = "page-wrapper";

    const pageBar = document.createElement("div");
    pageBar.className = "page-bar";
    pageBar.innerHTML = `<span>Halaman ${index + 1} dari ${currentBook.pages.length}</span>`;

    if (currentBook.pages.length > 1) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-del-page";
      delBtn.textContent = "Hapus Halaman";
      delBtn.addEventListener("click", () => deletePage(index));
      pageBar.appendChild(delBtn);
    }

    const stage = document.createElement("div");
    stage.className = "page-stage";
    stage.style.width = `${displayW}px`;
    stage.style.height = `${displayH}px`;

    const bgCanvas = createLayerCanvas("layer-bg", displayW, displayH, dpr);
    const inkCanvas = createLayerCanvas("layer-ink", displayW, displayH, dpr);
    const activeCanvas = createLayerCanvas("layer-active", displayW, displayH, dpr);
    activeCanvas.style.touchAction = toolState.pencilOnly ? "pan-x pan-y" : "none";

    stage.append(bgCanvas, inkCanvas, activeCanvas);
    wrapper.append(pageBar, stage);
    container.appendChild(wrapper);

    const viewObj = { index, bgCanvas, inkCanvas, activeCanvas, scale, dpr };
    pageViews.push(viewObj);

    drawPaperBackground(bgCanvas.getContext("2d"), currentBook, scale * dpr);
    redrawInkLayer(viewObj);
    attachDrawingEvents(viewObj);
  });
}

function createLayerCanvas(className, displayW, displayH, dpr) {
  const c = document.createElement("canvas");
  c.className = className;
  c.style.width = `${displayW}px`;
  c.style.height = `${displayH}px`;
  c.width = Math.round(displayW * dpr);
  c.height = Math.round(displayH * dpr);
  return c;
}

// Menggambar pola kertas (Blueprint, Dotted, Grid, Buku Tulis)
function drawPaperBackground(ctx, book, pxPerMm) {
  const w = book.widthMm;
  const h = book.heightMm;
  const theme = THEMES[book.themeKey] || THEMES.white;

  ctx.save();
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, 0, 0);

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, w, h);

  if (book.pattern === "grid") {
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 0.18;
    const offsetX = (w % book.spacing) / 2;
    const offsetY = (h % book.spacing) / 2;

    ctx.beginPath();
    for (let x = offsetX; x <= w; x += book.spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = offsetY; y <= h; y += book.spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

  } else if (book.pattern === "dotted") {
    ctx.fillStyle = theme.dot;
    const margin = 8;
    const cols = Math.floor((w - margin * 2) / book.spacing);
    const rows = Math.floor((h - margin * 2) / book.spacing);
    const startX = (w - cols * book.spacing) / 2;
    const startY = (h - rows * book.spacing) / 2;

    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        ctx.beginPath();
        ctx.arc(startX + c * book.spacing, startY + r * book.spacing, 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }

  } else if (book.pattern === "lined") {
    const topMargin = 22;
    const bottomMargin = 14;
    ctx.strokeStyle = theme.line;

    for (let y = topMargin; y <= h - bottomMargin; y += book.spacing) {
      ctx.beginPath();
      ctx.lineWidth = y === topMargin ? 0.32 : 0.18;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ==========================================
// 6. MESIN TINTA HALUS (BEZIER & PRESSURE)
// ==========================================
function drawSmoothStroke(ctx, stroke, pxPerMm) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (stroke.type === "highlighter") {
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) / 2;
        const midY = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
  } else {
    // Pena dengan sensitivitas tekanan (pressure) & kurva Quadratic Bezier
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;

    if (pts.length === 1) {
      const r = (stroke.width * (0.65 + 0.7 * (pts[0].p || 0.5))) / 2;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      let prevMidX = pts[0].x;
      let prevMidY = pts[0].y;

      for (let i = 1; i < pts.length; i++) {
        const curr = pts[i];
        const nextMidX = i < pts.length - 1 ? (curr.x + pts[i + 1].x) / 2 : curr.x;
        const nextMidY = i < pts.length - 1 ? (curr.y + pts[i + 1].y) / 2 : curr.y;

        const pressure = curr.p !== undefined ? curr.p : 0.5;
        ctx.lineWidth = stroke.width * (0.65 + 0.7 * pressure);

        ctx.beginPath();
        ctx.moveTo(prevMidX, prevMidY);
        ctx.quadraticCurveTo(curr.x, curr.y, nextMidX, nextMidY);
        ctx.stroke();

        prevMidX = nextMidX;
        prevMidY = nextMidY;
      }
    }
  }

  ctx.restore();
}

function redrawInkLayer(viewObj) {
  const { index, inkCanvas, scale, dpr } = viewObj;
  const ctx = inkCanvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);

  const strokes = currentBook.pages[index].strokes;
  const pxPerMm = scale * dpr;

  // Pass 1: Gambar stabilo terlebih dahulu agar selalu berada di belakang tulisan
  strokes.forEach((s) => {
    if (s.type === "highlighter") drawSmoothStroke(ctx, s, pxPerMm);
  });

  // Pass 2: Gambar coretan pena di atas stabilo
  strokes.forEach((s) => {
    if (s.type !== "highlighter") drawSmoothStroke(ctx, s, pxPerMm);
  });
}

// ==========================================
// 7. INPUT APPLE PENCIL, MOUSE & ERASER
// ==========================================
function shouldAcceptPointer(e) {
  // Selalu izinkan mouse (memudahkan testing di laptop Windows)
  if (e.pointerType === "mouse") {
    return e.type === "pointerdown" ? e.button === 0 : e.buttons === 1;
  }
  // Selalu izinkan Apple Pencil / Stylus
  if (e.pointerType === "pen") return true;
  // Sentuhan jari hanya diizinkan menggambar jika mode Pencil Only dimatikan
  if (e.pointerType === "touch") return !toolState.pencilOnly;
  return false;
}

function attachDrawingEvents(viewObj) {
  const { index, activeCanvas, scale, dpr } = viewObj;
  const activeCtx = activeCanvas.getContext("2d");
  let isDrawing = false;
  let currentStroke = null;
  let erasedDuringDrag = false;

  function getPointMm(e) {
    const rect = activeCanvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
      p: e.pressure && e.pressure > 0 ? e.pressure : 0.5
    };
  }

  activeCanvas.addEventListener("pointerdown", (e) => {
    if (!shouldAcceptPointer(e)) return;
    e.preventDefault();
    activeCanvas.setPointerCapture(e.pointerId);

    activePageIndex = index;
    isDrawing = true;
    const pt = getPointMm(e);

    if (toolState.tool === "eraser") {
      erasedDuringDrag = false;
      eraseStrokeAt(viewObj, pt, () => {
        if (!erasedDuringDrag) {
          pushUndoSnapshot(index);
          erasedDuringDrag = true;
        }
      });
      return;
    }

    pushUndoSnapshot(index);

    currentStroke = {
      type: toolState.tool,
      color: toolState.tool === "pen" ? toolState.penColor : toolState.hlColor,
      width: STROKE_WIDTHS[toolState.tool][toolState.size],
      points: [pt]
    };

    drawSmoothStroke(activeCtx, currentStroke, scale * dpr);
  });

  activeCanvas.addEventListener("pointermove", (e) => {
    if (!isDrawing) return;
    if (e.pointerType === "mouse" && e.buttons !== 1) return;
    e.preventDefault();

    const pt = getPointMm(e);

    if (toolState.tool === "eraser") {
      eraseStrokeAt(viewObj, pt, () => {
        if (!erasedDuringDrag) {
          pushUndoSnapshot(index);
          erasedDuringDrag = true;
        }
      });
      return;
    }

    if (!currentStroke) return;
    currentStroke.points.push(pt);

    activeCtx.setTransform(1, 0, 0, 1, 0, 0);
    activeCtx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
    drawSmoothStroke(activeCtx, currentStroke, scale * dpr);
  });

  function finishPointer(e) {
    if (!isDrawing) return;
    isDrawing = false;
    if (activeCanvas.hasPointerCapture(e.pointerId)) {
      activeCanvas.releasePointerCapture(e.pointerId);
    }

    if (toolState.tool === "eraser") {
      if (erasedDuringDrag) saveBookToDB(currentBook);
      return;
    }

    if (currentStroke && currentStroke.points.length > 0) {
      currentBook.pages[index].strokes.push(currentStroke);
      currentStroke = null;

      activeCtx.setTransform(1, 0, 0, 1, 0, 0);
      activeCtx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);

      redrawInkLayer(viewObj);
      saveBookToDB(currentBook);
    }
  }

  activeCanvas.addEventListener("pointerup", finishPointer);
  activeCanvas.addEventListener("pointercancel", finishPointer);
}

// Penghapus berbasis objek goresan (Stroke Eraser ala GoodNotes)
function eraseStrokeAt(viewObj, pt, onBeforeFirstErase) {
  const strokes = currentBook.pages[viewObj.index].strokes;
  const hitRadiusMm = 3.5;

  const hitIdx = strokes.findIndex((stroke) => {
    const threshold = hitRadiusMm + stroke.width / 2;
    return stroke.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= threshold);
  });

  if (hitIdx !== -1) {
    onBeforeFirstErase();
    strokes.splice(hitIdx, 1);
    redrawInkLayer(viewObj);
  }
}

// ==========================================
// 8. UNDO, REDO & MANAJEMEN HALAMAN
// ==========================================
function pushUndoSnapshot(pageIndex) {
  const hist = pageHistory[pageIndex];
  const snapshot = JSON.stringify(currentBook.pages[pageIndex].strokes);
  hist.undo.push(snapshot);
  if (hist.undo.length > 40) hist.undo.shift();
  hist.redo = [];
}

document.getElementById("btnUndo").addEventListener("click", () => {
  const hist = pageHistory[activePageIndex];
  if (!hist || hist.undo.length === 0) return;

  const currentSnapshot = JSON.stringify(currentBook.pages[activePageIndex].strokes);
  hist.redo.push(currentSnapshot);

  const prevSnapshot = hist.undo.pop();
  currentBook.pages[activePageIndex].strokes = JSON.parse(prevSnapshot);

  redrawInkLayer(pageViews[activePageIndex]);
  saveBookToDB(currentBook);
});

document.getElementById("btnRedo").addEventListener("click", () => {
  const hist = pageHistory[activePageIndex];
  if (!hist || hist.redo.length === 0) return;

  const currentSnapshot = JSON.stringify(currentBook.pages[activePageIndex].strokes);
  hist.undo.push(currentSnapshot);

  const nextSnapshot = hist.redo.pop();
  currentBook.pages[activePageIndex].strokes = JSON.parse(nextSnapshot);

  redrawInkLayer(pageViews[activePageIndex]);
  saveBookToDB(currentBook);
});

document.getElementById("btnAddPage").addEventListener("click", async () => {
  if (!currentBook) return;
  currentBook.pages.push({ id: `p_${Date.now()}`, strokes: [] });
  await saveBookToDB(currentBook);
  renderAllPages();

  // Gulir otomatis ke halaman baru
  const scrollEl = document.getElementById("workspaceScroll");
  scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: "smooth" });
});

async function deletePage(index) {
  if (currentBook.pages.length <= 1) return;
  if (!confirm(`Hapus Halaman ${index + 1}?`)) return;
  currentBook.pages.splice(index, 1);
  pageHistory = {};
  await saveBookToDB(currentBook);
  renderAllPages();
}

// ==========================================
// 9. EXPORT KE PDF (VEKTOR KERTAS + TINTA TAJAM)
// ==========================================
document.getElementById("btnExportPdf").addEventListener("click", () => {
  if (!currentBook) return;
  const btn = document.getElementById("btnExportPdf");
  btn.textContent = "Memproses...";
  btn.disabled = true;

  setTimeout(() => {
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({
        orientation: currentBook.orientation,
        unit: "mm",
        format: PAPER_SIZES[currentBook.sizeKey]
      });

      const w = currentBook.widthMm;
      const h = currentBook.heightMm;

      // Render tinta pada kanvas offscreen resolusi tinggi (8 px/mm ~ 203 DPI)
      const exportPxPerMm = 8;
      const offCanvas = document.createElement("canvas");
      offCanvas.width = Math.round(w * exportPxPerMm);
      offCanvas.height = Math.round(h * exportPxPerMm);
      const offCtx = offCanvas.getContext("2d");

      currentBook.pages.forEach((page, idx) => {
        if (idx > 0) doc.addPage();

        // 1. Gambar background kertas sebagai vektor PDF murni
        drawPdfVectorBackground(doc, currentBook);

        // 2. Gambar seluruh coretan halaman ke kanvas transparan & tempel di atas kertas
        if (page.strokes.length > 0) {
          offCtx.setTransform(1, 0, 0, 1, 0, 0);
          offCtx.clearRect(0, 0, offCanvas.width, offCanvas.height);

          page.strokes.forEach((s) => {
            if (s.type === "highlighter") drawSmoothStroke(offCtx, s, exportPxPerMm);
          });
          page.strokes.forEach((s) => {
            if (s.type !== "highlighter") drawSmoothStroke(offCtx, s, exportPxPerMm);
          });

          const inkDataUrl = offCanvas.toDataURL("image/png");
          doc.addImage(inkDataUrl, "PNG", 0, 0, w, h, undefined, "FAST");
        }
      });

      const safeName = (currentBook.title || "Catatan").replace(/[^a-zA-Z0-9-_ ]/g, "").trim() || "Catatan";
      doc.save(`${safeName}.pdf`);
    } finally {
      btn.textContent = "Export PDF";
      btn.disabled = false;
    }
  }, 50);
});

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16)
  ];
}

function drawPdfVectorBackground(doc, book) {
  const w = book.widthMm;
  const h = book.heightMm;
  const theme = THEMES[book.themeKey] || THEMES.white;

  const [bgR, bgG, bgB] = hexToRgb(theme.bg);
  doc.setFillColor(bgR, bgG, bgB);
  doc.rect(0, 0, w, h, "F");

  if (book.pattern === "blank") return;

  if (book.pattern === "grid") {
    const [lR, lG, lB] = hexToRgb(theme.line);
    doc.setDrawColor(lR, lG, lB);
    doc.setLineWidth(0.15);
    const offsetX = (w % book.spacing) / 2;
    const offsetY = (h % book.spacing) / 2;

    for (let x = offsetX; x <= w; x += book.spacing) doc.line(x, 0, x, h);
    for (let y = offsetY; y <= h; y += book.spacing) doc.line(0, y, w, y);

  } else if (book.pattern === "dotted") {
    const [dR, dG, dB] = hexToRgb(theme.dot);
    doc.setFillColor(dR, dG, dB);
    const margin = 8;
    const cols = Math.floor((w - margin * 2) / book.spacing);
    const rows = Math.floor((h - margin * 2) / book.spacing);
    const startX = (w - cols * book.spacing) / 2;
    const startY = (h - rows * book.spacing) / 2;

    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        doc.circle(startX + c * book.spacing, startY + r * book.spacing, 0.22, "F");
      }
    }

  } else if (book.pattern === "lined") {
    const [lR, lG, lB] = hexToRgb(theme.line);
    doc.setDrawColor(lR, lG, lB);
    const topMargin = 22;
    const bottomMargin = 14;

    for (let y = topMargin; y <= h - bottomMargin; y += book.spacing) {
      doc.setLineWidth(y === topMargin ? 0.3 : 0.15);
      doc.line(0, y, w, y);
    }
  }
}

// ==========================================
// 10. INISIALISASI AWAL
// ==========================================
renderLibrary();