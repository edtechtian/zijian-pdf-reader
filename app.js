import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";

const state = {
  pdf: null,
  fileName: "",
  mode: null,
  text: "",
  textFontSize: 26,
  scale: 1,
  baseScale: 1,
  pageViews: [],
  pinyin: null,
  selectedSpan: null,
  isRendering: false,
};

const $ = (id) => document.getElementById(id);
const fileInput = $("file-input");
const dropzone = $("dropzone");
const emptyState = $("empty-state");
const reader = $("reader");
const pages = $("pages");
const readerStage = $("reader-stage");
const readerStatus = $("reader-status");
const statusText = $("status-text");
const statusPercent = $("status-percent");
const statusProgressFill = $("status-progress-fill");
const statusProgressTrack = statusProgressFill.closest(".status-progress-track");
const statusFile = $("status-file");
const footerStatus = $("footer-status");
const pageInput = $("page-input");
const pageCount = $("page-count");
const zoomValue = $("zoom-value");
const popover = $("pinyin-popover");
const pdfToolbar = $("pdf-toolbar");
const textToolbar = $("text-toolbar");
const quickTextInput = $("quick-text-input");
const quickTextStart = $("quick-text-start");
const textDialog = $("text-dialog");
const dialogTextInput = $("dialog-text-input");
const dialogTextStart = $("dialog-text-start");

if (window.lucide) window.lucide.createIcons();

function setStatus(message, visible = true) {
  statusText.textContent = message;
  readerStatus.hidden = !visible;
}

function setProgress(percent, message, fileName = state.fileName) {
  const normalized = Math.max(0, Math.min(100, Math.round(percent)));
  statusText.textContent = message;
  statusPercent.textContent = `${normalized}%`;
  statusProgressFill.style.width = `${normalized}%`;
  statusProgressTrack.setAttribute("aria-valuenow", String(normalized));
  if (fileName) statusFile.textContent = fileName;
  readerStatus.hidden = false;
}

function setFileState(label, type = "idle") {
  const element = $("file-state");
  element.textContent = label;
  element.dataset.state = type;
}

function isHan(char) {
  return /\p{Script=Han}/u.test(char);
}

function countCharacters(value) {
  return Array.from(value).filter((char) => !/\s/u.test(char)).length;
}

function countHanCharacters(value) {
  return Array.from(value).filter(isHan).length;
}

async function loadPinyin() {
  if (state.pinyin) return state.pinyin;
  try {
    const module = await import("https://cdn.jsdelivr.net/npm/pinyin-pro@3.26.0/+esm");
    state.pinyin = module.pinyin;
  } catch (error) {
    console.warn("拼音库加载失败，将使用内置常用字表", error);
    state.pinyin = (value) => FALLBACK_PINYIN[value] || value;
  }
  return state.pinyin;
}

const FALLBACK_PINYIN = {
  我: "wǒ", 你: "nǐ", 他: "tā", 她: "tā", 它: "tā", 是: "shì", 的: "de", 了: "le", 在: "zài", 有: "yǒu", 人: "rén", 一: "yī", 不: "bù", 这: "zhè", 那: "nà", 中: "zhōng", 国: "guó", 文: "wén", 字: "zì", 读: "dú", 书: "shū", 学: "xué", 生: "shēng", 老: "lǎo", 师: "shī", 好: "hǎo", 大: "dà", 小: "xiǎo", 天: "tiān", 地: "dì", 心: "xīn", 声: "shēng", 音: "yīn", 看: "kàn", 点: "diǎn", 说: "shuō", 明: "míng", 亮: "liàng", 语: "yǔ", 言: "yán", 拼: "pīn", 音: "yīn", 练: "liàn", 习: "xí", 开: "kāi", 关: "guān", 眼: "yǎn", 前: "qián", 后: "hòu", 也: "yě", 会: "huì", 来: "lái", 去: "qù", 和: "hé", 与: "yǔ", 很: "hěn", 多: "duō", 这: "zhè", 个: "gè", 什: "shén", 么: "me", 还: "hái", 可: "kě", 以: "yǐ", 就: "jiù", 把: "bǎ", 这: "zhè", 里: "lǐ", 面: "miàn"
};

function formatPinyin(char) {
  if (!isHan(char)) return char === " " ? "空格" : "非汉字";
  if (!state.pinyin) return FALLBACK_PINYIN[char] || "加载中";
  try {
    const result = state.pinyin(char, { toneType: "symbol", type: "array" });
    return Array.isArray(result) ? result[0] : result;
  } catch {
    return FALLBACK_PINYIN[char] || char;
  }
}

function bytesToSize(bytes) {
  if (!bytes) return "0 KB";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function updateDocumentCard(file) {
  const card = $("document-card");
  const isEmpty = !file;
  card.classList.toggle("is-empty", isEmpty);
  $("document-name").textContent = file ? file.name : "等待开始阅读";
  $("document-meta").textContent = file
    ? state.pdf?.numPages ? `${bytesToSize(file.size)} · ${state.pdf.numPages} 页` : `${bytesToSize(file.size)} · 正在读取…`
    : "支持 PDF 或粘贴文本";
  setFileState(file ? "已打开" : "未打开", file ? "ready" : "idle");
  $("clear-document").hidden = isEmpty;
}

function updateTextDocumentCard() {
  const count = countCharacters(state.text);
  $("document-card").classList.remove("is-empty");
  $("document-name").textContent = "粘贴的中文文本";
  $("document-meta").textContent = `${count} 字 · 可随时编辑`;
  setFileState("已打开", "ready");
  $("clear-document").hidden = false;
}

function setReaderMode(mode) {
  state.mode = mode;
  pdfToolbar.hidden = mode !== "pdf";
  textToolbar.hidden = mode !== "text";
  readerStage.classList.toggle("is-text-reader", mode === "text");
  if (mode === "text") readerStatus.hidden = true;
}

function getFitScale(firstPage) {
  const viewport = firstPage.getViewport({ scale: 1 });
  const available = Math.max(280, readerStage.clientWidth - 82);
  return Math.min(1.65, Math.max(.55, available / viewport.width));
}

async function disposeCurrentPdf() {
  const currentPdf = state.pdf;
  state.pdf = null;
  if (!currentPdf) return;
  try {
    await currentPdf.destroy();
  } catch (error) {
    console.warn("释放旧 PDF 资源失败", error);
  }
}

function readFileWithProgress(file) {
  return new Promise((resolve, reject) => {
    const fileReader = new FileReader();
    fileReader.onprogress = (event) => {
      if (event.lengthComputable) {
        setProgress((event.loaded / event.total) * 58, "正在读取文件…", file.name);
      }
    };
    fileReader.onload = () => {
      setProgress(62, "文件已读取，正在解析 PDF…", file.name);
      resolve(fileReader.result);
    };
    fileReader.onerror = () => reject(fileReader.error || new Error("文件读取失败"));
    fileReader.onabort = () => reject(new Error("文件读取已取消"));
    fileReader.readAsArrayBuffer(file);
  });
}

async function openFile(file) {
  if (!file || file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    footerStatus.textContent = "请选择 PDF 文件";
    setFileState("格式错误", "error");
    return;
  }
  await disposeCurrentPdf();
  setReaderMode("pdf");
  state.text = "";
  state.fileName = file.name;
  updateDocumentCard(file);
  setFileState("读取中", "loading");
  footerStatus.textContent = "正在打开…";
  emptyState.hidden = true;
  reader.hidden = false;
  setProgress(3, "正在准备读取…", file.name);
  pages.replaceChildren();
  state.pageViews = [];
  state.selectedSpan = null;
  hidePopover();
  $("view-title").textContent = file.name;
  try {
    const buffer = await readFileWithProgress(file);
    setProgress(70, "正在解析 PDF…", file.name);
    state.pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    pageCount.textContent = state.pdf.numPages;
    pageInput.max = state.pdf.numPages;
    const firstPage = await state.pdf.getPage(1);
    state.baseScale = getFitScale(firstPage);
    state.scale = state.baseScale;
    updateZoomLabel();
    updateDocumentCard(file);
    await renderAllPages();
    setProgress(100, "已打开", file.name);
    setFileState("已打开", "ready");
    footerStatus.textContent = `${state.pdf.numPages} 页 · 点击文字查看拼音`;
    window.setTimeout(() => {
      if (state.pdf) setStatus("", false);
    }, 850);
  } catch (error) {
    console.error(error);
    await disposeCurrentPdf();
    emptyState.hidden = false;
    reader.hidden = true;
    setFileState("打开失败", "error");
    $("document-meta").textContent = `${bytesToSize(file.size)} · 无法读取`;
    footerStatus.textContent = "打开失败 · 请重新选择 PDF";
    alert("这个 PDF 无法读取，请确认文件没有损坏或加密。");
  }
}

function renderText() {
  const sheet = document.createElement("article");
  sheet.className = "text-sheet";
  sheet.style.setProperty("--text-font-size", `${state.textFontSize}px`);

  const content = document.createElement("div");
  content.className = "text-reading-content";
  content.setAttribute("aria-label", "可点击查看拼音的中文文本");
  const fragment = document.createDocumentFragment();

  for (const char of Array.from(state.text.replace(/\r\n?/g, "\n"))) {
    if (char === "\n") {
      fragment.append(document.createElement("br"));
      continue;
    }
    const span = document.createElement("span");
    span.className = "text-char";
    span.dataset.char = char;
    span.textContent = char;
    fragment.append(span);
  }

  content.append(fragment);
  sheet.append(content);
  pages.replaceChildren(sheet);
  $("text-size-value").textContent = `${state.textFontSize}px`;
}

async function startTextReading(value) {
  const text = value.trim();
  if (!text) return;

  await disposeCurrentPdf();
  state.fileName = "";
  state.text = text;
  state.pageViews = [];
  state.selectedSpan = null;
  fileInput.value = "";
  hidePopover();
  setReaderMode("text");
  emptyState.hidden = true;
  reader.hidden = false;
  renderText();
  updateTextDocumentCard();

  const hanCount = countHanCharacters(text);
  $("text-reader-count").textContent = `${hanCount} 个汉字`;
  $("view-title").textContent = "文本阅读";
  footerStatus.textContent = `${hanCount} 个汉字 · 点击文字查看拼音`;
  readerStage.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

function updateTextInputState(input, countElement, button) {
  const count = countCharacters(input.value);
  countElement.textContent = `${count} 字`;
  button.disabled = count === 0;
}

function openTextDialog() {
  dialogTextInput.value = state.mode === "text" ? state.text : quickTextInput.value;
  updateTextInputState(dialogTextInput, $("dialog-text-count"), dialogTextStart);
  textDialog.showModal();
  window.requestAnimationFrame(() => dialogTextInput.focus());
}

function changeTextSize(delta) {
  state.textFontSize = Math.min(40, Math.max(18, state.textFontSize + delta));
  const sheet = pages.querySelector(".text-sheet");
  if (sheet) sheet.style.setProperty("--text-font-size", `${state.textFontSize}px`);
  $("text-size-value").textContent = `${state.textFontSize}px`;
}

async function renderAllPages() {
  if (!state.pdf) return;
  state.isRendering = true;
  setProgress(74, "正在生成页面…", state.fileName);
  pages.replaceChildren();
  state.pageViews = [];
  for (let pageNumber = 1; pageNumber <= state.pdf.numPages; pageNumber += 1) {
    setProgress(74 + (pageNumber / state.pdf.numPages) * 25, `正在打开第 ${pageNumber} / ${state.pdf.numPages} 页…`, state.fileName);
    const pageView = await renderPage(pageNumber);
    state.pageViews.push(pageView);
    pages.append(pageView.shell);
  }
  state.isRendering = false;
  setStatus("", false);
  updatePageFromScroll();
}

async function renderPage(pageNumber) {
  const page = await state.pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: state.scale });
  const outputScale = window.devicePixelRatio || 1;
  const shell = document.createElement("div");
  shell.className = "page-shell";
  shell.dataset.page = pageNumber;
  shell.style.width = `${viewport.width}px`;
  shell.style.height = `${viewport.height}px`;

  const canvas = document.createElement("canvas");
  canvas.className = "page-canvas";
  canvas.width = Math.floor(viewport.width * outputScale);
  canvas.height = Math.floor(viewport.height * outputScale);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  shell.append(canvas);

  const context = canvas.getContext("2d", { alpha: false });
  await page.render({ canvasContext: context, viewport, transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null }).promise;

  const overlay = document.createElement("div");
  overlay.className = "page-overlay";
  const content = await page.getTextContent();
  addCharacterSpans(overlay, content, viewport);
  shell.append(overlay);

  const pageNumberLabel = document.createElement("span");
  pageNumberLabel.className = "page-number";
  pageNumberLabel.textContent = `PAGE ${pageNumber}`;
  shell.append(pageNumberLabel);
  return { shell, pageNumber };
}

function addCharacterSpans(overlay, textContent, viewport) {
  for (const item of textContent.items) {
    if (!item.str) continue;
    const transform = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const angle = Math.atan2(transform[1], transform[0]);
    const fontHeight = Math.max(8, Math.hypot(transform[2], transform[3]));
    const itemWidth = Math.max(fontHeight * .45, Math.abs(item.width * viewport.scale));
    const charWidth = itemWidth / Math.max(item.str.length, 1);
    const baselineX = transform[4];
    const baselineY = transform[5];
    [...item.str].forEach((char, index) => {
      const span = document.createElement("span");
      span.className = "char-span";
      span.dataset.char = char;
      span.textContent = char;
      span.style.left = `${baselineX + charWidth * index}px`;
      span.style.top = `${baselineY - fontHeight}px`;
      span.style.width = `${Math.max(charWidth + .8, 7)}px`;
      span.style.height = `${fontHeight * 1.18}px`;
      span.style.fontSize = `${fontHeight}px`;
      if (Math.abs(angle) > .01) span.style.transform = `rotate(${angle}rad)`;
      overlay.append(span);
    });
  }
}

function updateZoomLabel() {
  zoomValue.textContent = `${Math.round((state.scale / state.baseScale) * 100)}%`;
}

async function changeZoom(delta) {
  if (!state.pdf || state.isRendering) return;
  const next = Math.min(2.2, Math.max(.45, state.scale + delta));
  if (Math.abs(next - state.scale) < .01) return;
  state.scale = next;
  updateZoomLabel();
  const currentPage = Number(pageInput.value) || 1;
  await renderAllPages();
  scrollToPage(currentPage, false);
}

function scrollToPage(pageNumber, smooth = true) {
  const target = state.pageViews[pageNumber - 1]?.shell;
  if (!target) return;
  readerStage.scrollTo({ top: Math.max(0, target.offsetTop - 18), behavior: smooth ? "smooth" : "auto" });
  pageInput.value = pageNumber;
  state.pageViews.forEach((view) => view.shell.classList.toggle("is-active", view.pageNumber === pageNumber));
}

function updatePageFromScroll() {
  if (!state.pageViews.length) return;
  const stageTop = readerStage.getBoundingClientRect().top;
  let nearest = state.pageViews[0];
  let nearestDistance = Infinity;
  state.pageViews.forEach((view) => {
    const distance = Math.abs(view.shell.getBoundingClientRect().top - stageTop - 18);
    if (distance < nearestDistance) { nearestDistance = distance; nearest = view; }
  });
  pageInput.value = nearest.pageNumber;
  state.pageViews.forEach((view) => view.shell.classList.toggle("is-active", view === nearest));
}

function showPopover(span) {
  const char = span.dataset.char;
  $("popover-char").textContent = char === " " ? "·" : char;
  $("popover-pinyin").textContent = formatPinyin(char);
  $("popover-foot").textContent = isHan(char) ? "点击其他文字继续阅读" : "这是标点或拉丁字符";
  popover.hidden = false;
  const stageRect = readerStage.getBoundingClientRect();
  const rect = span.getBoundingClientRect();
  const popoverWidth = 165;
  const left = Math.min(Math.max(readerStage.scrollLeft + 12, rect.left - stageRect.left + readerStage.scrollLeft - 15), readerStage.scrollLeft + readerStage.clientWidth - popoverWidth - 12);
  const top = Math.max(readerStage.scrollTop + 12, rect.top - stageRect.top + readerStage.scrollTop - 118);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  if (state.selectedSpan) state.selectedSpan.classList.remove("is-selected");
  state.selectedSpan = span;
  span.classList.add("is-selected");
  loadPinyin().then(() => {
    if (state.selectedSpan === span) $("popover-pinyin").textContent = formatPinyin(char);
  });
}

function hidePopover() {
  popover.hidden = true;
  if (state.selectedSpan) state.selectedSpan.classList.remove("is-selected");
  state.selectedSpan = null;
}

fileInput.addEventListener("change", (event) => openFile(event.target.files[0]));
dropzone.addEventListener("dragover", (event) => { event.preventDefault(); dropzone.classList.add("is-dragover"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
dropzone.addEventListener("drop", (event) => { event.preventDefault(); dropzone.classList.remove("is-dragover"); openFile(event.dataTransfer.files[0]); });
$("clear-document").addEventListener("click", () => {
  void disposeCurrentPdf();
  fileInput.value = "";
  state.mode = null;
  state.text = "";
  state.fileName = "";
  state.pageViews = [];
  pages.replaceChildren();
  updateDocumentCard(null);
  hidePopover();
  readerStatus.hidden = true;
  emptyState.hidden = false;
  reader.hidden = true;
  footerStatus.textContent = "准备就绪";
  $("view-title").textContent = "你的中文阅读桌面";
});
quickTextInput.addEventListener("input", () => updateTextInputState(quickTextInput, $("quick-text-count"), quickTextStart));
quickTextStart.addEventListener("click", () => { void startTextReading(quickTextInput.value); });
$("open-text-dialog").addEventListener("click", openTextDialog);
$("edit-text").addEventListener("click", openTextDialog);
$("close-text-dialog").addEventListener("click", () => textDialog.close());
dialogTextInput.addEventListener("input", () => updateTextInputState(dialogTextInput, $("dialog-text-count"), dialogTextStart));
$("text-dialog-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!dialogTextInput.value.trim()) return;
  await startTextReading(dialogTextInput.value);
  quickTextInput.value = dialogTextInput.value;
  updateTextInputState(quickTextInput, $("quick-text-count"), quickTextStart);
  textDialog.close();
});
$("text-size-down").addEventListener("click", () => changeTextSize(-2));
$("text-size-up").addEventListener("click", () => changeTextSize(2));
$("prev-page").addEventListener("click", () => scrollToPage(Math.max(1, (Number(pageInput.value) || 1) - 1)));
$("next-page").addEventListener("click", () => scrollToPage(Math.min(state.pdf?.numPages || 1, (Number(pageInput.value) || 1) + 1)));
pageInput.addEventListener("change", () => scrollToPage(Math.min(state.pdf?.numPages || 1, Math.max(1, Number(pageInput.value) || 1))));
$("zoom-out").addEventListener("click", () => changeZoom(-.12));
$("zoom-in").addEventListener("click", () => changeZoom(.12));
$("fit-width").addEventListener("click", async () => {
  if (!state.pdf || state.isRendering) return;
  const firstPage = await state.pdf.getPage(1);
  state.scale = getFitScale(firstPage);
  updateZoomLabel();
  const currentPage = Number(pageInput.value) || 1;
  await renderAllPages();
  scrollToPage(currentPage, false);
});
readerStage.addEventListener("click", (event) => {
  const span = event.target.closest(".char-span, .text-char");
  if (span) showPopover(span);
  else if (!event.target.closest(".pinyin-popover")) hidePopover();
});
readerStage.addEventListener("scroll", () => {
  if (state.mode === "pdf") updatePageFromScroll();
}, { passive: true });
$("theme-toggle").addEventListener("click", () => {
  readerStage.classList.toggle("is-warm");
  const icon = $("theme-toggle").querySelector("svg");
  if (icon) icon.outerHTML = `<i data-lucide="${readerStage.classList.contains("is-warm") ? "moon" : "sun-medium"}"></i>`;
  if (window.lucide) window.lucide.createIcons();
});
window.addEventListener("resize", () => {
  if (state.mode !== "pdf" || !state.pdf || state.isRendering) return;
  clearTimeout(window.__resizeTimer);
  window.__resizeTimer = setTimeout(async () => {
    const firstPage = await state.pdf.getPage(1);
    const oldWidth = state.pageViews[0]?.shell.clientWidth || 0;
    const fitWidth = getFitScale(firstPage);
    if (Math.abs(oldWidth - firstPage.getViewport({ scale: fitWidth }).width) > 24) {
      state.scale = fitWidth;
      state.baseScale = fitWidth;
      updateZoomLabel();
      await renderAllPages();
    }
  }, 180);
});
