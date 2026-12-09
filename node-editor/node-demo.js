import {addResult, definition, makeReference, newNode} from "./node-model.js";
import {addEntry, newFlow, newSection} from "../flow-editor/flow-model.js";

export async function loadNodeDemo() {
  const response = await fetch(new URL("../parameter-editor/parameters.json", import.meta.url));
  if (!response.ok) throw new Error("无法读取演示参数。");
  const cards = (await response.json()).map(card => ({...card, status: "confirmed"}));
  const branch = {
    id: "demo-filter", code: "filter_method", name: "筛选方式", type: "branch", version: 1,
    status: "confirmed", description: "",
    config: {mode: "single", default: "threshold", options: [
      {name: "按统计阈值", code: "threshold"}, {name: "按基因数量", code: "quantity"},
    ]},
  };
  cards.push(branch);
  const reference = code => makeReference(cards.find(card => card.code === code));

  function node(id, name, description, results) {
    const node = {...newNode(), id, name, description, status: "confirmed", revision: 1};
    for (const [type, name, options] of results) Object.assign(addResult(node, type), {name}, options);
    return node;
  }
  const script = (ref, source = "") => ({source_table_id: source, script_refs: [ref], default_script_ref: ref});
  const comparison = node("N-REHEARSAL-08", "比较对结果", "汇总差异结果，并按阈值或数量重新筛选。", [
    ["table", "差异结果表"], ["image", "差异结果图"], ["render", "表达热图", script("render.heatmap")],
  ]);
  comparison.reanalysis = {
    mode: "local", handler_ref: "", integration_status: "not_connected",
    parameters: [reference("comparison_ids"), {
      ...reference("filter_method"), required: true, branch_parameters: {
        threshold: [reference("p_value_cutoff")], quantity: [reference("gene_count_range")],
      },
    }],
  };

  const pca = node("N-REHEARSAL-06", "PCA 展示", "对照演练模板里的坐标表和 PCA 图。", [
    ["table", "PCA 坐标表"], ["render", "PCA 图", script("render.pca", "T1")],
  ]);
  const heatmap = node("N-REHEARSAL-07", "热图展示", "查看数值矩阵、样本注释与热图的历史引用配置。", [
    ["table", "数值矩阵"], ["table", "样本注释"], ["render", "表达热图", script("heatmap", "T1")],
  ]);
  const nodes = [comparison, pca, heatmap].map(node => ({...definition(node), revision: node.revision}));
  const flow = {...newFlow(), id: "F-REHEARSAL", name: "结果投送演练模板", status: "confirmed", revision: 1};
  for (const [index, title] of ["差异结果", "主成分分析", "聚类展示"].entries()) {
    const section = newSection(flow);
    section.title = title;
    addEntry(flow, section, nodes[index]);
  }
  return {nodes, cards, flows: [flow]};
}
