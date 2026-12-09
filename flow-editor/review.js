import {$, icon, esc, opt, labeled} from "../parameter-editor/workbench-ui.js";
import {request, hydrate, saveDefinition} from "../parameter-editor/workbench-api.js";

const query = new URLSearchParams(window.location.search);
const projectId = null;
const reviewMode = true;
const state = {data: null, flow: null, baseline: "", release: null, collapsed: new Set(), busy: false};
const labels = {pending: "待审核", rejected: "已驳回", withdrawn: "已撤回", retired: "已废弃", published: "已发布"};
const typeLabels = {table: "表格", image: "原生图片", render: "渲染图片"};
const dirty = () => state.flow && JSON.stringify(state.flow) !== state.baseline;
const entries = directory => directory.flatMap(item => item.kind === "section" ? item.nodes : [item]);
const viewer = () => state.release?.snapshot?.flow ?? state.flow;
const newId = () => crypto.randomUUID();
const planHistory = () => state.data.releases.filter(row => row.flow_id === state.flow?.id);
const last = () => planHistory()[0];
const pending = () => planHistory().some(row => row.status === "pending");
const editable = () => state.flow && !state.release && !pending();
const askLeave = () => !dirty() || window.confirm("放弃尚未保存的目录修改？");
const getFlow = id => state.data.flows.find(item => item.id === id);

function recordNodes() {
  if (!state.release) return state.data.nodes;
  return hydrate({...state.release.snapshot, flows: {}, releases: []}).nodes;
}

function status(item) {
  return `<span class="flow-status ${item?.status ?? ""}">${item?.version ? "V" + item.version + " · " : ""}${labels[item?.status] ?? "未发布"}</span>`;
}

function message(id, detail) {
  $(id).textContent = detail || "";
  $(id).hidden = !detail;
}
function list() {
  if (!state.data || projectId) return;
  const query = $("search").value.trim().toLowerCase();
  const records = reviewMode ? state.data.releases.filter(row => !$("review-filter").value || row.status === $("review-filter").value) : state.data.flows;
  $("total").textContent = records.length;
  $("card-list").innerHTML = records.filter(row => row.name.toLowerCase().includes(query)).map(row =>
    `<button type="button" class="library-item" data-action="${reviewMode ? "view-release" : "select"}" data-id="${esc(row.id)}"
       ${(reviewMode ? state.release : state.flow)?.id === row.id ? 'aria-current="true"' : ""}>
       <span class="icon-box">${icon("layers", 17)}</span><span class="item-label"><strong>${esc(row.name)}</strong></span>
       <span class="ref-count">${reviewMode ? row.node_count : entries(row.directory).length}</span></button>`).join("") ||
       '<p class="empty">暂无符合条件的流程。</p>';
}

function summary(node) {
  if (!node) return "";
  const refs = node.reanalysis.parameters.flatMap(ref => [ref, ...Object.values(ref.branch_parameters ?? {}).flat()]);
  return refs.length ? refs.length + " 个参数 · " + refs.map(ref => ref.definition_snapshot?.name).filter(Boolean).join("、") : "重分析";
}
function resultPills(node) {
  return '<span class="result-pills">' + Object.entries(typeLabels).map(([type, label]) => {
    const count = node?.results.filter(row => row.type === type).length ?? 0;
    return `<i class="${type}${count ? "" : " zero"}" title="${label} ${count}">${count}</i>`;
  }).join("") + "</span>";
}
const button = (action, label, extra = "") => `<button type="button" class="btn ${extra}" data-action="${action}">${label}</button>`;
const small = (action, label, mark = "", extra = "") =>
  `<button type="button" class="flow-icon ${extra}" data-action="${action}" aria-label="${label}" title="${label}">${mark || label}</button>`;

function frozenNode(node) {
  const analysis = node.reanalysis;
  const scripts = state.release.snapshot.scripts;
  function scriptLink(id) {
    const script = scripts[id];
    if (!script) return "";
    return esc(script.name);
  }
  function parameter(ref) {
    const def = ref.definition_snapshot;
    const options = def.config.options ?? [];
    const values = options.map(option => option.name).join("、");
    const bounds = (def.config.fields ?? []).map(field => [field.name, field.minimum != null ? "最小 " + field.minimum : "",
      field.maximum != null ? "最大 " + field.maximum : "", field.default != null ? "默认 " + field.default : ""].filter(Boolean).join(" · ")).filter(Boolean).join("；");
    const defaultValue = [def.config.default].flat().filter(value => value != null).map(value =>
      options.find(option => option.code === value)?.name ?? (typeof value === "boolean" ? value ? "是" : "否" : value)).join("、");
    const notes = [values, bounds, defaultValue ? "默认 " + defaultValue : "", def.description].filter(Boolean).join(" · ");
    return "<li><strong>" + esc(def.name) + (ref.required ? "（必填）" : "") + "</strong>" +
      (notes ? "<span>" + esc(notes) + "</span>" : "") +
      Object.entries(ref.branch_parameters ?? {}).map(([code, children]) =>
        "<div>" + esc(options.find(option => option.code === code)?.name || "") +
        "<ul>" + children.map(parameter).join("") + "</ul></div>").join("") + "</li>";
  }
  return '<details class="frozen-node"><summary>节点定义</summary>' +
    (node.description ? "<p>" + esc(node.description) + "</p>" : "") +
    "<ul>" + node.results.map(result => "<li>" + esc(typeLabels[result.type]) + " · " + esc(result.name) +
      (result.default_script_ref ? " · " + scriptLink(result.default_script_ref) : "") + "</li>").join("") + "</ul>" +
    (analysis.mode !== "none" ? "<strong>" + (analysis.mode === "local" ? "本地重分析" : "云端重分析") +
      "</strong>" + (analysis.handler_ref ? " · " + scriptLink(analysis.handler_ref) : "") +
      "<ul>" + analysis.parameters.map(parameter).join("") + "</ul>" : "") + "</details>";
}

function row(item, nodes, group) {
  const record = nodes.get(item.node_id);
  const section = item.kind === "section";
  const name = section ? item.title : item.label || record?.name || "缺失的节点";
  const expanded = !state.collapsed.has(item.id);
  return `<div class="flow-record ${section ? "section" : ""} ${group ? "flow-child" : ""}" data-row="${esc(item.id)}">
    <div class="flow-line">
      ${section ? `<button type="button" class="flow-icon" data-action="toggle" aria-label="折叠或展开目录" aria-expanded="${expanded}">${icon("chevron", 12)}</button>` : ""}
      ${editable() ? `<button type="button" draggable="true" class="flow-icon" aria-label="拖动排序">${icon("grip", 16)}</button>` : icon(section ? "library" : "node", 16)}
      ${editable() ? `<button type="button" class="row-name" data-action="rename-row">${esc(name)}</button>` : `<strong>${esc(name)}</strong>`}
      ${section ? `<span class="node-count" title="下属节点数">${item.nodes.length}</span>` :
        (record?.reanalysis.mode && record.reanalysis.mode !== "none" ? `<span class="reanalyze" tabindex="0" aria-label="${esc(summary(record))}" title="${esc(summary(record))}">${icon("refresh", 15)}</span>` : "") + resultPills(record)}
      ${editable() ? small("up", "上移", "↑") + small("down", "下移", "↓") +
        (section ? small("add-child", "添加目录节点", "+") : small("move", "移动节点", "↪")) +
        small("remove", "删除条目", icon("minus", 15), "remove") : ""}
    </div>
    ${section && expanded ? item.nodes.map(child => row(child, nodes, true)).join("") : ""}
    ${state.release && !section && record ? frozenNode(record) : ""}
  </div>`;
}

function releaseMeta(item) {
  if (!item) return "";
  return `<div class="release-meta">
    <span>申请 · ${esc(item.submitted_name || "历史员工")} · ${new Date(item.submitted_at).toLocaleString("zh-CN")}</span>
    ${item.reviewed_at ? `<span>审核 · ${esc(item.reviewed_name || "历史员工")} · ${new Date(item.reviewed_at).toLocaleString("zh-CN")}</span>` : ""}
    ${item.review_comment ? `<span>意见 · ${esc(item.review_comment)}</span>` : ""}
    <span>产品 ${item.products} · 进行中项目 ${item.active_projects} · 已完结项目 ${item.closed_projects}</span>
    ${item.references ? '<details><summary>业务引用</summary>' +
      '<p>商业产品 · ' + (item.references.products.map(product =>
        esc(product.name) + (product.archived ? "（已归档）" : "")).join("、") || "暂无") + '</p>' +
      '<p>商务项目 · ' + (item.references.projects.map(project =>
        esc([project.number, project.name].filter(Boolean).join(" "))).join("、") || "暂无") + '</p></details>' : ""}
  </div>`;
}

function render() {
  list();
  const plan = viewer();
  if (!plan) {
    $("content").innerHTML = '<p class="empty">请选择一个流程，或新建方案。</p>';
    return;
  }
  const nodes = new Map(recordNodes().map(node => [node.id, node]));
  const all = entries(plan.directory).map(entry => nodes.get(entry.node_id)).filter(Boolean);
  const uploadSlots = all.reduce((total, node) => total + node.results.length, 0);
  const lastRequest = last();
  const shown = state.release ?? (state.flow?.revision === lastRequest?.draft_revision &&
    ["pending", "rejected", "withdrawn"].includes(lastRequest?.status) ? lastRequest : null);
  const metrics = [["一级目录", plan.directory.filter(row => row.kind === "section").length], ["节点", all.length],
    ["上传文件", uploadSlots], ["支持重分析的节点", all.filter(node => node.reanalysis.mode !== "none").length]];
  const history = planHistory();
  $("content").innerHTML = `<header class="flow-titlebar"><span class="icon-box">${icon("layers", 20)}</span><h2>
    ${editable() ? `<button type="button" class="title-edit" data-action="rename-flow" aria-label="编辑云流程名称">${esc(plan.name || "填写云流程名称")}</button>` : esc(plan.name)}
    </h2>${status(shown)}</header>
    ${state.release && !projectId ? releaseMeta(state.release) : ""}
    <section class="flow-stats" aria-label="流程统计">${metrics.map(([label, value]) => `<div><b>${value}</b><span>${label}</span></div>`).join("")}</section>
    <section class="flow-directory" aria-label="流程目录">
      ${plan.directory.map(item => row(item, nodes, false)).join("")}
      ${editable() ? `<div class="flow-add">${button("add-section", "＋ 添加一级标题")}${button("add-root", "＋ 添加独立节点")}</div>` : ""}
    </section>
    ${history.length && !reviewMode ? `<details class="history"><summary>审核与历史版本 · ${history.length}</summary>
      ${history.map(item => `<div class="release-row"><div>${status(item)} ${new Date(item.submitted_at).toLocaleDateString("zh-CN")}</div>
      <button class="btn" data-action="view-release" data-id="${esc(item.id)}">查看快照</button></div>`).join("")}</details>` : ""}`;
}

function select(flow) {
  state.flow = structuredClone(flow ?? {name: "", directory: []});
  state.baseline = JSON.stringify(state.flow);
  state.release = null;
  state.collapsed.clear();
  if (state.flow.id) sessionStorage.setItem("skyao-server-flow", state.flow.id);
  render();
}

async function selectFromLibrary(flow) {
  select(flow);
  const activeRequest = planHistory().find(item => item.status === "pending");
  if (activeRequest) await viewRelease(activeRequest.id);
}

async function refresh(id = state.flow?.id) {
  const raw = await request("/workspace");
  state.data = hydrate(raw);
  $("new").disabled = false;
  $("review-link").hidden = !state.data.administrator || reviewMode;
  $("review-filter").hidden = !reviewMode;
  $("new").hidden = reviewMode;
  $("page-title").textContent = reviewMode ? "流程审核与版本管理" : "云流程管理";
  $("list-title").textContent = reviewMode ? "发布记录" : "云流程库";
  if (state.release) state.release = await request("/releases/" + state.release.id);
  else if (!reviewMode) {
    const plan = getFlow(id) || state.data.flows[0];
    if (plan) await selectFromLibrary(plan);
  }
  render();
}

function locate(id) {
  const directory = state.flow.directory;
  for (const [index, item] of directory.entries()) {
    if (item.id === id) return {list: directory, index, item, parent: null};
    if (item.kind === "section") {
      const position = item.nodes.findIndex(child => child.id === id);
      if (position >= 0) return {list: item.nodes, index: position, item: item.nodes[position], parent: item};
    }
  }
  return null;
}

function dialog(title, input) {
  return new Promise(resolve => {
    $("dialog-title").textContent = title;
    $("dialog-input").innerHTML = input;
    const modal = $("flow-dialog");
    modal.returnValue = "";
    modal.addEventListener("close", () => resolve(modal.returnValue === "ok"
      ? new FormData(modal.querySelector("form")).get("answer") : null), {once: true});
    modal.showModal();
  });
}

function editName(element, original, commit) {
  const field = document.createElement("input");
  field.value = original;
  field.setAttribute("aria-label", "名称");
  element.replaceWith(field);
  field.focus();
  field.select();
  function done(save) {
    field.onblur = null;
    if (save) {
      const value = field.value.trim();
      commit(value);
      element.textContent = value || original || "填写云流程名称";
    }
    field.replaceWith(element);
  }
  field.onblur = () => done(true);
  field.onkeydown = event => {
    if (!event.isComposing && ["Enter", "Escape"].includes(event.key)) { event.preventDefault(); done(event.key === "Enter"); }
  };
}

async function addNode(destination) {
  const list = state.data.nodes.map(item => [item.id, item.name]);
  if (!list.length) throw new Error("节点库为空，请先保存一个节点。");
  const id = await dialog("添加节点", labeled("节点名称", `<select name="answer">${opt(list, list[0][0])}</select>`));
  if (id) {
    destination.push({kind: "node", id: newId(), node_id: id, label: ""});
    render();
  }
}

async function viewRelease(id) {
  if (!askLeave()) return;
  state.release = await request("/releases/" + id);
  state.flow = structuredClone(getFlow(state.release.flow_id));
  state.baseline = JSON.stringify(state.flow);
  state.collapsed.clear();
  render();
}

async function handle(button) {
  if (button.dataset.action === "view-release") return viewRelease(button.dataset.id);
  const id = button.closest("[data-row]")?.dataset.row;
  if (button.dataset.action === "toggle") {
    if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id);
    render();
  }
}

document.addEventListener("click", async event => {
  const target = event.target.closest("[data-action]");
  if (!target || state.busy || !state.data) return;
  state.busy = true;
  message("issue", "");
  message("notice", "");
  try { await handle(target); }
  catch (error) { message("issue", error.message); }
  finally { state.busy = false; }
});
$("new").onclick = () => { if (askLeave()) select(); };
$("search").oninput = list;
$("review-filter").onchange = list;
let dragged;
$("content").addEventListener("dragstart", event => {
  if (editable() && event.target.draggable) {
    dragged = event.target.closest("[data-row]")?.dataset.row;
    event.dataTransfer.setData("text/plain", "");
  }
});
$("content").addEventListener("dragover", event => { if (dragged) event.preventDefault(); });
$("content").addEventListener("drop", event => {
  if (!dragged || !editable()) return;
  event.preventDefault();
  const source = locate(dragged);
  const target = locate(event.target.closest("[data-row]")?.dataset.row);
  if (!source || source.item === target?.item || source.item.kind === "section" && target?.parent) return;
  source.list.splice(source.index, 1);
  if (source.item.kind === "node" && target?.item.kind === "section") target.item.nodes.push(source.item);
  else if (!target) state.flow.directory.push(source.item);
  else target.list.splice(target.list.indexOf(target.item), 0, source.item);
  render();
});
$("content").addEventListener("dragend", () => { dragged = null; });
window.addEventListener("beforeunload", event => { if (dirty()) event.preventDefault(); });
document.querySelectorAll("[data-icon]").forEach(node => { node.innerHTML = icon(node.dataset.icon); });
try {
  $("review-filter").value = "";
  await refresh();
  await viewRelease(state.data.releases.at(-1).id);
}
catch (error) { message("issue", error.message); $("content").replaceChildren(); }
