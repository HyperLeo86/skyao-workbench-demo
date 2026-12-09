import {formal, readWorkspace, saveDefinition} from "./workbench-api.js";
import {
  types, objects, sources, strategies, TEXT_MAX_LENGTH, definitionIssues, fillGeneratedCodes, newConfig,
  numberConfig, option, preset, availableSources, availableStrategies, dependencies, dependencyTypes,
  initialPreview, previewIssues, definition,
} from "./parameter-model.js";
import {parameterLibrary, parameterStorageKey} from "./workbench-storage.js";
import {
  $, btn, icon, esc, typeBadge, pairs, opt, input, labeled, moveControls, radioList, checklist, toggleValue, download,
} from "./workbench-ui.js";
import {parameterForm, updateParameterTrial} from "./parameter-form.js";
import {nodeLibrary, nodeStorageKey} from "../node-editor/node-model.js";
import {flowLibrary, flowStorageKey, parameterUsage} from "../flow-editor/flow-model.js";

const state = {cards: [], nodes: [], flows: [], saved: null, card: null, trial: null, busy: false};
const dirty = () => state.card && JSON.stringify(state.card) !== JSON.stringify(state.baseline);
const selectionKey = formal ? "skyao-formal-parameter-selection" : "skyao-parameter-selection";
const legacyMulti = card => card?.type === "number" && preset(card.config) === "multiple";
const legacyText = card => card?.type === "text" && (
  card.config.mode !== "multiple" || !card.config.allow_blank || card.config.max_length !== TEXT_MAX_LENGTH
);
const fromOptions = card => card.type === "choice" || card.type === "branch";

function latestCards(records) {
  const latest = new Map();
  for (const card of records) {
    if (!latest.has(card.id) || latest.get(card.id).version < card.version) latest.set(card.id, card);
  }
  return [...latest.values()];
}

async function readReferences() {
  if (formal) { const {nodes, flows} = await readWorkspace(); return [nodes, flows]; }
  return Promise.all([nodeLibrary.read(), flowLibrary.read()]);
}

function renderLibrary() {
  const latest = latestCards(state.cards);
  const query = $("search").value.trim().toLowerCase();
  const type = $("type-filter").value;
  $("library-count").textContent = latest.length;
  const cards = latest.filter(card => (!type || type === card.type) && card.name.toLowerCase().includes(query));
  $("card-list").innerHTML = cards.length ? cards.map(card => {
    const count = parameterUsage(card.id, state.nodes, state.flows).nodes.length;
    return `<button type="button" class="library-item" data-id="${esc(card.id)}" ${state.card?.id === card.id ? 'aria-current="true"' : ""}>
      ${typeBadge(card.type)} <span class="item-label"><strong>${esc(card.name || "未命名参数")}</strong></span>
      <span class="ref-count" title="${count} 个引用节点" aria-label="${count} 个引用节点">${count}</span></button>`;
  }).join("") : '<p class="empty">没有符合条件的参数。</p>';
}

function renderTitle() {
  const {card} = state;
  $("type-control").innerHTML = `<button type="button" class="type-toggle" id="type-button" aria-label="参数类型：${types[card.type]}，切换类型" aria-expanded="false" aria-controls="type-menu" ${legacyMulti(card) ? "disabled" : ""}>
    ${typeBadge(card.type, 23)}<span>${types[card.type]}</span>${icon("chevron", 12)}</button>
    <div id="type-menu" class="type-menu" aria-label="选择参数类型" hidden>${pairs(types).map(([type, label]) =>
      `<button type="button" data-type="${type}" aria-pressed="${type === card.type}">${typeBadge(type, 19)}${label}</button>`).join("")}</div>`;
  renderName();
}

function renderName() {
  const {card} = state;
  $("name-container").innerHTML = `<button type="button" id="name-button" title="编辑参数名称" ${legacyMulti(card) ? "disabled" : ""}>
    ${esc(card.name.trim() || "未命名参数")}${icon("edit", 15)}</button>`;
}

function finishName(commit, focus = false) {
  const editor = $("name-editor");
  if (!editor) return;
  if (commit) state.card.name = editor.value.trim();
  editor.onblur = null;
  renderName();
  if (focus) $("name-button").focus();
}

function editName() {
  if (state.busy || legacyMulti(state.card)) return;
  $("name-container").innerHTML = `<input id="name-editor" aria-label="参数名称" autocomplete="off" value="${esc(state.card.name)}" placeholder="填写参数名称">`;
  const editor = $("name-editor");
  editor.onblur = () => finishName(true);
  editor.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      finishName(event.key === "Enter", true);
    }
  });
  editor.focus();
  editor.select();
}

function report(message) {
  const line = $("save-issue");
  line.textContent = message;
  line.hidden = !message;
}

let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2500);
}

function segments(setting, options, active, label) {
  return `<div class="segments" role="group" aria-label="${label}">${options.map(([value, title]) =>
    `<button type="button" data-setting="${setting}" data-value="${value}" aria-pressed="${value === active}">${title}</button>`).join("")}</div>`;
}

const modes = [["single", "单选"], ["multiple", "多选"]];
function numberEditor(config) {
  if (preset(config) === "multiple") {
    return '<p class="v2-compat">此参数使用旧版多值规则。现有配置和引用已保留，此处可试填和导出。</p>';
  }
  return `<div class="v2-config-top">${segments("format", [["single", "单值"], ["range", "范围"]], preset(config), "取值方式")}</div>
    <div class="v2-number-fields">${config.fields.map((field, index) => {
      const name = config.mode === "single" ? "" : field.name || (index === 0 ? "下限" : "上限");
      const path = "config.fields." + index;
      return `<div class="v2-number-row">${name ? `<h3>${esc(name)}</h3>` : ""}
        <div class="v2-number-grid">
          <div class="field"><span>数值类型</span>${segments("kind-" + index, [["integer", "整数"], ["decimal", "小数"]], field.number_type, name + "数值类型")}</div>
          ${[["minimum", "最小允许值"], ["maximum", "最大允许值"], ["default", "默认值"]].map(([key, label]) =>
            labeled(label, input(path + "." + key, field[key], {type: "number", label: name + label, placeholder: key === "default" ? "选填" : "不限"}))).join("")}
        </div></div>`;
    }).join("")}</div>`;
}

const optionItems = config => config.options.map(item => [item.code, item.name.trim()]).filter(([, name]) => name);
function defaultChoices(config) {
  const options = config.mode === "boolean" ? [["true", "是"], ["false", "否"]] : optionItems(config);
  return config.mode === "multiple"
    ? checklist(options, config.default, "default-choice", "填写选项名称后可选择。")
    : radioList([["", "不设置"], ...options], config.default, "default-radio", "");
}

function choiceEditor(card) {
  const {config} = card;
  const noun = card.type === "branch" ? "分支" : "选项";
  return `${card.type === "choice" ? `<div class="v2-config-top">${segments("mode", [...modes, ["boolean", "是／否"]], config.mode, "选择方式")}</div>` : ""}
    ${config.mode === "boolean" ? "" : `<div class="v2-options">${config.options.map((item, index) =>
      `<div class="v2-option-row">${input(`config.options.${index}.name`, item.name, {label: `${noun} ${index + 1} 名称`, placeholder: `${noun}名称`})}
      <div class="v2-row-controls">${moveControls("option", index, config.options.length, `${noun} ${index + 1}`)}</div></div>`).join("")}</div>
      ${btn("add-option", "添加" + noun, "add", "plus")}`}
    <fieldset class="v2-default"><legend>默认${noun} <small>选填</small></legend>
      <div id="option-defaults">${defaultChoices(config)}</div></fieldset>`;
}

function projectEditor(card) {
  const config = card.config;
  const parent = dependencies(card, state.cards).map(item => [item.code, item.name]);
  const radios = (items, value, key, empty = "") => radioList(items, value, `config-radio="${key}"`, empty);
  return `<fieldset class="v2-resource"><legend>资源类型</legend>${radios(pairs(objects), config.object, "object")}</fieldset>
    <div class="v2-config-top">${segments("mode", modes, config.mode, "选择方式")}</div>
    <fieldset class="v2-resource"><legend>选项来源</legend>
      ${radios(availableSources(config.object).map(key => [key, sources[key]]), config.source, "source")}</fieldset>
    ${config.source === "project" ? "" : parent.length <= 8 ?
      `<fieldset class="v2-resource"><legend>关联参数</legend>${radios(parent, config.dependency, "dependency", "没有可关联的单选资源参数。")}</fieldset>` :
      labeled("关联参数", `<select data-bind="config.dependency">${opt([["", "选择关联参数"], ...parent], config.dependency)}</select>`)}
    <fieldset class="v2-resource"><legend>默认选择</legend>
      ${radios(availableStrategies(config).map(key => [key, strategies[key]]), config.default, "default")}</fieldset>`;
}

function textEditor(card) {
  return `${legacyText(state.saved) ? `<p class="v2-compat">保存后按 ${TEXT_MAX_LENGTH} 字统一规则使用。旧定义与原有引用将保留。</p>` : ""}
    ${labeled("默认文本 <small>选填</small>", `<textarea data-bind="config.default" aria-label="默认文本" rows="3" placeholder="输入默认文本">${esc(card.config.default)}</textarea>`)}
    <div class="v2-length" id="default-length"></div>`;
}

function renderDefinition() {
  const {card} = state;
  $("definition").innerHTML = card.type === "number" ? numberEditor(card.config) :
    fromOptions(card) ? choiceEditor(card) : card.type === "project" ? projectEditor(card) : textEditor(card);
  updateLength();
}

function updateLength() {
  if ($("default-length")) $("default-length").textContent =
    Array.from(state.card.config.default ?? "").length + " / " + TEXT_MAX_LENGTH;
}

function renderPreview(reset = true) {
  const {card} = state;
  if (reset) state.trial = initialPreview(card, false, {showRangeExample: false});
  const form = $("form-preview");
  form.innerHTML = parameterForm(card, state.trial, {compact: true});
  updatePreviewIssue();
}

function updatePreviewIssue() {
  const preview = $("preview-issue");
  const issues = previewIssues(state.card, state.trial);
  preview.textContent = issues.join(" ");
  preview.hidden = !issues.length;
}

function renderImpact() {
  const {saved, nodes, flows} = state;
  const impact = $("impact");
  const usage = saved && parameterUsage(saved.id, nodes, flows);
  impact.hidden = !usage?.nodes.length;
  impact.innerHTML = impact.hidden ? "" : `<details ${usage.flows.length ? "open" : ""}>
    <summary>引用影响 · ${usage.nodes.length} 个节点 · ${usage.flows.length} 个云流程</summary>
    <dl><dt>节点</dt><dd>${usage.nodes.map(node => esc(node.name || "未命名节点")).join("、")}</dd>
      ${usage.flows.length ? `<dt>云流程</dt><dd>${usage.flows.map(flow => esc(flow.name || "未命名流程")).join("、")}</dd>` : ""}</dl>
    <p>${formal ? "保存后会更新上述当前定义，已提交及已发布快照保留原值。" : "保存修改仅供后续引用，现有节点和云流程继续使用原定义。"}</p></details>`;
  $("record-actions").innerHTML = saved ? btn("download", "导出 Markdown", "subtle", "download") +
    `<button class="btn subtle danger" type="button" data-action="delete" ${usage.nodes.length ? 'disabled title="被节点引用的参数无法删除"' : ""}>删除参数</button>` : "";
}

function selectCard(saved, {rename = false} = {}) {
  state.saved = saved;
  state.card = saved ? structuredClone(saved) :
    rename ? {id: null, name: "", code: "", type: "number", config: newConfig("number"), description: ""} : null;
  $("detail").hidden = !state.card;
  $("empty-editor").hidden = Boolean(state.card);
  renderLibrary();
  if (!state.card) return;
  if (legacyText(saved)) state.card.config = {...newConfig("text"), default: saved.config.default};
  if (!legacyMulti(state.card)) assignCodes(state.card, state.cards);
  state.baseline = structuredClone(state.card);
  $("description").value = state.card.description;
  $("description").disabled = legacyMulti(state.card);
  $("save-card").disabled = legacyMulti(state.card);
  renderTitle();
  renderDefinition();
  renderPreview();
  renderImpact();
  report("");
  if (rename) editName();
}

const canLeave = () => !state.busy && (!dirty() || window.confirm("放弃当前未保存的修改？"));
function selectId(id) {
  const card = latestCards(state.cards).find(item => item.id === id);
  if (!card || card.id === state.saved?.id || !canLeave()) return;
  sessionStorage.setItem(selectionKey, id);
  selectCard(card);
}

async function load() {
  try {
    const data = formal ? await readWorkspace() : await (async () => {
      const [cards, [nodes, flows]] = await Promise.all([parameterLibrary.read(), readReferences()]);
      return {cards, nodes, flows};
    })();
    Object.assign(state, data);
    const {cards} = state;
    $("load-error").hidden = true;
    $("new-card").disabled = false;
    const latest = latestCards(cards);
    const selection = sessionStorage.getItem(selectionKey);
    selectCard(latest.find(card => card.id === selection || `${card.id}@${card.version}` === selection) ?? latest[0] ?? null);
  } catch (error) {
    $("load-error").textContent = error.message;
    $("load-error").hidden = false;
  }
}

function assertCurrent(saved, records) {
  if (!saved) return;
  const current = latestCards(records).find(card => card.id === saved.id);
  if (current?.version !== saved.version || current?.revision !== saved.revision) {
    throw new Error("参数已在其他页面更新，请刷新后重试。");
  }
}

function dependentResources(card, records) {
  return latestCards(records).filter(item => item.type === "project" && item.config.dependency === card.code &&
    dependencyTypes[item.config.source] === card.config.object);
}

async function persist(remove = false) {
  if (state.busy) return;
  finishName(true);
  const {card, saved} = state;
  if (remove && !window.confirm(`删除「${saved.name || "未命名参数"}」？`)) return;
  state.busy = true;
  $("toast").hidden = true;
  $("detail").inert = true;
  report("");
  try {
    if (formal) {
      const candidate = structuredClone(card);
      if (!remove) assignCodes(candidate, state.cards);
      const record = await saveDefinition("parameters", candidate, saved, remove);
      if (record) sessionStorage.setItem(selectionKey, record.id);
      else sessionStorage.removeItem(selectionKey);
      await load();
      notify(remove ? "参数已删除。" : "参数已保存。");
      return;
    }
    const {record, records, nodes, flows} = await parameterLibrary.update(async records => {
      assertCurrent(saved, records);
      const [nodes, flows] = await readReferences();
      const usage = saved && parameterUsage(saved.id, nodes, flows);
      const dependents = saved?.type === "project" && saved.config.mode === "single" ? dependentResources(saved, records) : [];
      if (remove) {
        if (usage.nodes.length) throw new Error("该参数已有节点引用，无法删除。");
        if (dependents.length) throw new Error("该参数仍作为其他资源参数的来源，无法删除。");
        records.splice(0, records.length, ...records.filter(item => item.id !== saved.id));
        return {record: latestCards(records)[0] ?? null, records, nodes, flows};
      }
      if (legacyMulti(card)) throw new Error("旧版多值定义已保留，当前编辑器不修改此类型。");
      if (dependents.length && (card.type !== "project" || card.config.mode !== "single" || card.config.object !== saved.config.object)) {
        throw new Error("该参数仍作为其他资源参数的来源，请先调整相关资源参数。");
      }
      const candidate = structuredClone(card);
      assignCodes(candidate, records);
      const issues = definitionIssues(candidate, records);
      if (issues.length) throw new Error(issues.join(" "));
      const retain = saved && (usage.nodes.length > 0 || legacyText(saved));
      if (retain && !dirty() && !legacyText(saved)) return {record: saved, records, nodes, flows};
      const record = {
        ...definition(candidate), id: saved?.id ?? crypto.randomUUID(),
        version: saved ? saved.version + Number(retain) : 1,
        revision: retain ? 1 : (saved?.revision ?? 0) + 1,
        // Node and flow snapshots still recognize this compatibility marker.
        status: "confirmed", updated_at: new Date().toISOString(),
      };
      if (saved && !retain) records[records.findIndex(item => item.id === saved.id && item.version === saved.version)] = record;
      else records.unshift(record);
      return {record, records, nodes, flows};
    });
    Object.assign(state, {cards: records, nodes, flows});
    if (record) sessionStorage.setItem(selectionKey, record.id);
    else sessionStorage.removeItem(selectionKey);
    selectCard(record);
    notify(remove ? "参数已删除。" : "参数已保存。");
  } catch (error) {
    report(error.message);
    try {
      [state.nodes, state.flows] = await readReferences();
      renderLibrary();
      renderImpact();
    } catch { /* Keep the previous impact visible if storage cannot be read. */ }
  } finally {
    state.busy = false;
    $("detail").inert = false;
  }
}

function assignCodes(card, records) {
  const existingCode = card.id && card.code;
  fillGeneratedCodes(card, records);
  if (existingCode) card.code = existingCode;
}

function setConfig(path, value) {
  const parts = path.split(".");
  const key = parts.pop();
  const parent = parts.reduce((item, part) => item[part], state.card);
  parent[key] = value;
}

function updateConfig() {
  const {card} = state;
  const config = card.config;
  if (card.type === "project") {
    if (!availableSources(config.object).includes(config.source)) config.source = "project";
    if (config.source === "project" || !dependencies(card, state.cards).some(item => item.code === config.dependency)) {
      config.dependency = "";
    }
    if (!availableStrategies(config).includes(config.default)) config.default = "none";
  }
  assignCodes(card, state.cards);
  renderDefinition();
  renderPreview();
  report("");
}

function chooseType(type) {
  const {card, saved} = state;
  if (type !== card.type) {
    if ((saved || card.description || JSON.stringify(card.config) !== JSON.stringify(state.baseline.config)) && !window.confirm("更换类型会重置当前取值配置。已有节点和云流程保留原定义。继续更换？")) return;
    card.type = type;
    card.config = newConfig(type);
    updateConfig();
  }
  renderTitle();
  $("type-button").focus();
}

function chooseSetting(button) {
  const {setting, value} = button.dataset;
  const {card} = state;
  const c = card.config;
  if (setting === "format") {
    if (preset(c) === value) return;
    const hasValues = c.fields.some(field => [field.minimum, field.maximum, field.default].some(value => value != null));
    if (hasValues && !window.confirm("更换取值方式会重置当前数值边界与默认值。继续更换？")) return;
    card.config = numberConfig(value);
  } else if (setting === "mode") {
    if (c.mode === value) return;
    if (card.type === "choice") c.default = null;
    c.mode = value;
  } else {
    c.fields[Number(setting.slice(5))].number_type = value;
  }
  updateConfig();
  $("definition").querySelector(`[data-setting="${setting}"][data-value="${value}"]`)?.focus();
}

function changeOptions(button) {
  const {action, index, delta} = button.dataset;
  const {config} = state.card;
  let focus = Number(index);
  if (action === "add-option") {
    focus = config.options.push(option()) - 1;
  } else if (action === "move-option") {
    const target = focus + Number(delta);
    if (target < 0 || target >= config.options.length) return;
    const [entry] = config.options.splice(focus, 1);
    config.options.splice(target, 0, entry);
    focus = target;
  } else {
    const [removed] = config.options.splice(focus, 1);
    if (Array.isArray(config.default)) config.default = config.default.filter(code => code !== removed.code);
    else if (config.default === removed.code) config.default = null;
    focus = Math.min(focus, config.options.length - 1);
  }
  updateConfig();
  ($("definition").querySelector(`[data-bind="config.options.${focus}.name"]`) ??
    $("definition").querySelector('[data-action="add-option"]'))?.focus();
}

function closeTypeMenu(focus = false) {
  const menu = $("type-menu");
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  $("type-button").setAttribute("aria-expanded", "false");
  if (focus) $("type-button").focus();
}

$("new-card").addEventListener("click", () => {
  if (canLeave()) selectCard(null, {rename: true});
});
$("search").addEventListener("input", renderLibrary);
$("type-filter").addEventListener("change", renderLibrary);
$("save-card").addEventListener("click", () => persist());
$("card-list").addEventListener("click", event => {
  const item = event.target.closest("[data-id]");
  if (item) selectId(item.dataset.id);
});

$("detail").addEventListener("input", event => {
  const target = event.target;
  if (!target.dataset.bind || target.matches("select")) return;
  const value = target.type === "number" ? (Number.isFinite(target.valueAsNumber) ? target.valueAsNumber : null) : target.value;
  setConfig(target.dataset.bind, target.dataset.bind === "config.default" && value === "" ? null : value);
  if (target.dataset.bind === "description") return;
  if (target.dataset.bind.startsWith("config.options.")) $("option-defaults").innerHTML = defaultChoices(state.card.config);
  updateLength();
  report("");
  renderPreview();
});
$("detail").addEventListener("change", event => {
  const target = event.target;
  const {config} = state.card;
  if (target.hasAttribute("data-default-choice")) {
    config.default = toggleValue(config.default, target.value, target.checked);
  } else if (target.hasAttribute("data-default-radio")) {
    config.default = target.value === "" ? null : config.mode === "boolean" ? target.value === "true" : target.value;
  } else if (target.hasAttribute("data-config-radio") || target.matches("select[data-bind]")) {
    setConfig(target.dataset.bind ?? "config." + target.dataset.configRadio, target.value);
    updateConfig();
    const next = target.hasAttribute("data-config-radio")
      ? [...$("definition").querySelectorAll("[data-config-radio]")].find(control =>
        control.dataset.configRadio === target.dataset.configRadio && control.value === target.value)
      : $("definition").querySelector("select[data-bind]");
    next?.focus();
    return;
  } else {
    return;
  }
  report("");
  renderPreview();
});

function previewInput(target) {
  if (target.dataset.preview === undefined && !target.hasAttribute("data-preview-choice")) return;
  if (updateParameterTrial(target, state.card, state.trial)) {
    renderPreview(false);
    $("form-preview").querySelector('[data-preview="parent"]')?.focus();
  } else {
    updatePreviewIssue();
  }
}
$("form-preview").addEventListener("input", event => {
  if (event.target.matches("textarea, input:not([type=radio], [type=checkbox])")) previewInput(event.target);
});
$("form-preview").addEventListener("change", event => {
  if (event.target.matches("select, input[type=radio], input[type=checkbox]")) previewInput(event.target);
});

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (button?.id === "type-button") {
    const menu = $("type-menu");
    if (!menu.hidden) return closeTypeMenu();
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    menu.querySelector('[aria-pressed="true"]').focus();
    return;
  }
  if (button?.dataset.type) return chooseType(button.dataset.type);
  if (!event.target.closest("#type-control")) closeTypeMenu();
  if (button?.id === "name-button") return editName();
  if (button?.dataset.setting) return chooseSetting(button);
  const action = button?.dataset.action;
  if (action?.endsWith("-option")) return changeOptions(button);
  if (action === "delete") return persist(true);
  if (action === "download") {
    const card = state.saved;
    download("参数定义.md", `# ${card.name}\n\n${card.description}\n\n\`\`\`json\n${JSON.stringify(definition(card), null, 2)}\n\`\`\`\n`, "text/markdown;charset=utf-8");
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("type-menu")?.hidden) closeTypeMenu(true);
});
window.addEventListener("storage", async event => {
  if (formal) return;
  if (event.key !== null && ![nodeStorageKey, flowStorageKey, parameterStorageKey].includes(event.key)) return;
  try {
    const [cards, [nodes, flows]] = await Promise.all([parameterLibrary.read(), readReferences()]);
    if (state.busy) return;
    const changed = event.key === parameterStorageKey || event.key === null;
    const edited = dirty() || Boolean($("name-editor"));
    const id = state.saved?.id;
    Object.assign(state, {cards, nodes, flows});
    if (changed && !edited) selectCard(latestCards(cards).find(card => card.id === id) ?? latestCards(cards)[0] ?? null);
    else {
      renderLibrary();
      if (state.card) renderImpact();
    }
  } catch {
    if (state.card) report("无法刷新引用关系，请刷新页面后重试。");
  }
});
window.addEventListener("beforeunload", event => {
  if (dirty() || ($("name-editor") && $("name-editor").value !== state.card.name)) {
    event.preventDefault();
    event.returnValue = true;
  }
});

$("type-filter").innerHTML = opt([["", "全部类型"], ...pairs(types)], "");
document.querySelectorAll("[data-icon]").forEach(element => { element.innerHTML = icon(element.dataset.icon); });
load();
