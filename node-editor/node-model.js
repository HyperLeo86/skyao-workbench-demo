import {dependencies, definition as parameterDefinition, previewIssues, submission, initialPreview} from "../parameter-editor/parameter-model.js";
import {localCollection, versionKey} from "../parameter-editor/workbench-storage.js";

export const resultTypes = {table: "表格", image: "原生图片", render: "渲染图片"};
export const modes = {none: "不支持", cloud: "云端重分析", local: "本地重分析"};
export const cloudScriptLibraries = [
  {name: "图形渲染脚本库", scripts: [["render.heatmap", "热图渲染"], ["render.distribution", "分布图渲染"], ["render.pca", "PCA 图渲染"]]},
  {name: "重新计算脚本库", scripts: [["recompute.expression_matrix", "表达矩阵重算"], ["recompute.differential_results", "差异结果重算"]]},
];

const cloudScriptNames = new Map(cloudScriptLibraries.flatMap(library => library.scripts));
export const cloudScriptName = ref => cloudScriptNames.get(ref);
export const drawingScripts = [["heatmap", "热图"], ...cloudScriptLibraries[0].scripts];
export const analysisScripts = cloudScriptLibraries[1].scripts;
export const scripts = Object.freeze({heatmap: "热图"});
export const emptyReanalysis = () => ({mode: "none", handler_ref: "", integration_status: "not_applicable", parameters: []});
const prefixes = {table: "T", image: "P", render: "G"};
const refPattern = /^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/;
export const nodeStorageKey = "skyao-static-node-library-v1";
export const nodeLibrary = localCollection(nodeStorageKey);
export const identity = versionKey;

export function newNode() {
  return {
    id: "N-" + crypto.randomUUID().slice(0, 13).toUpperCase(), name: "", description: "",
    version: 1, revision: 0, status: "draft", updated_at: null,
    results: [], result_id_counters: {T: 0, P: 0, G: 0},
    reanalysis: emptyReanalysis(),
  };
}

export function addResult(node, type) {
  const prefix = prefixes[type];
  const id = prefix + ++node.result_id_counters[prefix];
  const result = {id, name: "", type};
  if (type === "table") result.visible = true;
  if (type === "render") Object.assign(result, {input_kind: "table_file", source_table_id: "", script_refs: [], default_script_ref: ""});
  node.results.push(result);
  return result;
}

export function makeReference(card) {
  return {
    parameter_id: card.id, parameter_code: card.code, parameter_version: card.version,
    required: false, definition_snapshot: structuredClone(parameterDefinition(card)),
  };
}

export function resolve(ref, cards) {
  const card = ref.definition_snapshot ?? cards.find(item => item.id === ref.parameter_id && item.version === ref.parameter_version);
  if (!card || card.id !== ref.parameter_id || card.version !== ref.parameter_version ||
      card.code !== ref.parameter_code || card.status !== "confirmed" || !card.config) return null;
  return card;
}

export function definition(node) {
  const {revision, ...visible} = structuredClone(node);
  visible.name = visible.name.trim();
  visible.results.forEach(result => {
    result.name = result.name.trim();
    if (result.type === "render") result.script_integration = Object.fromEntries(
      result.script_refs.map(ref => [ref, result.source_table_id && Object.hasOwn(scripts, ref) ? "preview_only" : "not_connected"]));
  });
  const reanalysis = visible.reanalysis;
  if (reanalysis.mode === "none") {
    reanalysis.handler_ref = "";
    reanalysis.parameters = [];
  }
  reanalysis.handler_ref = reanalysis.handler_ref.trim();
  reanalysis.integration_status = reanalysis.mode === "none" ? "not_applicable" : "not_connected";
  if (reanalysis.mode === "local") reanalysis.handler_ref = "";
  function assignOrder(list) {
    list.forEach((ref, index) => {
      ref.order = index + 1;
      Object.values(ref.branch_parameters ?? {}).forEach(assignOrder);
    });
  }
  assignOrder(reanalysis.parameters);
  return visible;
}

export function allParameterReferences(node) {
  return (node?.reanalysis?.parameters ?? []).flatMap(ref => [
    ref, ...Object.values(ref.branch_parameters ?? {}).flat(),
  ]);
}

export function branchList(ref, code) {
  const groups = ref.branch_parameters;
  return groups && Object.hasOwn(groups, code) ? groups[code] : [];
}

export function activeReferences(node, cards, trials) {
  if (node.reanalysis.mode === "none") return [];
  return node.reanalysis.parameters.flatMap(ref => {
    const card = resolve(ref, cards);
    const value = card && (trials.has(identity(card)) ? trials.get(identity(card)).value : initialPreview(card).value);
    const selected = card?.type === "branch" && card.config.options.some(option => option.code === value);
    return [{ref, child: false}, ...(selected ? branchList(ref, value).map(ref => ({ref, child: true})) : [])];
  });
}

export function definitionIssues(node, cards) {
  const issues = [];
  if (!node.name.trim()) issues.push("请填写节点名称。");
  if (!node.results.length) issues.push("请至少添加一项结果。");
  const ids = new Set();
  const tables = new Set(node.results.filter(result => result.type === "table").map(result => result.id));
  node.results.forEach(result => {
    const label = result.name.trim() || resultTypes[result.type] || "结果";
    if (ids.has(result.id) || !Object.hasOwn(resultTypes, result.type) ||
        !new RegExp(`^${prefixes[result.type]}[1-9]\\d*$`).test(result.id)) issues.push(`${label}的记录无效或重复。`);
    ids.add(result.id);
    if (!result.name.trim()) issues.push(`请填写${label}的名称。`);
    if (result.type !== "render") return;
    if (result.source_table_id && !tables.has(result.source_table_id)) issues.push(`「${label}」的历史来源表格已缺失，请检查绘图设置。`);
    if (new Set(result.script_refs).size !== result.script_refs.length ||
        result.script_refs.some(ref => !refPattern.test(ref)) ||
        (result.script_refs.length > 0 && !result.script_refs.includes(result.default_script_ref)) ||
        (!result.script_refs.length && result.default_script_ref)) issues.push(`请核对「${label}」的绘图脚本。`);
  });

  const {reanalysis} = node;
  if (reanalysis.mode === "none") return issues;
  if (!["local", "cloud"].includes(reanalysis.mode)) issues.push("请选择重分析方式。");
  if (reanalysis.mode === "cloud" && !refPattern.test(reanalysis.handler_ref.trim())) issues.push("请选择云端分析脚本。");

  const roots = reanalysis.parameters;
  const rootCodes = new Set();
  const rootCards = roots.map(ref => resolve(ref, cards)).filter(Boolean);
  const usedInBranches = new Set();
  function check(ref, available, child) {
    const card = resolve(ref, cards);
    const label = ref.definition_snapshot?.name || "一项参数";
    if (!card) {
      issues.push(`无法读取「${label}」，请重新选择。`);
      return;
    }
    if (child && card.type === "branch") issues.push("分支下只能添加普通参数。");
    if (card.type !== "branch" && ref.branch_parameters && Object.keys(ref.branch_parameters).length) issues.push(`「${label}」无法配置分支参数。`);
    if (card.type === "project" && card.config.source !== "project" &&
        !dependencies(card, available).some(candidate => candidate.code === card.config.dependency)) {
      issues.push(`「${card.name}」需要同一分支或主列表中的关联资源参数。`);
    }
    return card;
  }
  for (const ref of roots) {
    if (rootCodes.has(ref.parameter_code)) issues.push("重分析参数重复。");
    rootCodes.add(ref.parameter_code);
  }
  for (const ref of roots) {
    const card = check(ref, rootCards, false);
    if (card?.type !== "branch") continue;
    const siblingCodes = new Set();
    for (const [code, group] of Object.entries(ref.branch_parameters ?? {})) {
      if (!card.config.options.some(option => option.code === code)) issues.push(`「${card.name}」有无法对应的分支选项。`);
      const available = [...rootCards, ...group.map(ref => resolve(ref, cards)).filter(Boolean)];
      const codes = new Set(rootCodes);
      for (const child of group) {
        if (codes.has(child.parameter_code) || usedInBranches.has(child.parameter_code)) issues.push("同时显示的参数不能重复。");
        codes.add(child.parameter_code);
        siblingCodes.add(child.parameter_code);
        check(child, available, true);
      }
    }
    for (const code of siblingCodes) usedInBranches.add(code);
  }
  return [...new Set(issues)];
}

export function trialSubmission(node, cards, trials) {
  return {
    node_id: node.id, node_version: node.version,
    parameters: Object.fromEntries(activeReferences(node, cards, trials).flatMap(({ref}) => {
      const card = resolve(ref, cards);
      const trial = card && trials.get(identity(card));
      return card && trial ? Object.entries(submission(card, trial)) : [];
    })),
  };
}

export function trialIssues(node, cards, trials) {
  return activeReferences(node, cards, trials).flatMap(({ref}) => {
    const card = resolve(ref, cards);
    const trial = card && trials.get(identity(card));
    if (!trial) return [];
    const values = Array.isArray(trial.value) ? trial.value : [trial.value];
    const empty = value => value === null || typeof value === "string" && !value.trim();
    const present = values.some(value => !empty(value));
    const required = ref.required && (!present || card.type === "number" && values.some(empty));
    return [
      ...(required ? [`${card.name}为必填，请完整试填。`] : []),
      ...(present ? previewIssues(card, trial).map(issue => `${card.name} · ${issue}`) : []),
    ];
  });
}
