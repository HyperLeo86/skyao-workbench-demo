import {formal, readWorkspace, saveDefinition} from "../parameter-editor/workbench-api.js";
import {types} from "../parameter-editor/parameter-model.js";
import {localCollection, parameterLibrary, parameterStorageKey} from "../parameter-editor/workbench-storage.js";
import {$, btn, icon, esc, typeBadge, opt, labeled, input as fieldInput, checked} from "../parameter-editor/workbench-ui.js";
import {updateParameterTrial} from "../parameter-editor/parameter-form.js";
import {flowLibrary, flowStorageKey, nodeUsage} from "../flow-editor/flow-model.js";
import {
  resultTypes, drawingScripts, analysisScripts, cloudScriptName, nodeLibrary, nodeStorageKey, identity, newNode,
  emptyReanalysis, addResult, makeReference, resolve, branchList, allParameterReferences, definition,
  definitionIssues, activeReferences, trialIssues,
} from "./node-model.js";
import {prepareNodeTrials, nodeTrialForms} from "./node-preview.js";

const state = {nodes: [], cards: [], flows: [], saved: null, node: null, trials: new Map(), busy: false, expanded: true, picker: null};
const demoMode = false;
const storeKey = demoMode ? "skyao-node-library-demo-v1" : nodeStorageKey;
const selectionKey = demoMode ? "skyao-node-demo-selection" : formal ? "skyao-formal-node-selection" : "skyao-node-selection";
let demoData;
const nodeStore = demoMode ? localCollection(storeKey, async () => demoData.nodes) : nodeLibrary;

async function readContext() {
  if (formal) { const {cards, flows} = await readWorkspace(); return [cards, flows]; }
  return demoMode ? [demoData.cards, demoData.flows] : Promise.all([parameterLibrary.read(), flowLibrary.read()]);
}
const dirty = () => state.node && JSON.stringify(state.node) !== state.baseline;
const resultMap = {
  table: {glyph: "table2", ink: "#4276CD", surface: "#E7EFFB"},
  image: {glyph: "image", ink: "#29966C", surface: "#E5F4EC"},
  render: {glyph: "chart", ink: "#D39242", surface: "#FBF0E0"},
};
const typesInOrder = Object.keys(resultTypes);
const grouped = type => state.node.results.filter(result => result.type === type);
const canLeave = () => !state.busy && (!dirty() || window.confirm("放弃当前未保存的修改？"));
const nameOf = node => node.name.trim() || "未命名节点";
const visibleFlows = node => nodeUsage(node?.id, state.flows);
const theme = type => `--result-ink:${resultMap[type].ink};--result-surface:${resultMap[type].surface}`;
const resultIcon = type => icon(resultMap[type].glyph, 17);

function latest(records, eligible = () => true) {
  const byId = new Map();
  for (const item of records) {
    if (eligible(item) && (!byId.has(item.id) || item.version > byId.get(item.id).version)) byId.set(item.id, item);
  }
  return [...byId.values()];
}

const removeButton = (action, label) =>
  `<button type="button" class="node-minus" data-action="${action}" aria-label="${esc(label)}" title="删除">${icon("minus", 17)}</button>`;

function renderLibrary() {
  const records = latest(state.nodes);
  const query = $("search").value.trim().toLowerCase();
  $("library-count").textContent = records.length;
  $("card-list").innerHTML = records.filter(node => nameOf(node).toLowerCase().includes(query)).map(node => {
    const count = visibleFlows(node).length;
    return `<div class="node-library-row" ${state.saved?.id === node.id ? 'data-selected="true"' : ""}>
      <button class="library-item" type="button" data-node="${esc(node.id)}" ${state.saved?.id === node.id ? 'aria-current="true"' : ""}>
        <span class="icon-box">${icon("node", 17)}</span><span class="item-label"><strong>${esc(nameOf(node))}</strong></span></button>
      <button type="button" class="ref-count" data-usage="${esc(node.id)}" aria-label="${esc(nameOf(node))} · ${count} 个引用流程">${count}</button></div>`;
  }).join("") || '<p class="empty">没有符合条件的节点。</p>';
}

const titleFields = {name: ["node-name", "节点名称", "填写节点名称"], description: ["node-description", "节点介绍", "添加节点介绍"]};
function renderTitle(key) {
  const [id, label, empty] = titleFields[key];
  const value = state.node[key].trim();
  $(id).innerHTML = `<button type="button" class="inline-node-field ${!value ? "no-value" : ""}" data-title="${key}" aria-label="${label}${value ? "，" + esc(value) : ""}">
    <span>${esc(value || empty)}</span>${icon("edit", 14)}</button>`;
}

function finishTitle(commit, focus = false) {
  const editor = $("node-title-input");
  if (!editor) return;
  const key = editor.dataset.titleInput;
  if (commit) state.node[key] = editor.value.trim();
  editor.onblur = null;
  renderTitle(key);
  if (focus) document.querySelector(`[data-title="${key}"]`)?.focus();
}

function editTitle(key) {
  if ($("node-title-input")) finishTitle(true);
  const [id, label, empty] = titleFields[key];
  $(id).innerHTML = key === "description"
    ? `<textarea rows="2" data-title-input="${key}" id="node-title-input" aria-label="${label}" placeholder="${empty}">${esc(state.node[key])}</textarea>`
    : `<input data-title-input="${key}" id="node-title-input" aria-label="${label}" autocomplete="off" value="${esc(state.node[key])}" placeholder="${empty}">`;
  const editor = $("node-title-input");
  editor.onblur = () => finishTitle(true);
  editor.addEventListener("keydown", event => {
    if (!event.isComposing && (event.key === "Escape" || event.key === "Enter")) {
      event.preventDefault();
      finishTitle(event.key === "Enter", true);
    }
  });
  editor.focus();
  editor.select();
}

function renderOverview() {
  const count = state.node.results.length;
  $("node-overview").innerHTML = `<h3>结果概览 <span>共 ${count} 项结果</span></h3>
    <div class="overview-types">${typesInOrder.map(type => {
      const results = grouped(type);
      return results.length ? `<div class="overview-type" style="${theme(type)}"><strong>${resultIcon(type)}${resultTypes[type]}（${results.length}）</strong>
        <span>${results.map(result => esc(result.name.trim() || "未命名")).join("、")}</span></div>` : "";
    }).join("")}</div>`;
}

function renderTrial() {
  $("node-trial").hidden = state.node.reanalysis.mode === "none";
  if ($("node-trial").hidden) return;
  state.trials = prepareNodeTrials(state.node, state.cards, state.trials);
  $("trial-fields").innerHTML = nodeTrialForms(state.node, state.cards, state.trials) || '<p class="hint">添加参数后可在此试填。</p>';
  renderTrialIssues();
}
function renderTrialIssues() {
  const issues = trialIssues(state.node, state.cards, state.trials);
  $("trial-issue").hidden = !issues.length;
  $("trial-issue").textContent = issues.join(" ");
}

function scriptOptions(purpose) {
  if (formal) return (state.scripts ?? []).filter(script => script.purpose === purpose).map(script => [script.id, script.name]);
  return purpose === "drawing" ? drawingScripts : analysisScripts;
}

function drawingLabel(ref, index) {
  return scriptOptions("drawing").find(([id]) => id === ref)?.[1] ?? `历史绘图脚本 ${index + 1}`;
}

function renderOptions(result) {
  const known = new Map(scriptOptions("drawing"));
  result.script_refs.forEach((ref, index) => known.set(ref, drawingLabel(ref, index)));
  const source = state.node.results.find(table => table.id === result.source_table_id);
  return `<details class="drawing-settings" ${state.openResults.has(result.id) ? "open" : ""}>
      <summary>绘图设置${result.default_script_ref ? " · 已绑定" : ""}</summary>
      <div class="drawing-fields">
        <p>此结果槽接收表格文件，绘图服务尚未接通。</p>
        ${result.source_table_id ? `<div><p>历史来源表格 · ${esc(source?.name || "来源已缺失")}</p>
          ${btn("independent-input", "改用独立表格文件", "subtle")}</div>` : ""}
        ${labeled("绘图脚本", `<select data-script="drawing" aria-label="绘图脚本">${opt([["", "未绑定"], ...known], result.default_script_ref)}</select>`)}
        ${result.script_refs.length > 1 ? `<p>候选脚本 · ${result.script_refs.map((ref, index) => esc(drawingLabel(ref, index))).join("、")}</p>` : ""}
      ${formal && result.default_script_ref ? drawingSettings(result) : ""}
      </div></details>`;
}

function drawingSettings(result) {
  const settings = Object.entries(result.script_config ?? {});
  return '<div class="drawing-parameters"><strong>绘图参数</strong>' + settings.map(([key, value]) =>
    '<div class="result-row"><span>' + esc(key) + '</span>' +
    (typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      ? '<input aria-label="' + esc(key) + '" data-drawing-value="' + esc(key) + '" value="' + esc(String(value)) + '">'
      : '<span>已保留历史设置</span>') + '</div>').join("") +
    '<div class="result-row"><input data-drawing-name placeholder="设置名称" aria-label="绘图设置名称">' +
    '<button class="btn" type="button" data-action="add-drawing-setting">添加</button></div></div>';
}

function renderResults() {
  $("node-results").innerHTML = typesInOrder.map(type => {
    const label = resultTypes[type];
    const results = grouped(type);
    return `<section class="result-column" style="${theme(type)}" aria-label="${label}">
      <header><span class="result-glyph">${resultIcon(type)}</span><h3>${label}</h3><span class="result-count">${results.length}</span></header>
      <div class="result-items">${results.map((result, index) => `<div class="result-item" data-result="${esc(result.id)}">
        <div class="result-row">${fieldInput("result-name", result.name, {label: label + " " + (index + 1) + " 名称", placeholder: "填写结果名称"})}
        ${removeButton("delete-result", "删除" + label + " " + (index + 1))}</div>
        ${type === "render" ? renderOptions(result) : ""}</div>`).join("")}</div>
      <button type="button" class="result-add" data-add-result="${type}">${icon("plus", 15)} 添加${label}</button></section>`;
  }).join("");
}

function rootFor(id) {
  return state.node.reanalysis.parameters.find(ref => ref.parameter_id === id);
}
function listFor(container, create = false) {
  const {root, option} = container.dataset;
  if (!root) return state.node.reanalysis.parameters;
  const ref = rootFor(root);
  if (!ref) return [];
  const found = branchList(ref, option);
  if (create) {
    ref.branch_parameters ??= {};
    if (!Object.hasOwn(ref.branch_parameters, option)) ref.branch_parameters[option] = found;
  }
  return found;
}

function parameterRows(refs, root, option) {
  return `<div class="parameter-list" ${root ? `data-root="${esc(root.parameter_id)}" data-option="${esc(option)}"` : ""}>
    ${refs.map((ref, index) => {
      const card = resolve(ref, state.cards);
      const label = card?.name || ref.definition_snapshot?.name || "无法读取的参数";
      const branch = !root && card?.type === "branch";
      return `<div class="parameter-record" data-ref-index="${index}">
        <div class="parameter-row">
          <button type="button" class="drag-handle" draggable="true" aria-label="排序 ${esc(label)}" title="拖拽排序或使用上下方向键">${icon("grip", 16)}</button>
          ${card ? typeBadge(card.type, 17) : ""}
          <span class="parameter-label">${esc(label)}</span>
          <label class="checkbox"><input type="checkbox" data-required${checked(ref.required)}> 必填</label>
          ${removeButton("delete-parameter", "删除参数 " + label)}
        </div>
        ${branch ? `<div class="branch-groups">${card.config.options.map(({code, name}) =>
          `<section class="branch-group" aria-label="${esc(name)}">
            <h4>${esc(name)}</h4>${parameterRows(branchList(ref, code), ref, code)}
          </section>`).join("")}</div>` : ""}</div>`;
    }).join("")}
    ${btn("pick-parameter", root ? "添加分支参数" : "添加参数", "node-add-parameter", "plus")}</div>`;
}

function analysisOptions(handler) {
  const options = scriptOptions("analysis");
  return opt([["", "请选择脚本"], ...options,
    ...(handler && !options.some(([id]) => id === handler) ? [[handler, cloudScriptName(handler) || "历史分析脚本"]] : [])], handler);
}

function renderAnalysis() {
  const {mode, handler_ref, parameters} = state.node.reanalysis;
  $("node-analysis").innerHTML = mode === "none" ?
    '<div class="analysis-entry">' + btn("add-analysis", "添加重分析", "analysis-add", "plus") + '</div>' :
    `<div class="analysis-panel"><header>
      <button type="button" class="analysis-toggle" data-action="toggle-analysis" aria-expanded="${state.expanded}" aria-controls="analysis-content">
        ${icon("chevron", 13)} <strong>重分析</strong></button>
      <button type="button" class="node-minus" data-action="remove-analysis" aria-label="移除重分析" title="移除重分析">${icon("minus", 17)}</button></header>
      <div id="analysis-content" ${state.expanded ? "" : "hidden"}>
        <div role="group" aria-label="重分析方式" class="segments">
          ${[["local", "本地重分析"], ["cloud", "云端重分析"]].map(([key, label]) =>
            `<button type="button" data-mode="${key}" aria-pressed="${mode === key}">${label}</button>`).join("")}</div>
        ${mode === "cloud" ? `<div class="analysis-script">${labeled("云端分析脚本", `<select data-script="analysis" aria-label="云端分析脚本">${analysisOptions(handler_ref)}</select>`)}
          <span class="hint">分析服务尚未接通。</span></div>` : ""}
        ${parameterRows(parameters)}
      </div></div>`;
}

function renderImpact() {
  const flows = visibleFlows(state.saved);
  $("node-impact").hidden = !flows.length;
  $("node-impact").innerHTML = flows.length ? `<strong>${flows.length} 个云流程引用</strong>
    <p>${flows.map(flow => esc(flow.name || "未命名流程")).join("、")}</p>
    <p>${formal ? "修改将更新当前流程方案，审核和发布快照保持原样。" : "保存修改仅供后续引用，上述云流程继续使用原定义。"}</p>` : "";
  $("node-delete").innerHTML = state.saved ? `<button class="btn subtle danger" type="button" data-action="delete-node"
    ${flows.length ? 'disabled title="已有云流程引用"' : ""}>${icon("minus", 16)} 删除节点</button>` : "";
}

function report(message) {
  const field = $("node-save-issue");
  field.hidden = !message;
  field.textContent = message;
}
let timer;
function notify(message) {
  clearTimeout(timer);
  $("toast").textContent = message;
  $("toast").hidden = false;
  timer = setTimeout(() => { $("toast").hidden = true; }, 2500);
}

function choose(record, {create = false} = {}) {
  state.saved = record;
  state.node = record ? structuredClone(record) : create ? newNode() : null;
  state.baseline = JSON.stringify(state.node);
  state.trials = new Map();
  state.openResults = new Set();
  state.expanded = true;
  $("node-detail").hidden = !state.node;
  $("node-empty").hidden = Boolean(state.node);
  renderLibrary();
  if (!state.node) return;
  for (const key of Object.keys(titleFields)) renderTitle(key);
  renderOverview();
  renderResults();
  renderTrial();
  renderAnalysis();
  renderImpact();
  report("");
  if (create) editTitle("name");
}

async function refresh() {
  if (formal) return readWorkspace();
  const [nodes, [cards, flows]] = await Promise.all([nodeStore.read(), readContext()]);
  return {nodes, cards, flows};
}

async function persist(remove = false) {
  if (state.busy || !state.node) return;
  finishTitle(true);
  const {node, saved} = state;
  if (remove && !window.confirm(`删除「${nameOf(saved)}」？`)) return;
  state.busy = true;
  $("node-detail").inert = true;
  $("toast").hidden = true;
  report("");
  try {
    if (formal) {
      const savedRecord = await saveDefinition("nodes", node, saved, remove);
      Object.assign(state, await refresh());
      const record = savedRecord ? state.nodes.find(item => item.id === savedRecord.id) : latest(state.nodes)[0];
      if (record) sessionStorage.setItem(selectionKey, record.id);
      else sessionStorage.removeItem(selectionKey);
      choose(record ?? null);
      notify(remove ? "节点已删除。" : "节点已保存。");
      return;
    }
    const {records, record, flows, cards} = await nodeStore.update(async records => {
      const current = latest(records).find(item => item.id === node.id);
      if (saved && (current?.version !== saved.version || current?.revision !== saved.revision)) {
        throw new Error("节点已在其他页面更新，请刷新后重试。");
      }
      if (!saved && current) throw new Error("节点已存在，请重新新增。");
      const [cards, flows] = await readContext();
      const usage = nodeUsage(node.id, flows);
      if (remove) {
        if (usage.length) throw new Error("该节点已有云流程引用，无法删除。");
        records.splice(0, records.length, ...records.filter(item => item.id !== node.id));
        return {records, record: latest(records)[0] ?? null, flows, cards};
      }
      const issues = definitionIssues(node, cards);
      if (issues.length) throw new Error(issues.join(" "));
      const previous = new Set(allParameterReferences(saved).map(ref => JSON.stringify(ref.definition_snapshot ?? [ref.parameter_id, ref.parameter_version])));
      const stale = allParameterReferences(node).some(ref => {
        if (previous.has(JSON.stringify(ref.definition_snapshot ?? [ref.parameter_id, ref.parameter_version]))) return false;
        const live = cards.find(card => card.id === ref.parameter_id && card.version === ref.parameter_version);
        return !live || JSON.stringify(makeReference(live).definition_snapshot) !== JSON.stringify(ref.definition_snapshot);
      });
      if (stale) throw new Error("有新加入的参数已变更，请移除后重新选用。");
      const pin = Boolean(current && usage.length);
      if (pin && !dirty()) return {records, record: current, flows, cards};
      const record = {...definition(node), status: "confirmed", version: current ? current.version + Number(pin) : 1,
        revision: pin ? 1 : (current?.revision ?? 0) + 1, updated_at: new Date().toISOString()};
      if (current && !pin) records[records.findIndex(item => identity(item) === identity(current))] = record;
      else records.unshift(record);
      return {records, record, flows, cards};
    });
    Object.assign(state, {nodes: records, flows, cards});
    if (record) sessionStorage.setItem(selectionKey, record.id);
    else sessionStorage.removeItem(selectionKey);
    choose(record);
    notify(remove ? "节点已删除。" : "节点已保存。");
  } catch (error) {
    report(error.message);
    try {
      [, state.flows] = await readContext();
      renderLibrary();
      renderImpact();
    } catch { /* Keep the last visible reference information. */ }
  } finally {
    state.busy = false;
    $("node-detail").inert = false;
  }
}

function rowContext(target) {
  const record = target.closest(".parameter-record");
  if (!record) return null;
  const container = record.parentElement;
  return {container, index: Number(record.dataset.refIndex), list: listFor(container)};
}

function reorder({container, index, list}, destination) {
  if (destination < 0 || destination >= list.length || destination === index) return;
  const {root, option} = container.dataset;
  const [ref] = list.splice(index, 1);
  list.splice(destination, 0, ref);
  renderAnalysis();
  renderTrial();
  const newList = [...$("node-analysis").querySelectorAll(".parameter-list")].find(list => list.dataset.root === root && list.dataset.option === option);
  newList?.children[destination]?.querySelector(".drag-handle")?.focus();
}

function pickParameter(container) {
  state.picker = container;
  const keys = new Set(listFor(container).map(ref => ref.parameter_code));
  const roots = state.node.reanalysis.parameters;
  const child = Boolean(container.dataset.root);
  // Different choices of one branch are mutually exclusive.
  const other = child ? roots.filter(ref => ref.parameter_id !== container.dataset.root) : roots;
  for (const ref of other) {
    for (const group of Object.values(ref.branch_parameters ?? {})) {
      for (const item of group) keys.add(item.parameter_code);
    }
  }
  if (child) for (const ref of roots) keys.add(ref.parameter_code);
  const choices = latest(state.cards, card => card.status === "confirmed" && (!child || card.type !== "branch"))
    .filter(card => !keys.has(card.code)).map(card => [identity(card), `${card.name} · ${types[card.type]}`]);
  $("parameter-picker").innerHTML = opt(choices.length ? choices : [["", "暂无可添加参数"]], choices[0]?.[0]);
  $("parameter-add").disabled = !choices.length;
  $("parameter-dialog").showModal();
}

$("parameter-dialog").addEventListener("close", () => {
  if ($("parameter-dialog").returnValue === "add" && state.picker) {
    const card = state.cards.find(card => identity(card) === $("parameter-picker").value);
    if (card) listFor(state.picker, true).push(makeReference(card));
    renderAnalysis();
    renderTrial();
  }
  state.picker = null;
  $("parameter-dialog").returnValue = "";
});

function resultAction(button) {
  const row = button.closest("[data-result]");
  const result = state.node.results.find(item => item.id === row?.dataset.result);
  if (!result) return;
  if (button.dataset.action === "independent-input") {
    if (!window.confirm("改用此结果槽独立接收表格文件？")) return;
    result.source_table_id = "";
    result.input_kind = "table_file";
  } else {
    const users = state.node.results.filter(item => item.source_table_id === result.id);
    if (users.length) {
      report(`此表格仍被「${users.map(item => item.name.trim() || "未命名渲染图片").join("、")}」作为历史来源，请先调整绘图设置。`);
      return;
    }
    state.node.results.splice(state.node.results.indexOf(result), 1);
    state.openResults.delete(result.id);
  }
  report("");
  renderResults();
  renderOverview();
}

function addAnalysis() {
  state.node.reanalysis = {...emptyReanalysis(), mode: "local"};
  state.expanded = true;
  renderAnalysis();
  renderTrial();
  $("node-analysis").querySelector("[data-mode]")?.focus();
}

function editTrial(input) {
  const key = input.closest("[data-trial-key]")?.dataset.trialKey;
  if (!key) return;
  const card = activeReferences(state.node, state.cards, state.trials)
    .map(({ref}) => resolve(ref, state.cards)).find(card => card && identity(card) === key);
  if (!card) return;
  updateParameterTrial(input, card, state.trials.get(key));
  if (card.type === "branch" || card.type === "project") {
    const value = input.value;
    renderTrial();
    const row = [...$("trial-fields").children].find(row => row.dataset.trialKey === key);
    [...(row?.querySelectorAll("input,select") ?? [])].find(element => element.value === value)?.focus();
  } else renderTrialIssues();
}

$("new-card").addEventListener("click", () => {
  if (canLeave()) choose(null, {create: true});
});
$("search").addEventListener("input", renderLibrary);
$("node-save").addEventListener("click", () => persist());
$("card-list").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const record = latest(state.nodes).find(node => node.id === (button.dataset.node ?? button.dataset.usage));
  if (!record) return;
  if (button.dataset.usage) {
    const flows = visibleFlows(record);
    $("usage-rows").innerHTML = flows.length ? `<ul>${flows.map(flow => `<li>${esc(flow.name || "未命名流程")}</li>`).join("")}</ul>` :
      '<p class="hint">当前没有云流程引用此节点。</p>';
    $("usage-dialog").showModal();
  } else if (record.id !== state.saved?.id && canLeave()) {
    sessionStorage.setItem(selectionKey, record.id);
    choose(record);
  }
});
$("node-results").addEventListener("toggle", event => {
  if (!event.target.matches("details")) return;
  const id = event.target.closest("[data-result]").dataset.result;
  if (event.target.open) state.openResults.add(id);
  else state.openResults.delete(id);
}, true);
$("node-results").addEventListener("input", event => {
  if (event.target.dataset.bind !== "result-name") return;
  const result = state.node.results.find(result => result.id === event.target.closest("[data-result]").dataset.result);
  result.name = event.target.value;
  renderOverview();
  report("");
});
$("node-results").addEventListener("change", event => {
  const control = event.target;
  if (control.dataset.script !== "drawing" && !control.hasAttribute("data-drawing-value")) return;
  const result = state.node.results.find(result => result.id === control.closest("[data-result]").dataset.result);
  if (control.hasAttribute("data-drawing-value")) {
    const key = control.dataset.drawingValue;
    const previous = result.script_config[key];
    const value = typeof previous === "number" ? Number(control.value)
      : typeof previous === "boolean" ? ({true: true, false: false})[control.value] : control.value;
    if (value === undefined || typeof value === "number" && (!control.value.trim() || !Number.isFinite(value))) {
      control.value = String(previous);
      report("请填写合法的绘图参数值。");
    } else result.script_config[key] = value;
    return;
  }
  if (!control.value && result.script_refs.length && !window.confirm("解除此结果的全部绘图脚本绑定？")) {
    control.value = result.default_script_ref;
    return;
  }
  result.default_script_ref = control.value;
  if (!control.value) result.script_refs = [];
  else if (!result.script_refs.includes(control.value)) result.script_refs.push(control.value);
  renderResults();
  report("");
});
$("node-analysis").addEventListener("change", event => {
  const target = event.target;
  if (target.dataset.script === "analysis") state.node.reanalysis.handler_ref = target.value;
  if (target.hasAttribute("data-required")) {
    const {index, list} = rowContext(target);
    list[index].required = target.checked;
    renderTrial();
  }
  report("");
});
$("trial-fields").addEventListener("input", event => {
  if (event.target.matches("textarea, input:not([type=radio], [type=checkbox])")) editTrial(event.target);
});
$("trial-fields").addEventListener("change", event => {
  if (event.target.matches("select, input[type=radio], input[type=checkbox]")) editTrial(event.target);
});

$("node-detail").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || state.busy) return;
  if (button.dataset.title) return editTitle(button.dataset.title);
  if (button.dataset.action === "add-drawing-setting") {
    const area = button.closest("[data-result]");
    const result = state.node.results.find(item => item.id === area.dataset.result);
    const key = area.querySelector("[data-drawing-name]").value.trim();
    result.script_config ??= {};
    if (!key || key.length > 80 || Object.hasOwn(result.script_config, key)) return report("请输入不同的设置名称。");
    Object.defineProperty(result.script_config, key, {value: "", writable: true, enumerable: true, configurable: true});
    renderResults();
    return;
  }
  if (button.dataset.addResult) {
    const result = addResult(state.node, button.dataset.addResult);
    renderResults();
    renderOverview();
    $("node-results").querySelector(`[data-result="${result.id}"] input`)?.focus();
    return;
  }
  if (button.dataset.mode) {
    state.node.reanalysis.mode = button.dataset.mode;
    renderAnalysis();
    renderTrial();
    $("node-analysis").querySelector(`[data-mode="${button.dataset.mode}"]`)?.focus();
    return;
  }
  switch (button.dataset.action) {
    case "delete-node": return persist(true);
    case "delete-result": case "independent-input": return resultAction(button);
    case "add-analysis": return addAnalysis();
    case "remove-analysis":
      if (state.node.reanalysis.parameters.length && !window.confirm("移除重分析会清除现有配置，继续？")) return;
      state.node.reanalysis = emptyReanalysis();
      renderAnalysis();
      renderTrial();
      break;
    case "toggle-analysis":
      state.expanded = !state.expanded;
      $("analysis-content").hidden = !state.expanded;
      button.setAttribute("aria-expanded", String(state.expanded));
      break;
    case "pick-parameter": return pickParameter(button.closest(".parameter-list"));
    case "delete-parameter": {
      const {index, list} = rowContext(button);
      const groups = Object.values(list[index].branch_parameters ?? {});
      if (groups.some(group => group.length) && !window.confirm("移除此分支会同时移除其子参数配置，继续？")) return;
      list.splice(index, 1);
      renderAnalysis();
      renderTrial();
      break;
    }
    default: return;
  }
  report("");
});

let dragging;
$("node-analysis").addEventListener("keydown", event => {
  if (!event.target.matches(".drag-handle") || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
  event.preventDefault();
  const row = rowContext(event.target);
  reorder(row, row.index + (event.key === "ArrowUp" ? -1 : 1));
});
$("node-analysis").addEventListener("dragstart", event => {
  if (!event.target.matches(".drag-handle")) return;
  dragging = rowContext(event.target);
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", "");
});
$("node-analysis").addEventListener("dragover", event => {
  const row = rowContext(event.target);
  if (dragging && row?.container === dragging.container) event.preventDefault();
});
$("node-analysis").addEventListener("drop", event => {
  const row = rowContext(event.target);
  if (dragging && row?.container === dragging.container) {
    event.preventDefault();
    reorder(dragging, row.index);
  }
  dragging = null;
});
$("node-analysis").addEventListener("dragend", () => { dragging = null; });

window.addEventListener("beforeunload", event => {
  const title = $("node-title-input");
  if (dirty() || (title && title.value.trim() !== state.node[title.dataset.titleInput])) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener("storage", async event => {
  if (formal) return;
  const observed = demoMode ? [storeKey] : [storeKey, parameterStorageKey, flowStorageKey];
  if (event.key !== null && !observed.includes(event.key)) return;
  try {
    const fresh = await refresh();
    if (state.busy) return;
    Object.assign(state, fresh);
    if ((event.key === null || event.key === storeKey) && !dirty() && !$("node-title-input") && state.saved) {
      choose(latest(state.nodes).find(node => node.id === state.saved.id) ?? null);
    } else {
      renderLibrary();
      if (state.node) renderImpact();
    }
  } catch {
    if (state.node) report("无法刷新引用，请重新载入页面。");
  }
});

const demoUrl = new URL(window.location.href);
if (demoMode) {
  demoUrl.searchParams.delete("demo");
  $("demo-switch").textContent = "返回工作节点库";
  $("demo-label").hidden = false;
  $("node-library-heading").textContent = "演示节点库";
} else demoUrl.searchParams.set("demo", "1");
$("demo-switch").href = demoUrl.href;

document.querySelectorAll("[data-icon]").forEach(element => { element.innerHTML = icon(element.dataset.icon); });
try {
  if (demoMode) {
    const {loadNodeDemo} = await import("./node-demo.js");
    demoData = await loadNodeDemo();
  }
  Object.assign(state, await refresh());
  const selection = sessionStorage.getItem(selectionKey);
  const records = latest(state.nodes);
  choose(records.find(node => node.id === selection || identity(node) === selection) ?? records[0] ?? null);
  $("new-card").disabled = false;
} catch (error) {
  $("node-load-error").textContent = error.message;
  $("node-load-error").hidden = false;
}
