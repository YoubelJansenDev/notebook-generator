// Konfigurasi warna kertas dan garis/titik
const THEMES = {
  blueprint: { bg: "#2E62B5", line: "#5988D1", dot: "#76A0E3" },
  white:     { bg: "#FFFFFF", line: "#E3E5E8", dot: "#C9CDD4" },
  cream:     { bg: "#FAF7F0", line: "#E2DBCC", dot: "#C7BEA9" },
  dark:      { bg: "#1E1F24", line: "#333640", dot: "#4D5261" }
};

// Ukuran kertas dalam milimeter [lebar, tinggi]
const PAPER_SIZES = {
  a4: [210, 297],
  b5: [176, 250],
  a5: [148, 210]
};

let currentTheme = "blueprint";

const elFilename    = document.getElementById("filename");
const elPattern     = document.getElementById("pattern");
const elPaperSize   = document.getElementById("paperSize");
const elOrientation = document.getElementById("orientation");
const elSpacing     = document.getElementById("spacing");
const elSpacingGrp  = document.getElementById("spacingGroup");
const elPageCount   = document.getElementById("pageCount");
const elBtnGenerate = document.getElementById("btnGenerate");
const elPreviewInfo = document.getElementById("previewInfo");
const canvas        = document.getElementById("previewCanvas");
const ctx           = canvas.getContext("2d");

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16)
  ];
}

function getConfig() {
  const sizeKey = elPaperSize.value;
  const orientation = elOrientation.value;
  const [baseW, baseH] = PAPER_SIZES[sizeKey];
  const width = orientation === "portrait" ? baseW : baseH;
  const height = orientation === "portrait" ? baseH : baseW;

  const rawName = elFilename.value.trim().replace(/\.pdf$/i, "");

  return {
    filename: rawName || "Catatan-Baru",
    theme: THEMES[currentTheme],
    pattern: elPattern.value,
    sizeKey,
    orientation,
    width,
    height,
    spacing: parseFloat(elSpacing.value),
    pages: Math.max(1, Math.min(200, parseInt(elPageCount.value, 10) || 1))
  };
}

// 1. RENDER LIVE PREVIEW DI CANVAS
function renderPreview() {
  const cfg = getConfig();
  elSpacingGrp.style.opacity = cfg.pattern === "blank" ? "0.4" : "1";
  elSpacing.disabled = cfg.pattern === "blank";

  const patternLabels = {
    blank: "Polos",
    dotted: `Dotted ${cfg.spacing}mm`,
    grid: `Grid ${cfg.spacing}mm`,
    lined: `Buku Tulis ${cfg.spacing}mm`
  };
  elPreviewInfo.textContent = `${cfg.sizeKey.toUpperCase()} • ${
    cfg.orientation === "portrait" ? "Vertikal" : "Horizontal"
  } • ${patternLabels[cfg.pattern]}`;

  const maxW = 460;
  const maxH = 580;
  const scale = Math.min(maxW / cfg.width, maxH / cfg.height);
  const dpr = window.devicePixelRatio || 1;

  const displayW = Math.round(cfg.width * scale);
  const displayH = Math.round(cfg.height * scale);

  canvas.style.width = `${displayW}px`;
  canvas.style.height = `${displayH}px`;
  canvas.width = displayW * dpr;
  canvas.height = displayH * dpr;

  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

  // Background kertas
  ctx.fillStyle = cfg.theme.bg;
  ctx.fillRect(0, 0, cfg.width, cfg.height);

  if (cfg.pattern === "grid") {
    ctx.strokeStyle = cfg.theme.line;
    ctx.lineWidth = 0.22;
    const offsetX = (cfg.width % cfg.spacing) / 2;
    const offsetY = (cfg.height % cfg.spacing) / 2;

    ctx.beginPath();
    for (let x = offsetX; x <= cfg.width; x += cfg.spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cfg.height);
    }
    for (let y = offsetY; y <= cfg.height; y += cfg.spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(cfg.width, y);
    }
    ctx.stroke();

  } else if (cfg.pattern === "dotted") {
    ctx.fillStyle = cfg.theme.dot;
    const margin = 8;
    const cols = Math.floor((cfg.width - margin * 2) / cfg.spacing);
    const rows = Math.floor((cfg.height - margin * 2) / cfg.spacing);
    const startX = (cfg.width - cols * cfg.spacing) / 2;
    const startY = (cfg.height - rows * cfg.spacing) / 2;

    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        ctx.beginPath();
        ctx.arc(startX + c * cfg.spacing, startY + r * cfg.spacing, 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
    }

  } else if (cfg.pattern === "lined") {
    const topMargin = 22;
    const bottomMargin = 14;
    ctx.strokeStyle = cfg.theme.line;

    for (let y = topMargin; y <= cfg.height - bottomMargin; y += cfg.spacing) {
      ctx.beginPath();
      ctx.lineWidth = y === topMargin ? 0.35 : 0.22;
      ctx.moveTo(0, y);
      ctx.lineTo(cfg.width, y);
      ctx.stroke();
    }
  }
}

// 2. GAMBAR SATU HALAMAN VEKTOR KE PDF
function drawPdfPage(doc, cfg) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  const [bgR, bgG, bgB] = hexToRgb(cfg.theme.bg);
  doc.setFillColor(bgR, bgG, bgB);
  doc.rect(0, 0, w, h, "F");

  if (cfg.pattern === "blank") return;

  if (cfg.pattern === "grid") {
    const [lR, lG, lB] = hexToRgb(cfg.theme.line);
    doc.setDrawColor(lR, lG, lB);
    doc.setLineWidth(0.15);

    const offsetX = (w % cfg.spacing) / 2;
    const offsetY = (h % cfg.spacing) / 2;

    for (let x = offsetX; x <= w; x += cfg.spacing) {
      doc.line(x, 0, x, h);
    }
    for (let y = offsetY; y <= h; y += cfg.spacing) {
      doc.line(0, y, w, y);
    }

  } else if (cfg.pattern === "dotted") {
    const [dR, dG, dB] = hexToRgb(cfg.theme.dot);
    doc.setFillColor(dR, dG, dB);

    const margin = 8;
    const cols = Math.floor((w - margin * 2) / cfg.spacing);
    const rows = Math.floor((h - margin * 2) / cfg.spacing);
    const startX = (w - cols * cfg.spacing) / 2;
    const startY = (h - rows * cfg.spacing) / 2;

    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        doc.circle(startX + c * cfg.spacing, startY + r * cfg.spacing, 0.22, "F");
      }
    }

  } else if (cfg.pattern === "lined") {
    const [lR, lG, lB] = hexToRgb(cfg.theme.line);
    doc.setDrawColor(lR, lG, lB);

    const topMargin = 22;
    const bottomMargin = 14;

    for (let y = topMargin; y <= h - bottomMargin; y += cfg.spacing) {
      doc.setLineWidth(y === topMargin ? 0.3 : 0.15);
      doc.line(0, y, w, y);
    }
  }
}

// 3. GENERATE & DOWNLOAD PDF
function generatePDF() {
  const jsPDFConstructor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;

  if (!jsPDFConstructor) {
    alert("Library jsPDF belum termuat. Pastikan file 'jspdf.umd.min.js' ada di satu folder dengan index.html.");
    return;
  }

  const cfg = getConfig();
  elBtnGenerate.textContent = "Membuat PDF...";
  elBtnGenerate.disabled = true;

  setTimeout(() => {
    try {
      const doc = new jsPDFConstructor({
        orientation: cfg.orientation,
        unit: "mm",
        format: PAPER_SIZES[cfg.sizeKey]
      });

      for (let i = 0; i < cfg.pages; i++) {
        if (i > 0) doc.addPage();
        drawPdfPage(doc, cfg);
      }

      doc.save(`${cfg.filename}.pdf`);
    } catch (err) {
      console.error(err);
      alert("Gagal membuat PDF: " + err.message);
    } finally {
      elBtnGenerate.textContent = "Download PDF";
      elBtnGenerate.disabled = false;
    }
  }, 30);
}

// Event listener pilihan tema
document.querySelectorAll(".theme-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".theme-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentTheme = btn.dataset.theme;
    renderPreview();
  });
});

elPattern.addEventListener("change", () => {
  if (elPattern.value === "lined") {
    elSpacing.value = "8";
  } else if (elPattern.value === "grid" || elPattern.value === "dotted") {
    elSpacing.value = "5";
  }
  renderPreview();
});

[elPaperSize, elOrientation, elSpacing].forEach((el) => {
  el.addEventListener("change", renderPreview);
});

elBtnGenerate.addEventListener("click", generatePDF);

renderPreview();