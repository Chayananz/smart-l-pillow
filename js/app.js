(function () {
  const root = document.getElementById("app");
  const MENU = [["overview", "ภาพรวม", 1], ["monitor", "เฝ้าระวังเซ็นเซอร์", 0], ["alerts", "การแจ้งเตือน", 0], ["patients", "ข้อมูลผู้ป่วย", 1], ["records", "บันทึกการดูแล", 0], ["wounds", "แผลกดทับ", 0], ["braden", "Braden Scale", 0], ["schedules", "ตารางการดูแล", 0], ["chat", "แชตทีมดูแล", 0], ["devices", "อุปกรณ์และเกณฑ์", 1], ["account", "บัญชีของฉัน", 0]];
  const PER_PATIENT = ["monitor", "records", "wounds", "braden", "schedules", "chat"];
  let user = null, patients = [], pid = null, page = "overview", refresh = null, timers = [], seen = null, seq = 0;

  function authScreen(register) {
    const demo = DB.mode === "demo";
    const f = register
      ? form([{ n: "full_name", label: "ชื่อ-นามสกุล", required: true, wide: true, maxlength: 100 }, { n: "email", label: "อีเมล", type: "email", required: true, wide: true }, { n: "phone", label: "เบอร์โทรศัพท์", type: "tel", wide: true }, { n: "password", label: "รหัสผ่าน (อย่างน้อย 8 ตัว)", type: "password", required: true, wide: true }], "สมัครสมาชิก",
        async (d) => { if (d.password.length < 8) throw new Error("รหัสผ่านต้องมีอย่างน้อย 8 ตัว"); toast(await DB.signUp(d)); authScreen(false); })
      : form([{ n: "email", label: "อีเมล", type: "email", required: true, wide: true }, { n: "password", label: "รหัสผ่าน", type: "password", required: !demo, wide: true }], "เข้าสู่ระบบ", async (d) => { await DB.signIn(d.email, d.password); await DB.rpc("log_access"); await start(); });
    set(root, h("div", { class: "auth" }, h("div", { class: "hero" }, h("h1", {}, "Pressure Care"), h("p", {}, "หมอนอัจฉริยะตัว L และหมอนรองเท้า ติดตามแรงกด ความเปียกชื้น และแจ้งเตือนพลิกตะแคงตัว")),
      h("div", { class: "card" }, h("h2", {}, register ? "สมัครสมาชิก (ผู้ป่วย)" : "เข้าสู่ระบบ"), f,
        h("button", { class: "link", onclick: () => authScreen(!register) }, register ? "มีบัญชีแล้ว เข้าสู่ระบบ" : "ยังไม่มีบัญชี สมัครสมาชิก"),
        demo && !register ? h("div", { class: "demo-box" }, h("strong", {}, "โหมดทดลอง"), h("p", {}, "ข้อมูลเป็นข้อมูลสมมติ เก็บในเบราว์เซอร์นี้เท่านั้น"), h("div", { class: "row" },
          [["nurse@demo.local", "เข้าแบบพยาบาล"], ["patient@demo.local", "เข้าแบบผู้ป่วย"]].map(([e, l]) => h("button", { class: "btn", onclick: () => run(async () => { await DB.signIn(e); await DB.rpc("log_access"); await start(); }) }, l)))) : null)));
  }

  const ctx = {
    get user() { return user; }, get nurse() { return user.role === "nurse"; }, get patients() { return patients; }, get patient() { return patients.find((p) => p.id === pid); },
    go(next, patientId) { if (patientId) pid = patientId; run(() => show(next)); },
    async reloadPatients() { patients = await DB.list("patients", { order: "hn", asc: true }); if (!patients.some((p) => p.id === pid)) pid = patients[0]?.id || null; },
    async logout() { timers.forEach(clearInterval); clearInterval(SIM.timer); SIM.timer = null; refresh = null; await DB.signOut(); user = null; seen = null; authScreen(false); }
  };

  async function show(next) {
    const mine = ++seq; page = next; refresh = null;
    await ctx.reloadPatients();
    const allowed = MENU.filter((m) => ctx.nurse || !m[2]);
    if (!allowed.some((m) => m[0] === page)) page = allowed[0][0];
    if (page !== "monitor") { clearInterval(SIM.timer); SIM.timer = null; }
    const main = h("div", { class: "content" });
    const picker = PER_PATIENT.includes(page) && patients.length > 1 ? h("select", { "aria-label": "เลือกผู้ป่วย", onchange: (e) => ctx.go(page, e.target.value) }, patients.map((p) => h("option", { value: p.id }, `${p.full_name} (${p.hn})`))) : null;
    if (picker) picker.value = pid;
    const nav = h("nav", {}, h("div", { class: "brand" }, "Pressure Care"), allowed.map(([id, label]) => h("button", { class: id === page ? "active" : "", "data-page": id, onclick: () => ctx.go(id) }, label, id === "alerts" ? h("span", { id: "alert-count", class: "count" }) : null)));
    set(root, h("div", { class: "layout" }, nav, h("main", {}, h("header", {}, h("h2", {}, allowed.find((m) => m[0] === page)[1]), h("div", { class: "row" }, picker, DB.mode === "demo" ? badge("โหมดทดลอง", "warn") : badge("ฐานข้อมูลจริง", "ok"), h("span", {}, user.full_name || user.email))), main)));
    await poll();
    if (PER_PATIENT.includes(page) && !ctx.patient) { set(main, empty(ctx.nurse ? "ยังไม่มีผู้ป่วย" : "บัญชีนี้ยังไม่ผูกกับทะเบียนผู้ป่วย กรุณาแจ้งพยาบาลให้ผูกอีเมลของคุณ")); return; }
    const r = await PAGES[page](main, ctx);
    if (mine === seq) refresh = r || null;
  }

  function beep() { try { const a = beep.a || (beep.a = new AudioContext()), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.35); } catch (e) { /* sound not available */ } }
  async function poll() {
    const open = await DB.list("alerts", { isNull: ["resolved_at"], order: "created_at" });
    const el = document.getElementById("alert-count"); if (el) el.textContent = open.length || "";
    const fresh = seen ? open.filter((a) => !seen.has(a.id)) : [];
    if (fresh.length) { const p = patients.find((x) => x.id === fresh[0].patient_id); toast(`${p ? p.full_name + ": " : ""}${fresh[0].message}`, true); beep(); if (window.Notification && Notification.permission === "granted") new Notification("Pressure Care", { body: fresh[0].message }); }
    seen = new Set([...(seen || []), ...open.map((a) => a.id)]);
  }

  async function start() {
    user = await DB.user();
    if (!user) return authScreen(false);
    timers.forEach(clearInterval);
    let busy = false;
    timers = [setInterval(async () => { if (busy || !user) return; busy = true; try { await poll(); if (refresh) await refresh(); } catch (e) { console.error(e); } busy = false; }, 3000),
      setInterval(() => { if (user && ctx.nurse) DB.rpc("tick").catch(console.error); }, 15000)];
    if (ctx.nurse) await DB.rpc("tick");
    document.addEventListener("click", () => { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); }, { once: true });
    await show(ctx.nurse ? "overview" : "monitor");
  }
  run(start);
})();
