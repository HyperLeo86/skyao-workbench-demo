import {definitionIssues as parameterIssues} from "./parameter-model.js";
import {allParameterReferences, analysisScripts, definitionIssues as nodeIssues, drawingScripts} from "../node-editor/node-model.js";
import {loadNodeDemo} from "../node-editor/node-demo.js";

export const formal = true;

const storageKey = "skyao-pages-library-v1";
const kinds = ["parameters", "nodes", "flows", "scripts"];
let defaults;
const index = records => Object.fromEntries(records.map(record => [record.id, {...record, revision: 1}]));
const slots = flow => flow.directory.flatMap(item => item.kind === "section" ? item.nodes : [item]);

async function seed() {
  const {nodes, cards, flows} = await loadNodeDemo();
  const scripts = Object.entries({drawing: drawingScripts, analysis: analysisScripts}).flatMap(
    ([purpose, examples]) => examples.map(([id, name]) => ({
      id, name, purpose, filename: "示例声明.txt", description: "演示脚本引用。浏览器不执行脚本。",
    })),
  );
  const directory = sections => sections.map(section => ({
    id: section.id, kind: "section", title: section.title,
    nodes: section.nodes.map(entry => ({id: entry.id, kind: "node", node_id: entry.node_id, label: ""})),
  }));
  return {parameters: index(cards), nodes: index(nodes), scripts: index(scripts), releases: [], administrator: false,
    flows: index(flows.map(flow => ({id: flow.id, name: flow.name, directory: directory(flow.sections)})))};
}

async function read() {
  const saved = localStorage.getItem(storageKey);
  return saved === null ? structuredClone(await (defaults ??= seed())) : JSON.parse(saved);
}

async function reviewWorkspace() {
  const data = await (defaults ??= seed());
  const flow = Object.values(data.flows)[0];
  const snapshot = {schema_version: 1, flow, nodes: data.nodes, parameters: data.parameters, scripts: data.scripts};
  const common = {flow_id: flow.id, name: flow.name, snapshot, submitted_name: "示例生信工程师",
    submitted_at: "2026-12-09T08:00:00Z", draft_revision: 1, products: 1, active_projects: 1, closed_projects: 0, node_count: 3};
  return {...data, releases: [{...common, id: "review-example", status: "pending", name: flow.name + " · 待审核"},
    {...common, id: "demo-release", status: "published", version: 1, reviewed_name: "示例管理员", reviewed_at: "2026-12-10T08:00:00Z"}]};
}
function scriptsOf(node) {
  return node.results.flatMap(result => result.script_refs ?? []).concat(node.reanalysis.handler_ref || []);
}

function impact(db, kind, id) {
  const nodes = Object.values(db.nodes).filter(node => kind === "scripts" ? scriptsOf(node).includes(id)
    : kind === "parameters" ? allParameterReferences(node).some(ref => ref.parameter_id === id) : node.id === id);
  const ids = new Set(nodes.map(node => node.id));
  return {nodes: kind === "nodes" ? [] : nodes,
    flows: Object.values(db.flows).filter(flow => slots(flow).some(slot => ids.has(slot.node_id)))};
}

export async function request(path, {method = "GET", data, absolute = false} = {}) {
  if (absolute) throw new Error("公开演示仅支持编辑器预览。");
  const url = new URL(path, window.location.origin);
  const [, resource, kind, rawId, action] = url.pathname.split("/");
  const id = rawId && decodeURIComponent(rawId);
  if (method === "GET") {
    if (location.pathname.endsWith("/review.html")) {
      const db = await reviewWorkspace();
      if (resource === "workspace") return db;
      if (resource === "releases") return db.releases.find(row => row.id === kind);
    }
    const db = await read();
    if (resource === "workspace") return db;
    if (resource === "definitions" && kinds.includes(kind)) {
      return action === "impact" ? impact(db, kind, id) : Object.values(db[kind]);
    }
    throw new Error("公开演示仅支持编辑器预览。");
  }
  const mutate = async () => {
    const db = await read();
    let saved;
    if (resource === "flows" && rawId === "copy" && data?.new_flow && Object.hasOwn(db.flows, kind)) {
      const original = db.flows[kind];
      saved = {...original, id: crypto.randomUUID(), name: original.name + "（副本）", revision: 1};
      db.flows[saved.id] = saved;
    } else {
      if (resource !== "definitions" || !kinds.includes(kind)) throw new Error("公开演示仅支持本地保存。");
      const current = id && Object.hasOwn(db[kind], id) ? db[kind][id] : null;
      if (method !== "POST" && current?.revision !== (data?.revision ?? Number(url.searchParams.get("revision")))) {
        throw new Error("数据已更新，请刷新后再试。");
      }
      if (method === "DELETE") {
        const refs = impact(db, kind, id);
        if (refs.nodes.length || refs.flows.length) throw new Error("此定义仍被引用。");
        delete db[kind][id];
      } else {
        const key = id || crypto.randomUUID();
        saved = {...current, ...data, id: key, name: data.name?.trim(), revision: (current?.revision ?? 0) + 1};
        if (!saved.name) throw new Error("请填写名称。");
        db[kind][key] = saved;
        const {cards, nodes} = hydrate(db);
        const issues = kind === "parameters" ? parameterIssues(saved, cards)
          : kind === "nodes" ? nodeIssues(nodes.find(node => node.id === key), cards) : [];
        if (issues.length) throw new Error(issues.join(" "));
        if (kind === "flows" && (saved.directory.some(item => item.kind === "section" && !item.title.trim())
          || slots(saved).some(item => !Object.hasOwn(db.nodes, item.node_id)))) throw new Error("请检查标题和引用节点。");
        if (kind === "scripts" && (!saved.filename || !current && !saved.content?.trim())) throw new Error("请提供文本文件或填写文件名和内容。");
      }
    }
    localStorage.setItem(storageKey, JSON.stringify(db));
    return saved ?? null;
  };
  return navigator.locks ? navigator.locks.request(storageKey, mutate) : mutate();
}

export function hydrate({parameters, nodes, flows, scripts, releases, administrator}) {
  const cards = Object.values(parameters).map(card => ({...card, version: 1, status: "confirmed"}));
  const byId = Object.fromEntries(cards.map(card => [card.id, card]));
  function hydrateRef(ref) {
    const card = byId[ref.parameter_id];
    return {...ref, parameter_code: card?.code, parameter_version: 1, definition_snapshot: card,
      ...(ref.branch_parameters ? {branch_parameters: Object.fromEntries(
        Object.entries(ref.branch_parameters).map(([code, refs]) => [code, refs.map(hydrateRef)]),
      )} : {})};
  }
  const currentNodes = Object.values(nodes).map(node => ({
    ...node, version: 1, status: "confirmed",
    reanalysis: {...node.reanalysis, parameters: node.reanalysis.parameters.map(hydrateRef)},
  }));
  return {cards, nodes: currentNodes, scripts: Object.values(scripts), releases, administrator,
    flows: Object.values(flows).map(flow => ({...flow, version: 1, sections: flow.directory.map(entry =>
      ({nodes: (entry.kind === "section" ? entry.nodes : [entry]).map(ref => ({...ref, node_version: 1}))}))})),
  };
}

export const readWorkspace = async () => hydrate(await request("/workspace"));

export function saveDefinition(kind, record, saved, remove = false) {
  const href = "/definitions/" + kind + (saved ? "/" + encodeURIComponent(saved.id) : "");
  if (remove) return request(href + "?revision=" + saved.revision, {method: "DELETE"});
  return request(href, {method: saved ? "PUT" : "POST", data: {...record, revision: saved?.revision}});
}
