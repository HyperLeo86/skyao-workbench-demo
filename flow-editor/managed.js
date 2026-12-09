import {$, icon, esc, opt, labeled} from "../parameter-editor/workbench-ui.js";
import {request, hydrate, saveDefinition} from "../parameter-editor/workbench-api.js";

const state = {data: null, flow: null, baseline: "", collapsed: new Set(), busy: false};
const typeLabels = {table: "表格", image: "原生图片", render: "渲染图片"};
const dirty = () => state.flow && JSON.stringify(state.flow) !== state.baseline;
const entries = directory => directory.flatMap(item => item.kind === "section" ? item.nodes : [item]);
const newId = () => crypto.randomUUID();
const editable = () => Boolean(state.flow);
const askLeave = () => !dirty() || window.confirm("放弃尚未保存的目录修改？");
const getFlow = id => state.data.flows.find(item => item.id === id);

function message(id, detail) {
  $(id).textContent = detail || "";
  $(id).hidden = !detail;
}
function list() {
  if (!state.data) return;
  const query = $("search").value.trim().toLowerCase();
  $("total").textContent = state.data.flows.length;
  $("card-list").replaceChildren();
  for (const flow of state.data.flows.filter(flow => flow.name.toLowerCase().includes(query))) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "library-item";
    item.dataset.action = "select";
    item.dataset.id = flow.id;
    if (state.flow?.id === flow.id) item.setAttribute("aria-current", "true");
    item.innerHTML = '<span class="icon-box">' + icon("layers", 17) + '</span><span class="item-label"><strong>' +
      esc(flow.name) + '</strong></span><span class="ref-count">' + entries(flow.directory).length + '</span>';
    $("card-list").append(item);
  }
  if (!$("card-list").childElementCount) $("card-list").innerHTML = '<p class="empty">暂无符合条件的流程。</p>';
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
  </div>`;
}

function render() {
  list();
  const plan = state.flow;
  if (!plan) {
    $("content").innerHTML = '<p class="empty">请选择一个流程，或新建方案。</p>';
    return;
  }
  const nodes = new Map(state.data.nodes.map(node => [node.id, node]));
  const all = entries(plan.directory).map(entry => nodes.get(entry.node_id)).filter(Boolean);
  const uploadSlots = all.reduce((total, node) => total + node.results.length, 0);
  const metrics = [["一级目录", plan.directory.filter(row => row.kind === "section").length], ["节点", all.length],
    ["上传文件", uploadSlots], ["支持重分析的节点", all.filter(node => node.reanalysis.mode !== "none").length]];
  const actions = [button("save", "保存流程", "primary")];
  if (state.flow.id) actions.push(button("copy", "另存为新流程"), button("delete-flow", "删除方案"));
  $("content").innerHTML = `<header class="flow-titlebar"><span class="icon-box">${icon("layers", 20)}</span><h2>
    ${editable() ? `<button type="button" class="title-edit" data-action="rename-flow" aria-label="编辑云流程名称">${esc(plan.name || "填写云流程名称")}</button>` : esc(plan.name)}
    </h2><span class="flow-status">演示方案</span></header>
    <section class="flow-stats" aria-label="流程统计">${metrics.map(([label, value]) => `<div><b>${value}</b><span>${label}</span></div>`).join("")}</section>
    <section class="flow-directory" aria-label="流程目录">
      ${plan.directory.map(item => row(item, nodes, false)).join("")}
      ${editable() ? `<div class="flow-add">${button("add-section", "＋ 添加一级标题")}${button("add-root", "＋ 添加独立节点")}</div>` : ""}
    </section>
    <footer class="v2-actions">${actions.join("")}</footer>`;
}

function select(flow) {
  state.flow = structuredClone(flow ?? {name: "", directory: []});
  state.baseline = JSON.stringify(state.flow);
  state.collapsed.clear();
  if (state.flow.id) sessionStorage.setItem("skyao-server-flow", state.flow.id);
  render();
}

async function refresh(id = state.flow?.id) {
  state.data = hydrate(await request("/workspace"));
  $("new").disabled = false;
  const plan = getFlow(id) || state.data.flows[0];
  if (plan) select(plan);
  else render();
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

async function handle(button) {
  const action = button.dataset.action;
  const id = button.closest("[data-row]")?.dataset.row;
  if (action === "select") { if (askLeave()) select(getFlow(button.dataset.id)); return; }
  if (action === "toggle") {
    if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id);
    render();
    return;
  }
  if (action === "copy") {
    if (dirty()) throw new Error("请先保存当前方案后再复制。");
    const item = await request("/flows/" + state.flow.id + "/copy", {method: "POST", data: {new_flow: true}});
    await refresh(item.id);
    return;
  }

  if (!editable()) return;
  const selected = id ? locate(id) : null;
  if (action === "rename-flow") return editName(button, state.flow.name, name => { state.flow.name = name; });
  if (action === "rename-row") {
    const {item} = selected;
    return editName(button, item.kind === "section" ? item.title : item.label || state.data.nodes.find(n => n.id === item.node_id)?.name || "",
      value => { item[item.kind === "section" ? "title" : "label"] = value; });
  }
  if (action === "add-root" || action === "add-child") return addNode(selected?.item.nodes ?? state.flow.directory);
  if (action === "add-section") state.flow.directory.push({id: newId(), kind: "section", title: "新建目录", nodes: []});
  if (action === "remove") {
    if (selected.item.nodes?.length && !window.confirm(`同时移除此目录下的 ${selected.item.nodes.length} 个引用？`)) return;
    selected.list.splice(selected.index, 1);
  }
  if (action === "move") {
    const targets = [["root", "根目录"], ...state.flow.directory.filter(item => item.kind === "section").map(item => [item.id, item.title])];
    const to = await dialog("移动节点", labeled("目标目录", `<select name="answer">${opt(targets, selected.parent?.id || "root")}</select>`));
    if (to && to !== (selected.parent?.id || "root")) {
      selected.list.splice(selected.index, 1);
      (to === "root" ? state.flow.directory : locate(to).item.nodes).push(selected.item);
    }
  }
  if (action === "up" || action === "down") {
    const next = selected.index + (action === "up" ? -1 : 1);
    if (next < 0 || next >= selected.list.length) return;
    [selected.list[next], selected.list[selected.index]] = [selected.item, selected.list[next]];
  }
  if (action === "save") {
    const saved = await saveDefinition("flows", state.flow, state.flow.id ? state.flow : null);
    await refresh(saved.id);
    message("notice", "流程已保存。");
    return;
  }
  if (action === "delete-flow") {
    if (!window.confirm("删除当前未发布方案？")) return;
    await saveDefinition("flows", null, state.flow, true);
    state.flow = null;
    await refresh(null);
    return;
  }
  render();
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
try { await refresh(sessionStorage.getItem("skyao-server-flow")); }
catch (error) { message("issue", error.message); $("content").replaceChildren(); }
