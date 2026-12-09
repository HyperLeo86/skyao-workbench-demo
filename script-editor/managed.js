import {$, btn, esc, icon, labeled, opt} from "../parameter-editor/workbench-ui.js";
import {request, saveDefinition} from "../parameter-editor/workbench-api.js";

const purposes = [["drawing", "绘图脚本"], ["analysis", "分析脚本"]];
let scripts = [], saved = null, busy = false;

export async function mountScripts() {
  document.querySelector("main").innerHTML = `<div class="page-head"><h1>脚本管理</h1></div>
    <div class="workspace-grid">
      <aside class="panel library" aria-label="脚本库">
        <div class="library-heading"><span class="icon-box">${icon("library")}</span><h2>脚本库</h2><span id="script-count" class="count"></span></div>
        <button id="script-new" class="btn new-button" disabled>＋ 新增脚本</button>
        <div class="filters"><input id="script-query" type="search" aria-label="搜索脚本" placeholder="搜索脚本"></div>
        <div id="script-list"></div></aside>
      <section class="panel v2-workbench">
        <p id="script-issue" class="v2-feedback" role="alert" hidden></p><p id="script-notice" class="hint" role="status" hidden></p>
        <form id="script-form" hidden></form>
        <p id="script-empty" class="empty">选择已有脚本或新增脚本。</p>
      </section>
    </div>`;
  $("script-new").onclick = () => choose(null);
  $("script-query").oninput = list;
  $("script-list").onclick = event => {
    const key = event.target.closest("[data-script]")?.dataset.script;
    if (key) choose(scripts.find(item => item.id === key));
  };
  $("script-form").onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    message("script-issue", "");
    const form = new FormData(event.currentTarget);
    try {
      const file = form.get("file");
      const input = {name: form.get("name"), purpose: form.get("purpose"), description: form.get("description"),
        filename: file?.size ? file.name : saved?.filename ?? form.get("filename")};
      if (file?.size > 262144) throw new Error("请选择 256 KiB 以内的文本脚本。");
      if (file?.size) input.content = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
      else if (form.get("content")?.trim()) input.content = form.get("content");
      const item = await saveDefinition("scripts", input, saved);
      await refresh(item.id);
      message("script-notice", "脚本已保存。");
    } catch (error) { message("script-issue", error.message); }
    finally { busy = false; }
  };
  $("script-form").onclick = async event => {
    if (!event.target.closest('[data-action="delete-script"]') || busy || !saved ||
        !window.confirm("删除此脚本定义？历史版本使用的文件仍会保留。")) return;
    busy = true;
    try {
      await saveDefinition("scripts", null, saved, true);
      await refresh();
      message("script-notice", "脚本已删除。");
    } catch (error) { message("script-issue", error.message); }
    finally { busy = false; }
  };
  try { await refresh(); $("script-new").disabled = false; }
  catch (error) { message("script-issue", error.message); }
}

function message(id, text) { $(id).hidden = !text; $(id).textContent = text; }
function list() {
  const query = $("script-query").value.trim().toLowerCase();
  $("script-count").textContent = scripts.length;
  $("script-list").innerHTML = scripts.filter(item => item.name.toLowerCase().includes(query)).map(item =>
    `<button class="library-item" type="button" data-script="${esc(item.id)}" ${item.id === saved?.id ? 'aria-current="true"' : ""}>
        <span class="icon-box">${icon(item.purpose === "drawing" ? "chart" : "form")}</span>
        <span class="item-label"><strong>${esc(item.name)}</strong></span></button>`).join("") ||
    '<p class="empty">暂无符合条件的脚本。</p>';
}
async function refresh(id) {
  scripts = await request("/definitions/scripts");
  const current = scripts.find(item => item.id === id) ?? scripts[0];
  if (current) choose(current);
  else { saved = null; $("script-form").hidden = true; $("script-empty").hidden = false; list(); }
}
async function choose(item) {
  saved = item;
  list();
  message("script-issue", "");
  message("script-notice", "");
  const form = $("script-form");
  form.hidden = false;
  $("script-empty").hidden = true;
  form.innerHTML = `<div class="v2-heading"><span class="icon-box">${icon("form")}</span><h2>${esc(item?.name || "新增脚本")}</h2></div>
    <p class="hint">脚本用于登记引用，实际执行尚未接通。</p>
    <div class="v2-definition field-row">
      ${labeled("脚本名称", `<input required name="name" maxlength="240" value="${esc(item?.name)}">`)}
      ${labeled("用途", `<select name="purpose">${opt(purposes, item?.purpose ?? "drawing")}</select>`)}
      ${labeled("说明", `<textarea name="description" rows="2">${esc(item?.description)}</textarea>`)}
      ${labeled("上传文本文件", '<input type="file" name="file">')}
      ${!item ? labeled("文本文件名", '<input name="filename" placeholder="粘贴内容时填写文件名">') : ""}
      ${labeled(item ? "替换脚本文本（选填）" : "或粘贴脚本文本", '<textarea name="content" rows="5" spellcheck="false"></textarea>')}
    </div>
    ${item ? ` <p class="hint">已登记 ${esc(item.filename)}</p><p id="script-impact" class="hint"></p>` : ""}
    <footer class="v2-actions">${item ? btn("delete-script", "删除脚本", "subtle danger", "minus") : "<span></span>"}
      <button class="btn primary" type="submit">保存脚本</button></footer>`;
  if (item) {
    try {
      const impact = await request("/definitions/scripts/" + encodeURIComponent(item.id) + "/impact");
      if (saved?.id === item.id) {
        $("script-impact").textContent = impact.nodes.length
          ? "引用节点 · " + impact.nodes.map(node => node.name).join("、") + (impact.flows.length ? "；关联流程 · " + impact.flows.map(flow => flow.name).join("、") : "")
          : "当前无节点引用。";
        form.querySelector("[data-action=delete-script]").disabled = Boolean(impact.nodes.length);
      }
    } catch (error) { if (saved?.id === item.id) message("script-issue", error.message); }
  }
}
