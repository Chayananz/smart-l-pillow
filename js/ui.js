/* Small DOM helpers. Text is always inserted as text nodes (no HTML injection). */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "value") e.value = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}
const set = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
function toast(msg, bad) { const t = document.getElementById("toast"); t.textContent = msg; t.className = "show" + (bad ? " bad" : ""); clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ""), 4000); }
const run = async (fn) => { try { return await fn(); } catch (e) { console.error(e); toast(e.message || "เกิดข้อผิดพลาด", true); } };
const fmt = (d) => (d ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(d)) : "-");
const fmtDate = (d) => (d ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium" }).format(new Date(d)) : "-");
function dur(ms) { const s = Math.floor(Math.abs(ms) / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? `${hh} ชม. ${mm} นาที` : mm ? `${mm} นาที ${s % 60} วิ` : `${s} วินาที`; }
const age = (d) => { if (!d) return "-"; const b = new Date(d), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a + " ปี"; };
const card = (title, ...body) => h("section", { class: "card" }, title ? h("h3", {}, title) : null, ...body);
const empty = (t) => h("div", { class: "empty" }, t);
const badge = (t, c) => h("span", { class: "badge " + (c || "") }, t);
function table(heads, rows, none) {
  if (!rows.length) return empty(none || "ยังไม่มีข้อมูล");
  return h("div", { class: "scroll" }, h("table", { class: "stack" }, h("thead", {}, h("tr", {}, heads.map((x) => h("th", {}, x)))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { "data-label": heads[i] || null }, c)))))));
}

/* form([{n,label,type,options:[[value,label]],required,min,max,step,wide}], submitLabel, onSubmit(data, formEl), values) */
function form(fields, submit, onSubmit, values = {}) {
  const inputs = {};
  const rows = fields.map((f) => {
    let el; const val = values[f.n] ?? f.def ?? "";
    const a = { name: f.n, required: f.required, min: f.min, max: f.max, step: f.step, placeholder: f.ph, maxlength: f.maxlength };
    if (f.type === "select") { el = h("select", a, f.options.map(([v, l]) => h("option", { value: v }, l))); el.value = String(val); if (el.selectedIndex < 0) el.selectedIndex = 0; }
    else if (f.type === "textarea") el = h("textarea", { ...a, rows: 3 }, String(val));
    else if (f.type === "checkbox") { el = h("input", { ...a, type: "checkbox" }); el.checked = !!val; }
    else if (f.type === "file") el = h("input", { ...a, type: "file", accept: "image/jpeg,image/png,image/webp" });
    else el = h("input", { ...a, type: f.type || "text", value: val });
    inputs[f.n] = el;
    return h("label", { class: "field" + (f.wide ? " wide" : "") + (f.type === "checkbox" ? " check" : "") }, f.type === "checkbox" ? [el, h("span", {}, f.label)] : [h("span", {}, f.label + (f.required ? " *" : "")), el]);
  });
  const btn = h("button", { class: "btn primary", type: "submit" }, submit);
  const el = h("form", { class: "grid-form" }, rows, h("div", { class: "wide" }, btn));
  el.addEventListener("submit", async (ev) => {
    ev.preventDefault(); btn.disabled = true;
    const data = {};
    for (const f of fields) {
      const i = inputs[f.n];
      if (f.type === "checkbox") data[f.n] = i.checked;
      else if (f.type === "file") data[f.n] = i.files[0] || null;
      else { const v = i.value.trim(); data[f.n] = v === "" ? null : f.type === "number" || f.num ? Number(v) : v; }
    }
    await run(() => onSubmit(data, el));
    btn.disabled = false;
  });
  return el;
}

/* shrink photos before upload */
async function shrink(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error("ภาพใหญ่เกิน 12 MB");
  const img = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = h("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.8));
}
async function showPhoto(path) {
  await run(async () => {
    const url = await DB.photoUrl(path);
    const box = h("div", { class: "lightbox", onclick: () => box.remove() }, h("img", { src: url, alt: "ภาพประกอบการดูแล" }), h("button", { class: "btn" }, "ปิด"));
    document.body.append(box);
  });
}
const photoBtn = (path, label) => (path ? h("button", { class: "btn small", type: "button", onclick: () => showPhoto(path) }, label || "ดูภาพ") : null);

/* line chart: series [{name,color,points:[[ms,value]]}] */
function lineChart(series, { max, from, to, threshold } = {}) {
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return empty("ยังไม่มีข้อมูลในช่วงนี้");
  // a narrower drawing on phones keeps the axis text readable
  const NS = "http://www.w3.org/2000/svg", W = window.innerWidth < 600 ? 360 : 720, H = 200, L = 44, R = 10, T = 10, B = 26;
  const s = (tag, a, text) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; return e; };
  const x0 = from ?? Math.min(...pts.map((p) => p[0])), x1 = to ?? Math.max(...pts.map((p) => p[0]));
  const top = max ?? Math.max(1, Math.ceil(Math.max(...pts.map((p) => p[1])) * 1.15));
  const x = (t) => (x1 === x0 ? (L + W - R) / 2 : L + ((t - x0) / (x1 - x0)) * (W - L - R)), y = (v) => T + (1 - v / top) * (H - T - B);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img" });
  for (let i = 0; i <= 4; i++) { const v = (top * i) / 4; svg.append(s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "gridline" }), s("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, top > 20 ? Math.round(v) : v.toFixed(1))); }
  const long = x1 - x0 > 36 * 3600000;
  const tf = new Intl.DateTimeFormat("th-TH", long ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" });
  [0, 0.5, 1].forEach((k) => svg.append(s("text", { x: x(x0 + (x1 - x0) * k), y: H - 8, "text-anchor": k === 0 ? "start" : k === 1 ? "end" : "middle" }, tf.format(x0 + (x1 - x0) * k))));
  if (threshold) svg.append(s("line", { x1: L, x2: W - R, y1: y(threshold), y2: y(threshold), class: "threshold" }));
  series.forEach((se) => {
    if (se.points.length > 1) svg.append(s("polyline", { points: se.points.map((p) => x(p[0]) + "," + y(p[1])).join(" "), fill: "none", stroke: se.color, "stroke-width": 2 }));
    if (se.points.length < 60) se.points.forEach((p) => svg.append(s("circle", { cx: x(p[0]), cy: y(p[1]), r: 3, fill: se.color })));
  });
  return h("div", {}, h("div", { class: "legend" }, series.map((se) => h("span", {}, h("i", { style: "background:" + se.color }), se.name))), svg);
}
