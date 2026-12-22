/* Pages. Each page: async (root, ctx) => optional refresh function (called every few seconds). */
const RESULT = { turned: "ตรวจแล้ว ปรับท่านอนเรียบร้อย", no_turn_needed: "ตรวจแล้ว ไม่จำเป็นต้องปรับท่า", escalated: "ส่งต่อพยาบาลหัวหน้าเวร" };
const resultText = (r) => (r.result === "escalated" && r.recorder_role === "patient" ? "ขอให้พยาบาลช่วยดู" : RESULT[r.result]);
const SENSORS = [["back", "หลัง", "#2f6fd0"], ["sacrum", "ก้นกบ", "#d9484a"], ["knee", "เข่า", "#12936f"], ["ankle", "ตาตุ่ม", "#c2408a"]];

async function sensorSnapshot(pid, devices, s) {
  const now = Date.now();
  return SENSORS.map(([key, label]) => {
    const d = devices.find((x) => x.patient_id === pid && x.kind === (key === "ankle" ? "foot" : "body"));
    if (!d) return { key, label, level: "off", text: "ยังไม่ผูกอุปกรณ์" };
    if (!d.last_seen || now - Date.parse(d.last_seen) > s.offline_sec * 1000) return { key, label, level: "off", text: "ออฟไลน์", value: null };
    const value = d.latest[key];
    if (value === undefined) return { key, label, level: "off", text: "ไม่มีค่า" };
    const since = d.state[key];
    const high = value >= s.pressure_on;
    return { key, label, value, level: high ? "warn" : "ok", text: high ? "มีแรงกด" + (since ? " " + dur(now - Date.parse(since)) : "") : "ไม่มีแรงกด" };
  });
}
const tiles = (snap) => h("div", { class: "tiles" }, snap.map((t) => h("div", { class: "tile " + t.level }, h("small", {}, t.label), h("strong", {}, t.value ?? "—"), h("span", {}, t.text))));
const turnText = (p) => { const d = Date.parse(p.turn_due_at) - Date.now(); return d > 0 ? badge("พลิกตัวในอีก " + dur(d), "ok") : badge("เลยเวลาพลิกตัว " + dur(d), "bad"); };
const alertList = (alerts, patients, ctx, refresh) => table(["เวลา", "ผู้ป่วย", "การแจ้งเตือน", "สถานะ", ""], alerts.map((a) => {
  const p = patients.find((x) => x.id === a.patient_id);
  return [fmt(a.created_at), p ? p.full_name : "-", a.message,
    a.resolved_at ? badge("ดูแลแล้ว: " + (a.resolved_by || ""), "ok") : h("div", { class: "row" }, a.escalated ? badge(ctx.nurse ? "ส่งต่อหัวหน้าเวรแล้ว" : "รอพยาบาลดู", "warn") : badge("รอการดูแล", "bad"),
      ctx.canEdit ? [h("button", { class: "btn small primary", onclick: () => ctx.turned(a.patient_id) }, "พลิกตัวแล้ว"),
        h("button", { class: "btn small", onclick: () => ctx.go("records", a.patient_id) }, "บันทึกการดูแล")] : null),
    ctx.canEdit ? h("button", { class: "btn small danger", title: "ลบการแจ้งเตือนนี้", onclick: () => confirm("ลบการแจ้งเตือนนี้?") && run(async () => { await DB.remove("alerts", a.id); await refresh(); }) }, "✕") : null];
}), "ไม่มีการแจ้งเตือน");

// who made an entry; family entries are marked so nurses can spot them
const who = (name, role) => (name ? h("div", { class: "row" }, name, role === "patient" ? badge("ญาติ/ผู้ป่วย", "warn") : null) : "-");
const hnError = (ctx) => (e) => { throw /patients_hn_key|HN นี้/.test(e.message) ? new Error("เลข HN นี้มีอยู่แล้ว" + (ctx.nurse ? "" : " ถ้าเป็นผู้ป่วยคนเดียวกัน ให้แจ้งพยาบาลผูกบัญชีแทน")) : e; };

function patientFields(nurses) {   // nurses = list for staff, null for the family form
  const staff = !!nurses;
  return [{ n: "full_name", label: "ชื่อ-นามสกุลผู้ป่วย", required: true }, { n: "age", label: "อายุ (ปี)", type: "number", min: 0, max: 150 },
    { n: "gender", label: "เพศ", type: "select", options: [["", "ไม่ระบุ"], ["ชาย", "ชาย"], ["หญิง", "หญิง"]] },
    { n: "weight_kg", label: "น้ำหนัก (กก.)", type: "number", min: 0, max: 500, step: 0.1 }, { n: "height_cm", label: "ส่วนสูง (ซม.)", type: "number", min: 0, max: 300, step: 0.1 },
    { n: "admitted_on", label: "วันที่เริ่มใช้งาน", type: "date" }, { n: "wound_site", label: "ตำแหน่งแผลกดทับ", type: "select", options: [["", "เลือกตำแหน่ง"], ...["ก้นกบ", "หลัง", "หลังเข่า", "ส้นเท้าซ้าย", "ส้นเท้าขวา", "ตาตุ่มซ้าย", "ตาตุ่มขวา", "สะโพกซ้าย", "สะโพกขวา", "ข้อศอก", "ท้ายทอย", "อื่น ๆ"].map((x) => [x, x])] },
    { n: "wound_stage", label: "ระดับความรุนแรง", type: "select", options: [["", "ไม่มี / ไม่ระบุ"], ...STAGES.map((x) => [x, x])] },
    ...(staff ? [{ n: "assigned_nurse", label: "พยาบาลผู้ดูแล", type: "select", options: [["", "ยังไม่มอบหมาย"], ...nurses] },
      { n: "turn_interval_min", label: "รอบพลิกตัว (นาที) ใช้ 1 เมื่อทดสอบ", type: "number", min: 1, max: 720, required: true, def: 120 },
      { n: "status", label: "สถานะ", type: "select", def: "active", options: [["active", "กำลังดูแล"], ["inactive", "ระงับ"]] }] : []),
    { n: "diagnosis", label: "การวินิจฉัย / โรคประจำตัว", type: "textarea", wide: true }];
}

async function relativesCard(p, ctx, onLinked) {
  const box = h("div"); const TYPE = { primary: "ผู้ดูแลหลัก", secondary: "ผู้ดูแลรอง", none: "ญาติ" };
  const reload = async () => set(box, table(["ชื่อ", "ความสัมพันธ์", "โทรศัพท์", "บทบาท", ""], (await DB.list("relatives", { eq: { patient_id: p.id } })).map((r) => [r.full_name, r.relationship || "-", r.phone || "-", TYPE[r.caregiver_type],
    h("button", { class: "btn small danger", onclick: () => confirm("ลบข้อมูลนี้?") && run(async () => { await DB.remove("relatives", r.id); await reload(); }) }, "ลบ")])));
  await reload();
  return card("ญาติและผู้ดูแล", box,
    form([{ n: "full_name", label: "ชื่อ-นามสกุล", required: true }, { n: "relationship", label: "ความสัมพันธ์กับผู้ป่วย" }, { n: "phone", label: "เบอร์โทรศัพท์", type: "tel" }, { n: "caregiver_type", label: "บทบาท", type: "select", def: "primary", options: Object.entries(TYPE) }], "เพิ่มญาติ/ผู้ดูแล",
      async (d, f) => { await DB.insert("relatives", { ...d, patient_id: p.id }); f.reset(); await reload(); }),
    ctx.nurse ? [h("h4", {}, "ผูกบัญชีเข้าสู่ระบบของผู้ป่วย" + (p.user_id ? " (ผูกแล้ว)" : "")),
      form([{ n: "email", label: "อีเมลที่ผู้ป่วยใช้สมัคร", type: "email", required: true }], "ผูกบัญชี", async (d) => { await DB.rpc("link_patient_account", { p_patient: p.id, p_email: d.email }); toast("ผูกบัญชีแล้ว"); await onLinked(); })] : null);
}

// family view of the patients page: one record, their own
async function myPatient(root, ctx) {
  const p = ctx.patient;
  const f = form(patientFields(null), p ? "บันทึกการแก้ไข" : "บันทึกข้อมูลผู้ป่วย", async (d) => {
    await (p ? DB.update("patients", p.id, d) : DB.insert("patients", d)).catch(hnError(ctx));
    toast("บันทึกข้อมูลผู้ป่วยแล้ว"); await ctx.reloadPatients(); ctx.go("patients");
  }, p || {});
  set(root, card(p ? "ข้อมูลผู้ป่วย: " + p.full_name : "กรอกข้อมูลผู้ป่วย",
    h("p", { class: "note" }, p ? "รอบพลิกตัวและพยาบาลผู้ดูแล ตั้งโดยพยาบาล" : "ถ้าพยาบาลลงทะเบียนผู้ป่วยไว้แล้ว ไม่ต้องกรอกใหม่ ให้แจ้งพยาบาลผูกอีเมลของคุณ"), f),
    p ? await relativesCard(p, ctx) : null);
}

// what family accounts recorded lately, newest first, for nurses to follow up
async function familyFeed(ctx) {
  const mine = (t, order) => DB.list(t, { eq: { recorder_role: "patient" }, order, limit: 15 });
  const [records, wounds, braden, added, done, patients] = await Promise.all([mine("nursing_records", "assessed_at"), mine("wounds", "assessed_at"), mine("braden", "assessed_at"), mine("schedules", "created_at"),
    DB.list("schedules", { eq: { done_role: "patient" }, order: "done_at", limit: 15 }), DB.list("patients")]);
  const item = (at, pid, name, text, page, urgent) => ({ at, pid, name, text, page, urgent });
  const items = [
    ...records.map((r) => item(r.assessed_at, r.patient_id, r.nurse_name, "บันทึกการดูแล: " + resultText(r) + (r.note ? " · " + r.note : ""), "records", r.result === "escalated")),
    ...wounds.filter((r) => !r.deleted_at).map((r) => item(r.assessed_at, r.patient_id, r.recorder_name, `ประเมินแผล: ${r.location} · ${r.stage}`, "wounds")),
    ...braden.map((r) => item(r.assessed_at, r.patient_id, r.recorder_name, `ประเมินความเสี่ยงแผลกดทับ: ${r.total} คะแนน`, "braden")),
    ...added.map((r) => item(r.created_at, r.patient_id, r.recorder_name, "เพิ่มตารางการดูแล: " + r.task, "schedules")),
    ...done.map((r) => item(r.done_at, r.patient_id, r.done_by, "ทำตามตารางแล้ว: " + r.task, "schedules")),
    ...patients.filter((p) => p.family_at).map((p) => item(p.family_at, p.id, p.family_name, "กรอก/แก้ไขข้อมูลผู้ป่วย", "patients"))
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 15);
  return table(["เวลา", "ผู้ป่วย", "ผู้บันทึก", "รายการ", ""], items.map((i) => [fmt(i.at), patients.find((p) => p.id === i.pid)?.full_name || "-", i.name || "-",
    h("div", { class: "row" }, i.urgent ? badge("ขอให้พยาบาลดู", "bad") : null, i.text),
    h("button", { class: "btn small", onclick: () => ctx.go(i.page, i.pid) }, "ดู")]), "ยังไม่มีบันทึกจากญาติ");
}

const PAGES = {
  async overview(root, ctx) {
    const stats = h("div", { class: "stats" }), cards = h("div", { class: "cards" }), alerts = h("div");
    const family = h("div"); let ticks = 0;
    set(root, stats, cards, card("การแจ้งเตือนที่ยังไม่ได้ดูแล", alerts), ctx.familyOn ? card("บันทึกล่าสุดจากญาติ / ผู้ป่วย", family) : null);
    const logins = await DB.count("access_log");
    const refresh = async () => {
      const [patients, devices, [s], open] = await Promise.all([DB.list("patients", { eq: { status: "active" }, order: "full_name", asc: true }), DB.list("devices"), DB.list("settings"), DB.list("alerts", { isNull: ["resolved_at"], order: "created_at" })]);
      const online = devices.filter((d) => d.last_seen && Date.now() - Date.parse(d.last_seen) <= s.offline_sec * 1000).length;
      const stat = (n, l) => h("div", { class: "stat" }, h("strong", {}, n), h("span", {}, l));
      set(stats, stat(patients.length, "ผู้ป่วยในระบบ"), stat(new Set(open.map((a) => a.patient_id)).size, "ผู้ป่วยที่ต้องดูแล"), stat(`${online}/${devices.length}`, "อุปกรณ์ออนไลน์"), stat(logins, "ครั้งที่เข้าใช้งาน"));
      const list = await Promise.all(patients.map(async (p) => {
        const mine = open.filter((a) => a.patient_id === p.id);
        return h("button", { class: "patient-card" + (mine.length ? " alerting" : ""), onclick: () => ctx.go("monitor", p.id) },
          h("div", { class: "row between" }, h("strong", {}, p.full_name), mine.length ? badge(mine.length + " แจ้งเตือน", "bad") : badge("ปกติ", "ok")),
          h("small", {}, `อายุ ${p.age ?? "-"} ปี · ${p.gender || "-"}`), turnText(p), tiles(await sensorSnapshot(p.id, devices, s)));
      }));
      set(cards, list.length ? list : empty("ยังไม่มีผู้ป่วย เพิ่มได้ที่เมนูข้อมูลผู้ป่วย"));
      set(alerts, alertList(open, patients, ctx, refresh));
      if (ctx.familyOn && ticks++ % 5 === 0) set(family, await familyFeed(ctx));
    };
    await refresh(); return refresh;
  },

  async monitor(root, ctx) {
    const p0 = ctx.patient; const live = h("div"), trend = h("div"); let hours = 24;
    const ranges = [[24, "24 ชั่วโมง"], [168, "7 วัน"], [720, "30 วัน"]];
    const tabs = h("div", { class: "row" });
    const drawTrend = async () => {
      set(tabs, ranges.map(([v, l]) => h("button", { class: "btn small" + (v === hours ? " primary" : ""), onclick: () => { hours = v; run(drawTrend); } }, l)));
      const [rows, [s]] = await Promise.all([DB.rpc("sensor_trend", { p_patient: p0.id, p_hours: hours }), DB.list("settings")]);
      set(trend, SENSORS.map(([k, label, color]) => h("div", {}, h("h4", {}, label + " (ค่าดิบ)"),
        lineChart([{ name: label, color, points: rows.filter((r) => r[k] !== null).map((r) => [Date.parse(r.at), Number(r[k])]) }], { max: 4095, from: Date.now() - hours * 3600000, to: Date.now(), threshold: s.pressure_on }))));
    };
    set(root, live, DB.mode === "demo" && ctx.nurse ? simulator(p0) : null, card("แนวโน้มค่าเซ็นเซอร์ย้อนหลัง", tabs, trend));
    const refresh = async () => {
      const [[p], devices, [s], open] = await Promise.all([DB.list("patients", { eq: { id: p0.id } }), DB.list("devices", { eq: { patient_id: p0.id } }), DB.list("settings"), DB.list("alerts", { eq: { patient_id: p0.id }, isNull: ["resolved_at"], order: "created_at" })]);
      set(live, card(`${p.full_name} · อายุ ${p.age ?? "-"} ปี / ${p.gender || "-"}`,
        h("div", { class: "row between" }, turnText(p), h("small", {}, `รอบพลิกตัว ${p.turn_interval_min} นาที · พลิกล่าสุด ${fmt(p.last_turn_at)}`)),
        tiles(await sensorSnapshot(p.id, devices, s)),
        h("p", { class: "note" }, "ตัวเลขเป็นค่าดิบจากเซ็นเซอร์ (0–4095) ยังไม่ได้สอบเทียบ และไม่ใช่การประเมินทางการแพทย์")),
        card("การแจ้งเตือน", alertList(open, [p], ctx, refresh)));
    };
    await refresh(); await drawTrend();
    let n = 0; return async () => { await refresh(); if (++n % 10 === 0) await drawTrend(); };
  },

  async alerts(root, ctx) {
    const box = h("div"); set(root, card("ประวัติการแจ้งเตือน", box));
    const refresh = async () => { const [a, p] = await Promise.all([DB.list("alerts", { order: "created_at", limit: 100 }), DB.list("patients")]); set(box, alertList(a, p, ctx, refresh)); };
    await refresh(); return refresh;
  },

  async patients(root, ctx) {
    if (!ctx.nurse) return myPatient(root, ctx);
    const list = h("div"), editor = h("div"); const search = h("input", { type: "search", placeholder: "ค้นหาชื่อผู้ป่วย" });
    let all = [];
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      set(list, table(["ชื่อ", "อายุ / เพศ", "น้ำหนัก/ส่วนสูง", "แผล", "สถานะ", ""], all.filter((p) => !q || p.full_name.toLowerCase().includes(q)).map((p) => [
        p.full_name, `${p.age ?? "-"} ปี / ${p.gender || "-"}`, `${p.weight_kg ?? "-"} กก. / ${p.height_cm ?? "-"} ซม.`, [p.wound_site, p.wound_stage].filter(Boolean).join(" ") || "-",
        badge(p.status === "active" ? "กำลังดูแล" : "ระงับ", p.status === "active" ? "ok" : ""),
        h("button", { class: "btn small", onclick: () => run(() => edit(p)) }, "แก้ไข")])));
    };
    const load = async () => { all = await DB.list("patients", { order: "full_name", asc: true }); draw(); };
    search.addEventListener("input", draw);
    async function edit(p) {
      const nurses = (await DB.list("profiles")).filter((n) => n.role !== "patient").map((n) => [n.id, n.full_name || n.email]);
      const f = form(patientFields(nurses), p ? "บันทึกการแก้ไข" : "เพิ่มผู้ป่วย", async (d) => {
        await (p ? DB.update("patients", p.id, d) : DB.insert("patients", d)).catch(hnError(ctx));
        toast("บันทึกข้อมูลผู้ป่วยแล้ว"); set(editor); await ctx.reloadPatients(); await load();
      }, p || {});
      set(editor, card(p ? "แก้ไข " + p.full_name : "เพิ่มผู้ป่วยใหม่", f, h("button", { class: "btn", onclick: () => set(editor) }, "ปิด")), p ? await relativesCard(p, ctx, load) : null);
      editor.scrollIntoView({ behavior: "smooth" });
    }
    set(root, card("ทะเบียนผู้ป่วย", h("div", { class: "row between" }, search, h("button", { class: "btn primary", onclick: () => run(() => edit(null)) }, "+ เพิ่มผู้ป่วย")), list), editor);
    await load();
  },

  async records(root, ctx) {
    const p = ctx.patient, history = h("div");
    const load = async () => set(history, table(["วันและเวลา", "ผู้บันทึก", "ผลการประเมิน", "การดูแล", "บันทึก", "ภาพ"], (await DB.list("nursing_records", { eq: { patient_id: p.id }, order: "assessed_at" })).map((r) => [
      fmt(r.assessed_at), who(r.nurse_name, r.recorder_role), resultText(r) + (r.position ? ` (${r.position})` : ""),
      [r.dressing && "ทำแผล/เปลี่ยนวัสดุปิดแผล", r.skin_care && "ดูแลผิวหนัง", r.relief_device && "ใช้อุปกรณ์ลดแรงกด"].filter(Boolean).join(", ") || "-",
      r.note || "-", photoBtn(r.photo_path) || "-"]), "ยังไม่มีประวัติการดูแล"));
    const f = ctx.canEdit ? card("บันทึกการดูแล: " + p.full_name, ctx.nurse ? null : h("p", { class: "note" }, "พยาบาลจะเห็นบันทึกเมื่อเปิดเว็บ หากเร่งด่วนให้โทรหาเจ้าหน้าที่โดยตรง"), form([
      { n: "result", label: "ผลการตรวจประเมิน", type: "select", required: true, wide: true, options: [["", "เลือกผล"], ...Object.entries(RESULT).map(([v, l]) => [v, v === "escalated" && !ctx.nurse ? "ขอให้พยาบาลช่วยดู" : l])] },
      { n: "position", label: "ท่านอนหลังปรับ", type: "select", options: [["", "ไม่ระบุ"], ...["ตะแคงซ้าย", "ตะแคงขวา", "นอนหงาย", "กึ่งนั่ง"].map((x) => [x, x])] },
      { n: "dressing", label: "ทำแผล / เปลี่ยนวัสดุปิดแผล", type: "checkbox" },
      { n: "skin_care", label: "ดูแลผิวหนัง", type: "checkbox" }, { n: "relief_device", label: "ใช้อุปกรณ์ลดแรงกดทับ", type: "checkbox" },
      { n: "note", label: "บันทึกการติดตามผล", type: "textarea", wide: true }, { n: "photo", label: "ภาพยืนยันการดูแล", type: "file", wide: true }], "บันทึก",
      async (d, el) => {
        const { photo, ...row } = d;
        if (photo) row.photo_path = await DB.upload(p.id, await shrink(photo));
        await DB.insert("nursing_records", { ...row, patient_id: p.id }); el.reset(); toast("บันทึกการดูแลแล้ว"); await load();
      })) : null;
    set(root, f, card("ประวัติการดูแล", history)); await load();
  },

  async wounds(root, ctx) {
    const p = ctx.patient, chart = h("div"), history = h("div");
    const load = async () => {
      const rows = await DB.list("wounds", { eq: { patient_id: p.id }, isNull: ["deleted_at"], order: "assessed_at" });
      const sites = [...new Set(rows.map((r) => r.location))];
      set(chart, sites.length ? sites.map((site) => h("div", {}, h("h4", {}, site + " (ซม.)"), lineChart([["length_cm", "ยาว", "#2f6fd0"], ["width_cm", "กว้าง", "#12936f"], ["depth_cm", "ลึก", "#b9770e"]].map(([k, name, color]) => ({ name, color, points: rows.filter((r) => r.location === site && r[k] !== null).map((r) => [Date.parse(r.assessed_at), Number(r[k])]).reverse() }))))) : empty("ยังไม่มีข้อมูลสำหรับกราฟ"));
      set(history, table(["วันที่", "ผู้บันทึก", "ตำแหน่ง / ระดับ", "ยาว×กว้าง×ลึก", "สี / สารคัดหลั่ง / กลิ่น", "ปวด", "ผิวรอบแผล / บันทึก", "ภาพ", ""], rows.map((r) => [
        fmt(r.assessed_at), who(r.recorder_name, r.recorder_role), `${r.location} · ${r.stage}`, `${r.length_cm ?? "-"} × ${r.width_cm ?? "-"} × ${r.depth_cm ?? "-"}`, [r.color, r.exudate, r.odor].map((x) => x || "-").join(" / "), r.pain ?? "-",
        [r.skin_around, r.note, r.treatment].filter(Boolean).join(" · ") || "-", h("div", { class: "row" }, photoBtn(r.photo_close, "ใกล้"), photoBtn(r.photo_overview, "ไกล")),
        ctx.nurse || (ctx.canEdit && r.created_by === ctx.user.id) ? h("button", { class: "btn small danger", onclick: () => confirm("ซ่อนรายการนี้ออกจากประวัติ?") && run(async () => { await DB.update("wounds", r.id, { deleted_at: new Date().toISOString() }); await load(); }) }, "ลบ") : null])));
    };
    const sel = (list) => [["", "ไม่ระบุ"], ...list.map((x) => [x, x])];
    const f = ctx.canEdit ? card("บันทึกผลประเมินแผล: " + p.full_name, form([
      { n: "location", label: "ตำแหน่งแผล", type: "select", required: true, options: [["", "เลือกตำแหน่ง"], ...["ก้นกบ", "หลัง", "หลังเข่า", "ส้นเท้าซ้าย", "ส้นเท้าขวา", "ตาตุ่มซ้าย", "ตาตุ่มขวา", "สะโพกซ้าย", "สะโพกขวา", "ข้อศอก", "ท้ายทอย", "อื่น ๆ"].map((x) => [x, x])] },
      { n: "stage", label: "ระดับแผล", type: "select", required: true, options: [["", "เลือกระดับ"], ...STAGES.map((x) => [x, x])] },
      { n: "length_cm", label: "ความยาว (ซม.)", type: "number", min: 0, max: 100, step: 0.1 }, { n: "width_cm", label: "ความกว้าง (ซม.)", type: "number", min: 0, max: 100, step: 0.1 }, { n: "depth_cm", label: "ความลึก (ซม.)", type: "number", min: 0, max: 100, step: 0.1 },
      { n: "color", label: "สีของแผล", type: "select", options: sel(["ชมพู", "แดง", "เหลือง", "ดำ", "ผสม"]) }, { n: "exudate", label: "สารคัดหลั่ง", type: "select", options: sel(["ไม่มี", "น้อย", "ปานกลาง", "มาก"]) },
      { n: "odor", label: "กลิ่น", type: "select", options: sel(["ไม่มี", "มี"]) }, { n: "pain", label: "ความเจ็บปวด (0–10)", type: "number", min: 0, max: 10, step: 1 },
      { n: "skin_around", label: "สภาพผิวหนังรอบแผล", wide: true }, { n: "note", label: "รายละเอียด", type: "textarea", wide: true }, { n: "treatment", label: "แผนการดูแล", type: "textarea", wide: true },
      { n: "close", label: "ภาพระยะใกล้ (Close-up)", type: "file" }, { n: "overview", label: "ภาพระยะไกล (Overview)", type: "file" }], "บันทึกผลประเมิน",
      async (d, el) => {
        const { close, overview, ...row } = d;
        if (close) row.photo_close = await DB.upload(p.id, await shrink(close));
        if (overview) row.photo_overview = await DB.upload(p.id, await shrink(overview));
        await DB.insert("wounds", { ...row, patient_id: p.id }); el.reset(); toast("บันทึกผลประเมินแล้ว"); await load();
      })) : null;
    set(root, f, card("แนวโน้มขนาดแผล", chart), card("ประวัติแผลและภาพถ่าย", history)); await load();
  },

  async braden(root, ctx) {
    const p = ctx.patient, history = h("div");
    const risk = (t) => (t <= 9 ? ["เสี่ยงสูงมาก", "bad"] : t <= 12 ? ["เสี่ยงสูง", "bad"] : t <= 14 ? ["เสี่ยงปานกลาง", "warn"] : t <= 18 ? ["เสี่ยงเล็กน้อย", "warn"] : ["ไม่พบความเสี่ยง", "ok"]);
    const load = async () => {
      const rows = await DB.list("braden", { eq: { patient_id: p.id }, order: "assessed_at" });
      set(history, table(["วันที่", "ผู้บันทึก", "รับความรู้สึก", "ความชื้น", "กิจกรรม", "เคลื่อนไหว", "โภชนาการ", "รวม", "ระดับ"], rows.map((r) => [fmt(r.assessed_at), who(r.recorder_name, r.recorder_role), r.sensory, r.moisture, r.activity, r.mobility, r.nutrition, r.total, badge(...risk(r.total))])));
    };
    const q = (n, label, opts) => ({ n, label, type: "select", num: true, required: true, wide: true, options: [["", "เลือก"], ...opts.map((o, i) => [i + 1, `${i + 1} - ${o}`])] });
    const f = ctx.canEdit ? card("แบบประเมินความเสี่ยงแผลกดทับ: " + p.full_name, form([
      q("sensory", "การรับความรู้สึก", ["จำกัดทั้งหมด", "จำกัดมาก", "จำกัดเล็กน้อย", "ไม่บกพร่อง"]), q("moisture", "ความเปียกชื้นของผิวหนัง", ["เปียกชื้นตลอดเวลา", "เปียกชื้นบ่อยมาก", "เปียกชื้นเป็นครั้งคราว", "ไม่ค่อยเปียกชื้น"]),
      q("activity", "การทำกิจกรรม", ["อยู่บนเตียงตลอด", "นั่งเก้าอี้ได้", "เดินได้เป็นครั้งคราว", "เดินได้บ่อย"]), q("mobility", "การเคลื่อนไหว", ["เคลื่อนไหวไม่ได้", "จำกัดมาก", "จำกัดเล็กน้อย", "ไม่จำกัด"]),
      q("nutrition", "โภชนาการ", ["แย่มาก", "อาจไม่เพียงพอ", "เพียงพอ", "ดีมาก"])], "บันทึกคะแนน",
      async (d, el) => { const total = d.sensory + d.moisture + d.activity + d.mobility + d.nutrition; await DB.insert("braden", { ...d, total, patient_id: p.id }); el.reset(); toast("บันทึกคะแนนแล้ว"); await load(); })) : null;
    set(root, f, card("ประวัติคะแนน (5–20 ยิ่งต่ำยิ่งเสี่ยง)", history)); await load();
  },

  async schedules(root, ctx) {
    const p = ctx.patient, list = h("div");
    const load = async () => set(list, table(["กำหนดเวลา", "งาน", "รายละเอียด", "ผู้บันทึก", "สถานะ"], (await DB.list("schedules", { eq: { patient_id: p.id }, order: "due_at", asc: true })).map((s) => [fmt(s.due_at), s.task, s.detail || "-", who(s.recorder_name, s.recorder_role),
      s.done_at ? badge("เสร็จ " + fmt(s.done_at) + (s.done_by ? " โดย " + s.done_by : ""), "ok") : ctx.canEdit ? h("button", { class: "btn small primary", onclick: () => run(async () => { await DB.update("schedules", s.id, { done_at: new Date().toISOString() }); await load(); }) }, "ทำแล้ว") : badge("รอดำเนินการ", "warn")]), "ยังไม่มีตารางการดูแล"));
    const f = ctx.canEdit ? card("เพิ่มตารางการดูแล: " + p.full_name, form([{ n: "task", label: "ประเภทงาน", type: "select", options: ["พลิกตะแคงตัว", "ทำแผล / ดูแลผิวหนัง / ประเมินแผล"].map((x) => [x, x]) }, { n: "due_at", label: "กำหนดเวลา", type: "datetime-local", required: true }, { n: "detail", label: "รายละเอียด", wide: true }], "เพิ่ม",
      async (d, el) => { await DB.insert("schedules", { ...d, due_at: new Date(d.due_at).toISOString(), patient_id: p.id }); el.reset(); await load(); })) : null;
    set(root, f, card("ตารางการดูแล", list)); await load();
  },

  async chat(root, ctx) {
    const p = ctx.patient, box = h("div", { class: "chat" }); let last = "";
    const refresh = async () => {
      const rows = (await DB.list("messages", { eq: { patient_id: p.id }, order: "created_at", limit: 100 })).reverse();
      const sig = JSON.stringify(rows.map((m) => [m.id, m.read_at])); if (sig === last) return; last = sig;
      set(box, rows.length ? rows.map((m) => h("div", { class: "bubble" + (m.sender_id === ctx.user.id ? " mine" : "") }, h("small", {}, m.sender_name), h("p", {}, m.body), h("small", {}, fmt(m.created_at) + (m.sender_id === ctx.user.id && m.read_at ? " · อ่านแล้ว" : "")))) : empty("ยังไม่มีข้อความ"));
      box.scrollTop = box.scrollHeight;
      if (rows.some((m) => !m.read_at && m.sender_id !== ctx.user.id)) await DB.rpc("mark_read", { p_patient: p.id });
    };
    set(root, card("แชตทีมดูแล: " + p.full_name, box, form([{ n: "body", label: "ข้อความ", required: true, wide: true, maxlength: 2000 }], "ส่ง", async (d, el) => { await DB.insert("messages", { patient_id: p.id, body: d.body }); el.reset(); await refresh(); }),
      h("p", { class: "note" }, "ไม่ใช่ช่องทางฉุกเฉิน หากมีเหตุเร่งด่วนให้โทรหาเจ้าหน้าที่โดยตรง")));
    await refresh(); return refresh;
  },

  async devices(root, ctx) {
    const list = h("div"), key = h("div");
    const refresh = async () => {
      const [d, [s]] = await Promise.all([DB.list("devices", { order: "id", asc: true }), DB.list("settings")]);
      set(list, table(["รหัส", "ชนิด", "ผู้ป่วย", "ล่าสุด", "ค่าล่าสุด", ""], d.map((x) => [x.id, x.kind === "body" ? "หมอนตัว L" : "หมอนเท้า", ctx.patients.find((p) => p.id === x.patient_id)?.full_name || "-",
        h("div", {}, badge(x.last_seen && Date.now() - Date.parse(x.last_seen) <= s.offline_sec * 1000 ? "ออนไลน์" : "ออฟไลน์", x.last_seen && Date.now() - Date.parse(x.last_seen) <= s.offline_sec * 1000 ? "ok" : ""), " ", fmt(x.last_seen)),
        Object.entries(x.latest || {}).filter(([k]) => k !== "moisture").map(([k, v]) => `${k}=${v}`).join(" ") || "-",
        h("button", { class: "btn small danger", title: "ลบอุปกรณ์นี้", onclick: () => confirm("ลบอุปกรณ์นี้ออกจากระบบ? (ประวัติค่าที่เคยส่งจะยังอยู่ แต่กุญแจเดิมจะใช้ส่งข้อมูลต่อไม่ได้)") && run(async () => { await DB.remove("devices", x.id); await refresh(); }) }, "✕")]), "ยังไม่มีอุปกรณ์"));
    };
    const [settings] = await DB.list("settings");
    set(root, card("อุปกรณ์", list),
      card("ลงทะเบียนอุปกรณ์ / ออกกุญแจใหม่", form([{ n: "id", label: "รหัสอุปกรณ์", required: true, ph: "body-01" }, { n: "kind", label: "ชนิด", type: "select", options: [["body", "หมอนตัว L (หลัง ก้นกบ เข่า)"], ["foot", "หมอนเท้า (ตาตุ่ม)"]] }, { n: "patient", label: "ใช้กับผู้ป่วย", type: "select", options: ctx.patients.map((p) => [p.id, p.full_name]) }], "สร้างกุญแจ",
        async (d) => {
          if (!confirm("หากรหัสนี้มีอยู่แล้ว กุญแจเดิมจะใช้ไม่ได้ ดำเนินการต่อ?")) return;
          const k = await DB.rpc("register_device", { p_id: d.id, p_kind: d.kind, p_patient: d.patient });
          set(key, h("p", {}, "คัดลอกไปใส่ในไฟล์ sketch.ino (แสดงครั้งเดียว)"), h("pre", {}, `#define SUPABASE_URL "${(window.PC_CONFIG.SUPABASE_URL || "https://YOUR-PROJECT.supabase.co")}"\n#define SUPABASE_KEY "${window.PC_CONFIG.SUPABASE_KEY || "sb_publishable_..."}"\n#define DEVICE_ID    "${d.id}"\n#define DEVICE_KEY   "${k}"`));
          await refresh();
        }), key, DB.mode === "demo" ? h("p", { class: "note" }, "โหมดทดลองรับค่าจาก Wokwi ไม่ได้ ต้องตั้งค่า Supabase ก่อน ระหว่างนี้ใช้ตัวจำลองในหน้าเฝ้าระวัง") : null),
      card("เกณฑ์การแจ้งเตือน", form([{ n: "pressure_on", label: "ค่าที่ถือว่ามีแรงกด (1–4095)", type: "number", min: 1, max: 4095, required: true }, { n: "offline_sec", label: "ไม่ส่งข้อมูลกี่วินาทีถือว่าออฟไลน์", type: "number", min: 15, max: 3600, required: true }], "บันทึกเกณฑ์",
        async (d) => { await DB.update("settings", 1, d); toast("บันทึกเกณฑ์แล้ว"); }, settings)));
    await refresh(); return refresh;
  },

  async users(root, ctx) {
    const stats = h("div", { class: "stats" }), pending = h("div"), list = h("div"), rule = h("div");
    const search = h("input", { type: "search", placeholder: "ค้นหาชื่อหรืออีเมล", "aria-label": "ค้นหาบัญชี", oninput: () => draw() });
    const filter = h("select", { "aria-label": "กรองตามบทบาท", onchange: () => draw() }, h("option", { value: "" }, "ทุกบทบาท"), Object.entries(ROLES).map(([v, l]) => h("option", { value: v }, l)));
    let people = [], patients = [], rules = null, last = "";
    const name = (u) => u.full_name || u.email || "-";
    const change = async (u, role) => {
      await DB.rpc("set_user_role", { p_user: u.id, p_role: role });
      toast(`บันทึกแล้ว: ${name(u)} เป็น${ROLES[role]}`);
      if (u.id === ctx.user.id) return ctx.restart();
      await load(true);
    };
    const roleSelect = (u) => {
      const el = h("select", { "aria-label": "บทบาทของ " + name(u), "data-user": u.email }, Object.entries(ROLES).map(([v, l]) => h("option", { value: v }, l)));
      el.value = u.role;
      el.addEventListener("change", () => run(async () => {
        const warn = u.id === ctx.user.id ? "\nนี่คือบัญชีของคุณเอง คุณอาจเข้าหน้านี้ไม่ได้อีก" : "";
        if (!confirm(`เปลี่ยน ${name(u)} (${u.email}) เป็น "${ROLES[el.value]}"?${warn}`)) { el.value = u.role; return; }
        try { await change(u, el.value); } catch (e) { el.value = u.role; throw e; }
      }));
      return el;
    };
    function draw() {
      const q = search.value.trim().toLowerCase();
      const rows = people.filter((u) => (!filter.value || u.role === filter.value) && (!q || `${u.full_name} ${u.email}`.toLowerCase().includes(q)));
      set(list, table(["ชื่อ", "อีเมล", "โทรศัพท์", "บทบาท", "ผูกกับผู้ป่วย", ""], rows.map((u) => [name(u), u.email || "-", u.phone || "-", roleSelect(u), patients.find((p) => p.user_id === u.id)?.full_name || "-",
        u.id === ctx.user.id ? null : h("button", { class: "btn small danger", title: "ลบบัญชีนี้", onclick: () => confirm(`ลบบัญชี ${name(u)} (${u.email}) ออกจากระบบ? การกระทำนี้ย้อนกลับไม่ได้`) && run(async () => { await DB.remove("profiles", u.id); await load(true); }) }, "✕")]), "ไม่พบบัญชี"));
    }
    async function load(force) {
      const [a, b, c] = await Promise.all([DB.list("profiles", { order: "email", asc: true }), DB.list("patients"), DB.list("signup_rules")]);
      const key = JSON.stringify([a, b.map((p) => [p.id, p.user_id, p.full_name]), c]);
      if (!force && key === last) return;   // keep open menus and typing intact while nothing changed
      last = key; people = a; patients = b; rules = c[0];
      const count = (r) => people.filter((u) => u.role === r).length, wait = people.filter((u) => u.nurse_request);
      const stat = (n, l) => h("div", { class: "stat" }, h("strong", {}, n), h("span", {}, l));
      set(stats, stat(count("admin"), ROLES.admin), stat(count("nurse"), ROLES.nurse), stat(wait.length, "รออนุมัติ"), stat(count("patient") - wait.length, ROLES.patient));
      set(pending, table(["ชื่อ", "อีเมล", "โทรศัพท์", "สมัครเมื่อ", ""], wait.map((u) => [name(u), u.email, u.phone || "-", fmt(u.created_at), h("div", { class: "row" },
        h("button", { class: "btn small primary", "data-approve": u.email, onclick: () => confirm(`ยืนยันว่า ${u.email} เป็นพยาบาลจริง และให้สิทธิ์ดูข้อมูลผู้ป่วยทุกคน?`) && run(() => change(u, "nurse")) }, "อนุมัติ"),
        h("button", { class: "btn small danger", "data-reject": u.email, onclick: () => confirm(`ไม่อนุมัติ ${u.email}?`) && run(() => change(u, "patient")) }, "ไม่อนุมัติ"))]), "ไม่มีคำขอรออนุมัติ"));
      if (!rules) return;
      const auto = rules.auto_nurse;
      set(rule, h("p", {}, `อีเมล @${rules.nurse_domain} ที่สมัครใหม่: `, badge(auto ? "เป็นพยาบาลทันที" : "รออนุมัติ", auto ? "warn" : "ok")),
        h("p", { class: "note" }, "โดเมนนี้เป็นอีเมลนักศึกษาทุกคณะ และถ้าปิด Confirm email ใน Supabase ใครก็พิมพ์อีเมลที่ไม่ใช่ของตัวเองสมัครได้ แนะนำให้ใช้แบบรออนุมัติ"),
        h("button", { class: "btn" + (auto ? " primary" : ""), id: "rule-toggle", onclick: () => {
          if (!auto && !confirm("เปิดให้เป็นพยาบาลทันที?\nผู้สมัครด้วยโดเมนนี้จะเห็นข้อมูลผู้ป่วยทุกคนโดยไม่มีใครตรวจ ควรเปิด Confirm email ใน Supabase ก่อน")) return;
          run(async () => { await DB.rpc("set_signup_rule", { p_auto: !auto }); await load(true); });
        } }, auto ? "เปลี่ยนเป็นแบบรออนุมัติ" : "เปลี่ยนเป็นพยาบาลทันที"));
      draw();
    }
    set(root, stats, card("รออนุมัติเป็นพยาบาล", pending), card("บัญชีทั้งหมด", h("div", { class: "row filters" }, search, filter), list), card("กฎการสมัคร", rule));
    await load(true); return () => load(false);
  },

  async account(root, ctx) {
    set(root, card("บัญชีของฉัน", h("dl", { class: "info" }, [["ชื่อ", ctx.user.full_name || "-"], ["อีเมล", ctx.user.email], ["โทรศัพท์", ctx.user.phone || "-"], ["สิทธิ์", ROLES[ctx.user.role]]].map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("div", { class: "row" }, h("button", { class: "btn primary", onclick: () => ctx.logout() }, "ออกจากระบบ"),
        DB.mode === "demo" ? h("button", { class: "btn danger", onclick: () => { if (confirm("ลบข้อมูลทดลองทั้งหมดและเริ่มใหม่?")) { DB.reset(); location.reload(); } } }, "รีเซ็ตข้อมูลทดลอง") : null)),
      card("แก้ไขข้อมูลส่วนตัว", form([{ n: "full_name", label: "ชื่อ-นามสกุล", required: true }, { n: "phone", label: "โทรศัพท์", type: "tel" }], "บันทึกการแก้ไข",
        async (d) => { await DB.update("profiles", ctx.user.id, d); toast("บันทึกข้อมูลแล้ว"); await ctx.restart(); }, ctx.user)));
  }
};
const STAGES = ["Stage 1", "Stage 2", "Stage 3", "Stage 4", "Unstageable", "Deep Tissue Injury"];

/* demo only: sliders that send values exactly like the ESP32 boards do */
const SIM = { back: 0, sacrum: 0, knee: 0, ankle: 0, timer: null, pid: null };
function simulator(p) {
  const out = {};
  const send = async () => {
    const devices = await DB.list("devices", { eq: { patient_id: SIM.pid } });
    if (!devices.length) throw new Error("ผู้ป่วยรายนี้ยังไม่มีอุปกรณ์");
    for (const d of devices) {
      const demoKeys = JSON.parse(localStorage.getItem("pc2_demo_v3") || "{}").device_keys || { "body-01": "demo", "foot-01": "demo" };
      await DB.rpc("ingest_reading", { p_device_id: d.id, p_device_key: demoKeys[d.id], ...(d.kind === "body" ? { p_back: SIM.back, p_sacrum: SIM.sacrum, p_knee: SIM.knee } : { p_ankle: SIM.ankle }) });
    }
  };
  const stop = () => { clearInterval(SIM.timer); SIM.timer = null; };
  if (SIM.pid !== p.id) stop(); SIM.pid = p.id;
  const btn = h("button", { class: "btn primary" });
  const label = () => (btn.textContent = SIM.timer ? "หยุดส่งค่า" : "เริ่มส่งค่าจำลอง");
  btn.addEventListener("click", () => { if (SIM.timer) stop(); else { run(send); SIM.timer = setInterval(() => run(send).then(() => {}), 2000); } label(); });
  label();
  return card("ตัวจำลองเซ็นเซอร์ (โหมดทดลอง)", h("div", { class: "sim" }, SENSORS.map(([k, name]) => {
    out[k] = h("output", {}, SIM[k]);
    return h("label", {}, h("span", {}, name), h("input", { type: "range", min: 0, max: 4095, value: SIM[k], "data-sim": k, oninput: (e) => { SIM[k] = Number(e.target.value); out[k].textContent = SIM[k]; } }), out[k]);
  })), h("div", { class: "row" }, btn, h("button", { class: "btn", onclick: () => run(async () => { await DB.update("patients", p.id, { turn_interval_min: 1 }); toast("ตั้งรอบพลิกตัวเป็น 1 นาทีแล้ว แก้กลับได้ที่ข้อมูลผู้ป่วย"); }) }, "ตั้งรอบพลิกตัว 1 นาที (ทดสอบ)")));
}
