import {versionKey} from "./workbench-storage.js";
import {statuses} from "./parameter-model.js";

const pageParams = new URLSearchParams(window.location.search);
if (pageParams.get("embedded") === "1") {
  document.documentElement.classList.add("embedded-editor");
}
if (pageParams.get("demo") === "1") {
  for (const link of document.querySelectorAll(".top nav a, .top .brand")) {
    const url = new URL(link.href);
    url.searchParams.set("demo", "1");
    link.href = url.href;
  }
}

if (window.location.pathname.startsWith("/prototype/workbench-v2/") && pageParams.get("demo") !== "1") {
  for (const link of document.querySelectorAll(".top nav a")) {
    const url = new URL(link.href);
    if (url.pathname.endsWith("/flow-editor/")) {
      url.pathname += "managed.html";
      link.href = url.href;
    }
  }
}
// The navigation becomes clickable after its links carry the active mode.
document.querySelectorAll(".top nav[inert], .top .brand[inert]").forEach(element => { element.inert = false; });

const icons = {
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  library: '<rect x="4" y="4" width="15" height="16" rx="2"/><path d="M8 4v16m3-11h5m-5 4h5"/>',
  search: '<circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  number: '<text x="12" y="16.6" text-anchor="middle" fill="currentColor" stroke="none" font-size="12" font-weight="750">123</text>',
  choice: '<path d="m3 17 2 2 4-4m-6-6 2 2 4-4m2 2h10m-10 8h10"/>',
  branch: '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9m6 4v2"/>',
  project: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  edit: '<path d="M13 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7m-9 3 1-4 7-7 3 3-7 7-4 1Z"/>',
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  form: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 10v4m3-2h5"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  node: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 12h6m-3-3v6"/>',
  table2: '<path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m-6-12v10a2 2 0 0 0 2 2h4m-6-12h18m0 0v10a2 2 0 0 1-2 2H9"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2.17 2.17 0 0 0-3.82.02L6 21"/>',
  chart: '<path d="M12 16v5m4-7v7m4-11v11M4 11l4-4 4 4 8-8m-12 9v9m-4-6v6"/>',
  minus: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5m-5 0a8 8 0 0 1 13-6l3 3m0 3a8 8 0 0 1-13 6l-3-3"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13m-7 4v5m4-5v5"/>',
};
const icon = (name, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));
const $ = id => document.getElementById(id);
const btn = (action, title, extra = "", glyph = "") => `<button type="button" class="btn ${extra}" data-action="${action}">${glyph ? icon(glyph, 16) : ""}${title}</button>`;
const statusBadge = status => `<span class="status ${status}"><i></i>${statuses[status]}</span>`;
const selected = (value, expected) => value === expected ? " selected" : "";
const checked = value => value ? " checked" : "";
const pairs = entries => Object.entries(entries);
const opt = (items, value) => items.map(([code, label]) =>
  `<option value="${esc(code)}"${selected(String(value ?? ""), String(code))}>${esc(label)}</option>`).join("");

function input(path, value, {type = "text", label, placeholder = "", code = false} = {}) {
  return `<input data-bind="${path}" ${label ? `aria-label="${esc(label)}"` : ""} type="${type}" value="${esc(value)}"
    placeholder="${esc(placeholder)}" ${type === "number" ? 'step="any"' : 'autocomplete="off"'} ${code ? 'class="mono" spellcheck="false"' : ""}>`;
}
function select(path, value, options, label = "") {
  return `<select data-bind="${path}" ${label ? `aria-label="${esc(label)}"` : ""}>${opt(options, value)}</select>`;
}
function labeled(label, control, required = false) {
  return `<label class="field"><span>${label}${required ? ' <em>*</em>' : ''}</span>${control}</label>`;
}
function block(title, body, info = "") {
  return `<section class="definition-block"><div class="block-title"><h3>${title}</h3>${info ? `<span>${info}</span>` : ""}</div>${body}</section>`;
}
function checklist(options, values, target, empty) {
  return options.length ? `<div class="checklist">${options.map(([code, name]) =>
    `<label class="checkbox"><input type="checkbox" data-${target} value="${esc(code)}"${checked(values?.includes(code))}> ${esc(name)}</label>`).join("")}</div>` :
    `<span class="hint">${empty}</span>`;
}

function colorJson(value) {
  const tokens = value.split(/("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)/gi);
  return tokens.map((part, index) => !part ? "" : index % 4 === 1 ? `<span class="${valueForKey(index) ? "json-key" : "json-string"}">${esc(part)}</span>` :
      index % 4 === 3 ? `<span class="json-literal">${esc(part)}</span>` : esc(part)).join("");

  function valueForKey(index) {
    return tokens[index + 1]?.includes(":");
  }
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(filename, rows) {
  const cell = value => {
    let text = String(value ?? "");
    if (/^[\t\r\n]|^\s*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const csv = rows.map(row => row.map(cell).join(",")).join("\r\n");
  download(filename, "\uFEFF" + csv, "text/csv;charset=utf-8");
}

function toggleValue(values, value, on) {
  return on ? [...new Set([...(values || []), value])] : (values || []).filter(item => item !== value);
}

const typeColors = {
  number: ["#6354C7", "#EEEAFC"],
  text: ["#B47B32", "#FBF0DF"],
  choice: ["#4276CD", "#E8F0FF"],
  project: ["#168C78", "#E3F3EE"],
  branch: ["#C05788", "#F9E7F0"],
};
function typeBadge(type, size = 21) {
  const [color, background] = typeColors[type];
  return `<span class="type-badge" style="--type-ink:${color};--type-surface:${background}">${icon(type, size)}</span>`;
}

let radioGroup = 0;
function radioList(options, value, target, empty) {
  const name = "parameter-radio-" + ++radioGroup;
  return options.length ? `<div class="checklist">${options.map(([code, nameLabel]) =>
    `<label class="checkbox"><input type="radio" name="${name}" data-${target} value="${esc(code)}"${checked(String(value ?? "") === String(code))}> ${esc(nameLabel)}</label>`).join("")}</div>` :
    `<span class="hint">${empty}</span>`;
}

export {typeBadge, radioList, icon, esc, $, btn, statusBadge, checked, pairs, opt, input, select, labeled, block, checklist, colorJson, download, downloadCsv, toggleValue};

function moveControls(kind, index, length, label) {
  return `<button type="button" class="icon-button" data-action="move-${kind}" data-index="${index}" data-delta="-1" aria-label="上移${esc(label)}" ${index ? "" : "disabled"}>↑</button>
    <button type="button" class="icon-button" data-action="move-${kind}" data-index="${index}" data-delta="1" aria-label="下移${esc(label)}" ${index + 1 < length ? "" : "disabled"}>↓</button>
    <button type="button" class="icon-button" data-action="remove-${kind}" data-index="${index}" aria-label="删除${esc(label)}">${icon("trash", 15)}</button>`;
}

function jsonPanel(title) {
  return `<div class="code-card"><div class="code-head"><span class="code-title">${title}</span>
    <button id="copy-json" type="button" class="code-copy" aria-label="复制 JSON" title="复制 JSON">${icon("copy", 15)}</button></div><pre><code id="json-preview"></code></pre></div>`;
}

function renderVersionList({items, total, current, noun}) {
  $("library-count").textContent = total;
  $("match-count").textContent = `${items.length} 项`;
  $("card-list").innerHTML = items.length ? items.map(item =>
    `<button type="button" class="library-item" data-card="${esc(versionKey(item))}" ${versionKey(item) === versionKey(current) ? 'aria-current="true"' : ""}>
      <span class="item-icon number">${icon("layers", 15)}</span>
      <span class="item-label"><strong>${esc(item.name || `未命名${noun}`)}</strong><code>${esc(item.id)} · v${item.version}</code></span>
      <span class="item-dot ${item.status}" title="${statuses[item.status]}" aria-label="${statuses[item.status]}"></span>
    </button>`).join("") : `<p class="empty">没有符合条件的已保存${noun}。</p>`;
}

function renderVersionWorkflow({records, current, saved, dirty, busy, confirmedHelp}) {
  const hasNext = records.some(item => item.id === current.id && item.version > current.version);
  const locked = saved?.status === "confirmed";
  let actions;
  let help;
  if (locked) {
    actions = hasNext ? btn("latest", "查看最新版本", "primary") : btn("version", "另存新版本", "primary", "plus");
    help = confirmedHelp;
  } else if (current.status === "pending") {
    actions = btn("save", "保存修改") + btn("review", "确认入库", "primary", "check");
    help = dirty ? "请先保存修改，再确认入库。" : "等待人工核对。";
  } else {
    actions = btn("save", saved ? "保存修改" : "保存草稿") + btn("pending", "提交待确认", "primary");
    help = "可以先保存未完成的定义。";
  }
  $("workflow").hidden = false;
  $("workflow-status").innerHTML = `<span class="workflow-icon">${icon(locked ? "check" : "clock")}</span>
    <span><strong>${dirty ? "有未保存的修改" : statuses[current.status]}</strong><small>${help}</small></span>`;
  $("workflow-actions").innerHTML = actions;
  if (busy) $("workflow-actions").querySelectorAll("button").forEach(button => { button.disabled = true; });
}

export {moveControls, jsonPanel, renderVersionList, renderVersionWorkflow};
