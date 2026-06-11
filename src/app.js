(function () {
  "use strict";

  const PRINTABLE_PAGE_WIDTH_PX = 720;

  const state = {
    files: new Map(),
    records: [],
    filteredRecords: [],
    currentRecord: null,
    currentRawText: "",
    showRaw: false,
    selectedPath: "",
  };

  const els = {
    appShell: document.getElementById("appShell"),
    folderInput: document.getElementById("folderInput"),
    resetButton: document.getElementById("resetButton"),
    supportNotice: document.getElementById("supportNotice"),
    folderName: document.getElementById("folderName"),
    xmlCount: document.getElementById("xmlCount"),
    csvCount: document.getElementById("csvCount"),
    searchInput: document.getElementById("searchInput"),
    fileTree: document.getElementById("fileTree"),
    groupTemplate: document.getElementById("groupTemplate"),
    readerToolbar: document.getElementById("readerToolbar"),
    currentKind: document.getElementById("currentKind"),
    currentTitle: document.getElementById("currentTitle"),
    currentPath: document.getElementById("currentPath"),
    printButton: document.getElementById("printButton"),
    openRawButton: document.getElementById("openRawButton"),
    downloadButton: document.getElementById("downloadButton"),
    messageArea: document.getElementById("messageArea"),
    readerPane: document.getElementById("readerPane"),
  };

  init();

  function init() {
    if (!("webkitdirectory" in els.folderInput)) {
      els.supportNotice.hidden = false;
    }

    els.folderInput.addEventListener("change", handleFolderSelect);
    els.resetButton.addEventListener("click", resetApp);
    els.searchInput.addEventListener("input", applySearch);
    els.printButton.addEventListener("click", printCurrentView);
    els.openRawButton.addEventListener("click", toggleRawView);
    els.downloadButton.addEventListener("click", downloadCurrentFile);
    window.addEventListener("beforeprint", preparePrintLayout);
    window.addEventListener("afterprint", resetPrintLayout);
  }

  async function handleFolderSelect(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    resetState(false);
    indexFiles(files);
    await buildRecords();
    updateStats(files);
    applySearch();

    if (state.filteredRecords.length) {
      await openRecord(state.filteredRecords[0]);
    } else {
      showEmpty("このフォルダ内に表示できる通知書または表ファイルが見つかりませんでした。");
    }
  }

  function resetApp() {
    resetState(true);
    showEmpty("e-Gov通知フォルダを開いてください。", "通知書と添付の表ファイルを自動で一覧にします。");
  }

  function resetState(clearInput) {
    state.files.clear();
    state.records = [];
    state.filteredRecords = [];
    state.currentRecord = null;
    state.currentRawText = "";
    state.showRaw = false;
    state.selectedPath = "";

    if (clearInput) els.folderInput.value = "";
    els.resetButton.disabled = true;
    els.searchInput.value = "";
    els.searchInput.disabled = true;
    els.readerToolbar.hidden = true;
    els.appShell.classList.add("is-empty");
    els.messageArea.replaceChildren();
    els.folderName.textContent = "未選択";
    els.xmlCount.textContent = "0";
    els.csvCount.textContent = "0";
  }

  function indexFiles(files) {
    for (const file of files) {
      const path = normalizePath(file.webkitRelativePath || file.name);
      state.files.set(path, file);
    }
  }

  async function buildRecords() {
    const displayFiles = Array.from(state.files.entries())
      .filter(([path]) => /\.(xml|csv)$/i.test(path))
      .sort(([a], [b]) => comparePath(a, b));

    const records = [];
    for (const [path, file] of displayFiles) {
      const ext = getExtension(path);
      const record = {
        path,
        file,
        ext,
        group: getGroupName(path),
        title: file.name,
        subtitle: formatBytes(file.size),
        searchable: path.toLowerCase(),
      };

      if (ext === "xml") {
        await enrichXmlRecord(record);
      }

      records.push(record);
    }

    state.records = records;
  }

  async function enrichXmlRecord(record) {
    try {
      const text = await readTextFile(record.file, "xml");
      const parsed = parseXml(text);
      const root = parsed.documentElement;
      const title = findFirstText(root, ["TITLE", "title", "APPTITLE"]);
      const docNo = findFirstText(root, ["DOCNO", "docNo"]);
      const stylesheet = getStylesheetHref(text);

      record.title = title || stripExtension(record.file.name);
      record.subtitle = [docNo, stylesheet ? "読みやすい表示に対応" : "元ファイル表示"]
        .filter(Boolean)
        .join(" / ");
      record.stylesheet = stylesheet;
      record.searchable = [record.path, record.title, record.subtitle].join(" ").toLowerCase();
    } catch (error) {
      record.title = stripExtension(record.file.name);
      record.subtitle = `元ファイル表示 / ${formatBytes(record.file.size)}`;
      record.searchable = [record.path, record.title, record.subtitle].join(" ").toLowerCase();
    }
  }

  function updateStats(files) {
    const firstPath = normalizePath(files[0].webkitRelativePath || files[0].name);
    const rootName = firstPath.includes("/") ? firstPath.split("/")[0] : "開いています";
    els.folderName.textContent = rootName;
    els.xmlCount.textContent = countByExt("xml");
    els.csvCount.textContent = countByExt("csv");
    els.resetButton.disabled = false;
    els.searchInput.disabled = false;
    els.appShell.classList.remove("is-empty");
  }

  function countByExt(ext) {
    return Array.from(state.files.keys()).filter((path) => getExtension(path) === ext).length.toString();
  }

  function applySearch() {
    const query = els.searchInput.value.trim().toLowerCase();
    state.filteredRecords = query
      ? state.records.filter((record) => record.searchable.includes(query))
      : state.records.slice();
    renderTree();
  }

  function renderTree() {
    els.fileTree.classList.remove("empty-state");
    els.fileTree.replaceChildren();

    if (!state.filteredRecords.length) {
      els.fileTree.classList.add("empty-state");
      const p = document.createElement("p");
      p.textContent = "条件に一致する通知がありません。";
      els.fileTree.append(p);
      return;
    }

    const groups = groupRecords(state.filteredRecords);
    for (const [groupName, records] of groups) {
      const node = els.groupTemplate.content.cloneNode(true);
      node.querySelector("h3").textContent = groupName;
      const list = node.querySelector(".file-list");

      for (const record of records) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "file-item";
        button.dataset.path = record.path;
        if (record.path === state.selectedPath) button.classList.add("active");

        const title = document.createElement("span");
        title.className = "file-title";
        title.textContent = record.title;

        const meta = document.createElement("span");
        meta.className = "file-meta";
        meta.textContent = `${record.ext === "xml" ? "通知書" : "表ファイル"} / ${record.subtitle}`;

        button.append(title, meta);
        button.addEventListener("click", () => openRecord(record));
        list.append(button);
      }

      els.fileTree.append(node);
    }
  }

  async function openRecord(record) {
    state.currentRecord = record;
    state.selectedPath = record.path;
    state.showRaw = false;
    els.readerToolbar.hidden = false;
    els.currentKind.textContent = record.ext === "xml" ? "通知書" : "表ファイル";
    els.currentTitle.textContent = record.title;
    els.currentPath.textContent = record.path;
    els.openRawButton.textContent = "元ファイルの中身を見る";
    els.messageArea.replaceChildren();
    renderTree();

    try {
      state.currentRawText = await readTextFile(record.file, record.ext);
      if (record.ext === "xml") {
        await renderXml(record, state.currentRawText);
      } else if (record.ext === "csv") {
        renderCsv(record, state.currentRawText);
      }
    } catch (error) {
      showError(`ファイルを開けませんでした: ${error.message}`);
      renderRaw(state.currentRawText || "");
    }
  }

  async function renderXml(record, xmlText) {
    els.readerPane.className = "reader-pane";
    const stylesheetHref = getStylesheetHref(xmlText);

    if (!stylesheetHref) {
      showWarning("この通知書は通常表示に対応していません。元ファイルの内容を表示します。");
      renderXmlFallback(xmlText);
      return;
    }

    const xslPath = resolveRelativePath(record.path, stylesheetHref);
    const xslFile = state.files.get(xslPath);
    if (!xslFile) {
      showWarning(`表示に必要な同梱ファイルが見つかりません: ${stylesheetHref}`);
      renderXmlFallback(xmlText);
      return;
    }

    try {
      const xslText = await readTextFile(xslFile, "xml");
      const xmlDoc = parseXml(xmlText);
      const xslDoc = parseXml(xslText);
      const processor = new XSLTProcessor();
      processor.importStylesheet(xslDoc);
      const transformedContent = buildTransformedContent(processor, xmlDoc);

      const wrapper = document.createElement("div");
      wrapper.className = "transformed-document";
      const shadow = wrapper.attachShadow({ mode: "open" });
      shadow.append(createXslIsolationStyle(), transformedContent);
      sanitizeTransformedContent(shadow, record.path);
      els.readerPane.replaceChildren(wrapper);
    } catch (error) {
      showError(`通知書の表示に失敗しました: ${error.message}`);
      renderXmlFallback(xmlText);
    }
  }

  function buildTransformedContent(processor, xmlDoc) {
    const content = document.createDocumentFragment();
    const transformedDoc = processor.transformToDocument(xmlDoc);

    if (transformedDoc && transformedDoc.documentElement) {
      appendDocumentStyles(content, transformedDoc);
      const body = findHtmlBody(transformedDoc);
      const sourceNodes = body ? body.childNodes : [transformedDoc.documentElement];
      appendImportedNodes(content, sourceNodes);
    }

    if (content.childNodes.length) return content;

    const fallbackFragment = processor.transformToFragment(xmlDoc, document);
    if (fallbackFragment && fallbackFragment.childNodes.length) return fallbackFragment;

    throw new Error("表示結果が空でした。");
  }

  function appendDocumentStyles(target, doc) {
    const head = doc.head || doc.getElementsByTagName("head")[0];
    if (!head) return;
    const styleNodes = Array.from(head.querySelectorAll("style, link[rel='stylesheet']"));
    appendImportedNodes(target, styleNodes);
  }

  function findHtmlBody(doc) {
    return doc.body || doc.getElementsByTagName("body")[0] || doc.getElementsByTagNameNS("*", "body")[0];
  }

  function appendImportedNodes(target, nodes) {
    Array.from(nodes).forEach((node) => {
      target.append(document.importNode(node, true));
    });
  }


  function createXslIsolationStyle() {
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        display: block;
        color: #111;
        background: white;
        font-family: "Hiragino Sans", "Yu Gothic", "YuGothic", sans-serif;
        font-size: 12px;
        line-height: 1.45;
        overflow: auto;
      }
      *, *::before, *::after { box-sizing: border-box; }
      body { margin: 0; }
      table { border-collapse: collapse; }
      a { color: #17483e; }
      img, table { max-width: none; }
      @media print {
        :host {
          overflow: visible;
          font-size: 10.5pt;
        }
      }
    `;
    return style;
  }

  function renderCsv(record, csvText) {
    els.readerPane.className = "reader-pane";
    const rows = parseCsv(csvText);
    const wrapper = document.createElement("div");

    if (!rows.length) {
      wrapper.className = "empty-state";
      wrapper.textContent = "この表ファイルには表示できる行がありません。";
      els.readerPane.replaceChildren(wrapper);
      return;
    }

    const notice = document.createElement("p");
    notice.className = "hint";
    notice.textContent = `${rows.length}行を読み込みました。大きな表ファイルは先頭200行まで表示します。`;

    const preview = document.createElement("div");
    preview.className = "csv-preview";
    const table = document.createElement("table");
    const maxRows = Math.min(rows.length, 200);

    for (let rowIndex = 0; rowIndex < maxRows; rowIndex += 1) {
      const tr = document.createElement("tr");
      const row = rows[rowIndex];
      for (const cell of row) {
        const cellElement = rowIndex === 0 ? document.createElement("th") : document.createElement("td");
        cellElement.textContent = cell;
        tr.append(cellElement);
      }
      table.append(tr);
    }

    preview.append(table);
    wrapper.append(notice, preview);
    els.readerPane.replaceChildren(wrapper);
  }

  function toggleRawView() {
    if (!state.currentRecord) return;
    state.showRaw = !state.showRaw;
    els.openRawButton.textContent = state.showRaw ? "読みやすい表示に戻る" : "元ファイルの中身を見る";

    if (state.showRaw) {
      renderRaw(state.currentRawText);
      return;
    }

    if (state.currentRecord.ext === "xml") {
      renderXml(state.currentRecord, state.currentRawText);
    } else {
      renderCsv(state.currentRecord, state.currentRawText);
    }
  }

  function printCurrentView() {
    if (!state.currentRecord) return;
    preparePrintLayout();
    window.print();
  }

  function preparePrintLayout() {
    const contentWidth = getPrintableContentWidth();
    const scale = contentWidth > PRINTABLE_PAGE_WIDTH_PX ? PRINTABLE_PAGE_WIDTH_PX / contentWidth : 1;
    document.documentElement.style.setProperty("--print-scale", scale.toFixed(3));
    document.documentElement.style.setProperty(
      "--print-content-width",
      contentWidth > PRINTABLE_PAGE_WIDTH_PX ? `${contentWidth}px` : "auto"
    );
  }

  function resetPrintLayout() {
    document.documentElement.style.removeProperty("--print-scale");
    document.documentElement.style.removeProperty("--print-content-width");
  }

  function getPrintableContentWidth() {
    const target = els.readerPane.querySelector(".transformed-document, .csv-preview, .raw-view, .xml-fallback") || els.readerPane;
    const widths = [target.scrollWidth, target.getBoundingClientRect().width];
    collectElementWidths(target, widths);

    if (target.shadowRoot) {
      collectElementWidths(target.shadowRoot, widths);
    }

    return Math.ceil(Math.max(...widths.filter((width) => Number.isFinite(width) && width > 0), 1));
  }

  function collectElementWidths(root, widths) {
    const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
    elements.forEach((element) => {
      if (!(element instanceof Element)) return;
      const rect = element.getBoundingClientRect();
      widths.push(element.scrollWidth, rect.width);
    });
  }

  function downloadCurrentFile() {
    if (!state.currentRecord) return;
    const url = URL.createObjectURL(state.currentRecord.file);
    const a = document.createElement("a");
    a.href = url;
    a.download = state.currentRecord.file.name;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function renderRaw(text) {
    els.readerPane.className = "reader-pane";
    const pre = document.createElement("pre");
    pre.className = "raw-view";
    pre.textContent = text;
    els.readerPane.replaceChildren(pre);
  }

  function renderXmlFallback(xmlText) {
    const summary = buildXmlSummary(xmlText);
    const pre = document.createElement("pre");
    pre.className = "xml-fallback";
    pre.textContent = prettyXml(xmlText);

    const container = document.createElement("div");
    if (summary) container.append(summary);
    container.append(pre);
    els.readerPane.replaceChildren(container);
  }

  function buildXmlSummary(xmlText) {
    try {
      const xml = parseXml(xmlText);
      const root = xml.documentElement;
      const rows = [];
      if (root) rows.push(["ルート", root.nodeName]);
      for (const name of ["TITLE", "DOCNO", "DATE", "jigyoshoName", "jigyoshoNum", "jigyoshoSeiriKigo"]) {
        const value = findFirstText(root, [name]);
        if (value) rows.push([name, value]);
      }
      if (!rows.length) return null;

      const list = document.createElement("div");
      list.className = "summary-list";
      for (const [key, value] of rows) {
        const row = document.createElement("div");
        row.className = "summary-row";
        const keyEl = document.createElement("span");
        keyEl.className = "summary-key";
        keyEl.textContent = key;
        const valueEl = document.createElement("span");
        valueEl.className = "summary-value";
        valueEl.textContent = value;
        row.append(keyEl, valueEl);
        list.append(row);
      }
      return list;
    } catch (error) {
      return null;
    }
  }

  function sanitizeTransformedContent(wrapper, currentPath) {
    wrapper.querySelectorAll("a[href]").forEach((anchor) => {
      const href = anchor.getAttribute("href") || "";
      anchor.setAttribute("rel", "noopener noreferrer");

      if (/^(https?:|mailto:|tel:|#)/i.test(href)) {
        anchor.setAttribute("target", "_blank");
        return;
      }

      const resolvedPath = resolveRelativePath(currentPath, href);
      if (state.files.has(resolvedPath)) {
        anchor.href = "#";
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          const linkedRecord = state.records.find((record) => record.path === resolvedPath);
          if (linkedRecord) {
            openRecord(linkedRecord);
          } else {
            downloadFile(state.files.get(resolvedPath));
          }
        });
      }
    });
  }

  function downloadFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function showWarning(text) {
    showMessage(text, "warning");
  }

  function showError(text) {
    showMessage(text, "error");
  }

  function showMessage(text, kind) {
    const div = document.createElement("div");
    div.className = `message ${kind}`;
    div.textContent = text;
    els.messageArea.append(div);
  }

  function showEmpty(mainText, subText) {
    els.fileTree.className = "file-tree empty-state";
    els.fileTree.replaceChildren();
    const p = document.createElement("p");
    p.textContent = mainText;
    els.fileTree.append(p);
    if (subText) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = subText;
      els.fileTree.append(hint);
    }

    els.readerPane.className = "reader-pane welcome";
    els.readerPane.innerHTML = "<h2>まず通知フォルダを開いてください</h2><p>e-Govアプリで取得した通知フォルダを選ぶと、通知書と添付ファイルをこの画面で読めます。</p>";
  }


  async function readTextFile(file, kind) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const candidates = [];
    const declaredEncoding = kind === "xml" ? sniffXmlEncoding(bytes) : "";

    if (declaredEncoding) candidates.push(declaredEncoding);
    candidates.push("utf-8");
    if (kind === "csv") candidates.push("shift_jis", "windows-31j");
    else candidates.push("shift_jis");

    for (const encoding of unique(candidates.map(normalizeEncoding).filter(Boolean))) {
      try {
        const fatal = encoding === "utf-8";
        return stripBom(new TextDecoder(encoding, { fatal }).decode(bytes));
      } catch (error) {
        // 次の候補エンコーディングを試します。
      }
    }

    return stripBom(new TextDecoder().decode(bytes));
  }

  function sniffXmlEncoding(bytes) {
    const prefix = Array.from(bytes.slice(0, 256), (byte) => String.fromCharCode(byte)).join("");
    const match = prefix.match(/encoding\s*=\s*(["'])(.*?)\1/i);
    return match ? match[2] : "";
  }

  function normalizeEncoding(encoding) {
    const normalized = String(encoding || "").trim().toLowerCase().replace(/_/g, "-");
    if (!normalized) return "";
    if (["shift-jis", "sjis", "ms-kanji", "cp932", "windows-31j"].includes(normalized)) return "shift_jis";
    if (["utf8", "utf-8"].includes(normalized)) return "utf-8";
    return normalized;
  }

  function unique(values) {
    return Array.from(new Set(values));
  }

  function parseXml(text) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(stripBom(text), "application/xml");
    const parserError = doc.querySelector("parsererror");
    if (parserError) {
      throw new Error(parserError.textContent.trim().replace(/\s+/g, " ").slice(0, 240));
    }
    return doc;
  }

  function getStylesheetHref(xmlText) {
    const match = xmlText.match(/<\?xml-stylesheet\s+([^?]+)\?>/i);
    if (!match) return "";
    const attrs = match[1];
    const hrefMatch = attrs.match(/href\s*=\s*(["'])(.*?)\1/i);
    return hrefMatch ? decodeXmlEntities(hrefMatch[2].trim()) : "";
  }

  function findFirstText(root, names) {
    if (!root) return "";
    for (const name of names) {
      const node = root.getElementsByTagName(name)[0];
      const text = node && node.textContent ? node.textContent.trim() : "";
      if (text) return text.replace(/\s+/g, " ");
    }
    return "";
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    const source = stripBom(text);

    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      const next = source[i + 1];

      if (char === '"') {
        if (inQuotes && next === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        row.push(cell);
        cell = "";
      } else if ((char === "\n" || char === "\r") && !inQuotes) {
        if (char === "\r" && next === "\n") i += 1;
        row.push(cell);
        if (row.some((value) => value !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += char;
      }
    }

    row.push(cell);
    if (row.some((value) => value !== "")) rows.push(row);
    return rows;
  }

  function prettyXml(xmlText) {
    try {
      const xml = parseXml(xmlText);
      const serializer = new XMLSerializer();
      const raw = serializer.serializeToString(xml);
      return raw
        .replace(/></g, ">\n<")
        .split("\n")
        .reduce((lines, line) => {
          let depth = lines.depth;
          const trimmed = line.trim();
          if (/^<\//.test(trimmed)) depth = Math.max(depth - 1, 0);
          lines.output.push(`${"  ".repeat(depth)}${trimmed}`);
          if (/^<[^!?/][^>]*[^/]?>$/.test(trimmed) && !trimmed.includes(`</`)) depth += 1;
          lines.depth = depth;
          return lines;
        }, { depth: 0, output: [] }).output.join("\n");
    } catch (error) {
      return xmlText;
    }
  }

  function decodeXmlEntities(text) {
    const textarea = document.createElement("textarea");
    textarea.innerHTML = text;
    return textarea.value;
  }

  function resolveRelativePath(fromPath, relativePath) {
    const cleanRelative = normalizePath(relativePath).replace(/^\.\//, "");
    if (!cleanRelative || /^(https?:|mailto:|tel:|#)/i.test(cleanRelative)) return cleanRelative;

    const baseParts = normalizePath(fromPath).split("/");
    baseParts.pop();
    for (const part of cleanRelative.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") baseParts.pop();
      else baseParts.push(part);
    }
    return baseParts.join("/");
  }

  function groupRecords(records) {
    const map = new Map();
    for (const record of records) {
      if (!map.has(record.group)) map.set(record.group, []);
      map.get(record.group).push(record);
    }
    return map;
  }

  function getGroupName(path) {
    const parts = normalizePath(path).split("/");
    if (parts.length <= 2) return "ルート";
    return parts.slice(1, -1).join("/") || "ルート";
  }

  function getExtension(path) {
    const match = path.toLowerCase().match(/\.([^.\/]+)$/);
    return match ? match[1] : "";
  }

  function stripExtension(name) {
    return name.replace(/\.[^.]+$/, "");
  }

  function normalizePath(path) {
    return path.replace(/\\/g, "/").replace(/^\/+/, "");
  }

  function stripBom(text) {
    return text.replace(/^\uFEFF/, "");
  }

  function comparePath(a, b) {
    return a.localeCompare(b, "ja", { numeric: true, sensitivity: "base" });
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} bytes`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
})();
