(function () {
  const root = document.getElementById("app");
  const MENU = [["overview", "ภาพรวม", 1], ["monitor", "เฝ้าระวังเซ็นเซอร์", 0], ["alerts", "การแจ้งเตือน", 0], ["patients", "ข้อมูลผู้ป่วย", 3], ["records", "บันทึกการดูแล", 0], ["wounds", "แผลกดทับ", 0], ["braden", "ประเมินความเสี่ยง", 0], ["schedules", "ตารางการดูแล", 0], ["chat", "แชตทีมดูแล", 0], ["devices", "อุปกรณ์และเกณฑ์", 1], ["users", "จัดการผู้ใช้", 2], ["account", "บัญชีของฉัน", 0]];
  const PER_PATIENT = ["monitor", "records", "wounds", "braden", "schedules", "chat"];
  let user = null, patients = [], pid = null, page = "overview", refresh = null, timers = [], seen = null, seq = 0, familyOn = false, snoozed = new Set();
  let chats = [], chatMark = null, chatKnown = null;   // unread chat messages shown by the button beside the profile

  function authScreen(register) {
    const demo = DB.mode === "demo";
    const f = register
      ? form([{ n: "full_name", label: "ชื่อ-นามสกุล", required: true, wide: true, maxlength: 100 }, { n: "email", label: "อีเมล", type: "email", required: true, wide: true }, { n: "phone", label: "เบอร์โทรศัพท์", type: "tel", wide: true }, { n: "password", label: "รหัสผ่าน (อย่างน้อย 8 ตัว)", type: "password", required: true, wide: true }], "สมัครสมาชิก",
        async (d) => { if (d.password.length < 8) throw new Error("รหัสผ่านต้องมีอย่างน้อย 8 ตัว"); toast(await DB.signUp(d)); authScreen(false); })
      : form([{ n: "email", label: "อีเมล", type: "email", required: true, wide: true }, { n: "password", label: "รหัสผ่าน", type: "password", required: !demo, wide: true }], "เข้าสู่ระบบ", async (d) => { await DB.signIn(d.email, d.password); await DB.rpc("log_access"); await start(); });
    set(root, h("div", { class: "auth" }, h("div", { class: "hero" }, h("h1", {}, "Pressure Care"), h("p", {}, "หมอนอัจฉริยะตัว L และหมอนรองเท้า ติดตามแรงกดและแจ้งเตือนพลิกตะแคงตัว")),
      h("div", { class: "card" }, h("h2", {}, register ? "สมัครสมาชิก" : "เข้าสู่ระบบ"),
        register ? h("p", { class: "note" }, `พยาบาล: ใช้อีเมล @${NURSE_DOMAIN} แล้วแอดมินพยาบาลจะตรวจสิทธิ์ · ผู้ป่วยและญาติ: ใช้อีเมลทั่วไป เช่น Gmail`) : null, f,
        h("button", { class: "link", onclick: () => authScreen(!register) }, register ? "มีบัญชีแล้ว เข้าสู่ระบบ" : "ยังไม่มีบัญชี สมัครสมาชิก"),
        demo && !register ? h("div", { class: "demo-box" }, h("strong", {}, "โหมดทดลอง"), h("p", {}, "ข้อมูลเป็นข้อมูลสมมติ เก็บในเบราว์เซอร์นี้เท่านั้น"), h("div", { class: "row" },
          [["admin@demo.local", "เข้าแบบแอดมิน"], ["nurse@demo.local", "เข้าแบบพยาบาล"], ["patient@demo.local", "เข้าแบบผู้ป่วย"]].map(([e, l]) => h("button", { class: "btn", onclick: () => run(async () => { await DB.signIn(e); await DB.rpc("log_access"); await start(); }) }, l)))) : null)));
  }

  const ctx = {
    get user() { return user; }, get nurse() { return user.role === "nurse" || user.role === "admin"; }, get admin() { return user.role === "admin"; }, get familyOn() { return familyOn; },
    // may fill in care data: nurses always, family accounts for their own patient
    get canEdit() { return this.nurse || (familyOn && user.role === "patient" && !user.nurse_request); }, restart() { return start(); }, turned(patientId) { if (confirm(`ยืนยันว่าพลิกตัว ${patients.find((p) => p.id === patientId)?.full_name || "ผู้ป่วย"} แล้ว?`)) run(() => saveTurn(patientId)); }, get patients() { return patients; }, get patient() { return patients.find((p) => p.id === pid); },
    go(next, patientId) { if (patientId) pid = patientId; run(() => show(next)); },
    async reloadPatients() { patients = await DB.list("patients", { order: "hn", asc: true }); if (!patients.some((p) => p.id === pid)) pid = patients[0]?.id || null; },
    async logout() { timers.forEach(clearInterval); clearInterval(SIM.timer); SIM.timer = null; refresh = null; document.body.classList.remove("locked"); await DB.signOut(); user = null; seen = null; snoozed = new Set(); closeAlarm(); resetChats(); authScreen(false); }
  };

  async function show(next) {
    const mine = ++seq; page = next; refresh = null;
    await ctx.reloadPatients();
    const allowed = MENU.filter((m) => !m[2] || (m[2] === 1 ? ctx.nurse : m[2] === 2 ? ctx.admin : ctx.canEdit));
    if (!allowed.some((m) => m[0] === page)) page = allowed[0][0];
    if (page !== "monitor") { clearInterval(SIM.timer); SIM.timer = null; }
    const main = h("div", { class: "content" });
    const picker = PER_PATIENT.includes(page) && patients.length > 1 ? h("select", { "aria-label": "เลือกผู้ป่วย", onchange: (e) => ctx.go(page, e.target.value) }, patients.map((p) => h("option", { value: p.id }, `${p.full_name} (${p.hn})`))) : null;
    if (picker) picker.value = pid;
    const title = allowed.find((m) => m[0] === page)[1];
    const layout = h("div", { class: "layout" });
    const burger = h("button", { class: "burger", type: "button", "aria-label": "เปิดเมนู", "aria-expanded": "false" }, h("i"), h("span", { class: "alert-count count" }));
    const userBtn = h("button", { class: "userbtn", type: "button", "aria-label": "บัญชีผู้ใช้", "aria-expanded": "false" }, h("i"));
    const chatBtn = h("button", { class: "chatbtn", type: "button", "aria-label": "ข้อความใหม่จากแชตทีมดูแล", "aria-expanded": "false" }, h("i"), h("span", { class: "chat-count count" }));
    const open = (which) => {   // which: "menu", "user", "chat" or null (close all)
      layout.classList.toggle("menu-open", which === "menu"); layout.classList.toggle("user-open", which === "user"); layout.classList.toggle("chat-open", which === "chat");
      chatBtn.setAttribute("aria-expanded", String(which === "chat")); if (which) closeChatPop();
      burger.setAttribute("aria-expanded", String(which === "menu")); userBtn.setAttribute("aria-expanded", String(which === "user"));
      document.body.classList.toggle("locked", which === "menu");
    };
    burger.addEventListener("click", () => open("menu"));
    userBtn.addEventListener("click", () => open(layout.classList.contains("user-open") ? null : "user"));
    chatBtn.addEventListener("click", () => open(layout.classList.contains("chat-open") ? null : "chat"));
    open(null);
    const nav = h("nav", {}, h("div", { class: "brand" }, "Pressure Care", h("button", { class: "close", type: "button", "aria-label": "ปิดเมนู", onclick: () => open(null) }, "✕")),
      allowed.map(([id, label]) => h("button", { class: id === page ? "active" : "", "data-page": id, onclick: () => ctx.go(id) }, label, id === "alerts" ? h("span", { class: "alert-count count" }) : id === "chat" ? h("span", { class: "chat-count count" }) : null)));
    const userMenu = h("div", { class: "usermenu" }, h("strong", {}, user.full_name || user.email), h("span", { class: "note" }, user.email || ""),
      h("div", { class: "row" }, badge(user.nurse_request ? "รออนุมัติเป็นพยาบาล" : ROLES[user.role], user.nurse_request ? "warn" : "ok"), DB.mode === "demo" ? badge("โหมดทดลอง", "warn") : badge("ฐานข้อมูลจริง", "ok")),
      h("button", { class: "btn", type: "button", onclick: () => ctx.go("account") }, "บัญชีของฉัน"),
      h("button", { class: "btn danger", type: "button", onclick: () => run(() => ctx.logout()) }, "ออกจากระบบ"));
    const waiting = user.nurse_request ? h("div", { class: "banner" }, "บัญชีของคุณรอแอดมินพยาบาลอนุมัติเป็นพยาบาล หน้านี้จะเปลี่ยนเองเมื่ออนุมัติแล้ว") : null;
    set(layout, nav, h("div", { class: "backdrop", onclick: () => open(null) }), userMenu, h("div", { class: "chatpanel", role: "dialog", "aria-label": "ข้อความใหม่" }), h("main", {}, h("header", {}, burger, h("h2", {}, title), h("div", { class: "row" }, picker, h("span", { class: "mode" }, DB.mode === "demo" ? badge("โหมดทดลอง", "warn") : badge("ฐานข้อมูลจริง", "ok")), h("span", { class: "who" }, user.full_name || user.email)), chatBtn, userBtn), waiting, main));
    set(root, layout);
    window.scrollTo(0, 0);
    await poll();
    if (PER_PATIENT.includes(page) && !ctx.patient) {
      if (ctx.nurse) set(main, empty("ยังไม่มีผู้ป่วย"));
      else if (ctx.canEdit) set(main, card("ยังไม่มีข้อมูลผู้ป่วย", h("p", {}, "กรอกข้อมูลผู้ป่วยก่อน จึงจะบันทึกการดูแลได้ ถ้าพยาบาลลงทะเบียนผู้ป่วยไว้แล้ว ให้แจ้งพยาบาลผูกอีเมลของคุณแทน"), h("button", { class: "btn primary", onclick: () => ctx.go("patients") }, "กรอกข้อมูลผู้ป่วย")));
      else set(main, empty("บัญชีนี้ยังไม่ผูกกับทะเบียนผู้ป่วย กรุณาแจ้งพยาบาลให้ผูกอีเมลของคุณ"));
      return;
    }
    const r = await PAGES[page](main, ctx);
    if (mine === seq) refresh = r || null;
  }

  function beep() { try { const a = beep.a || (beep.a = new AudioContext()), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.35); } catch (e) { /* sound not available */ } }
  async function poll() {
    const open = await DB.list("alerts", { isNull: ["resolved_at"], order: "created_at" });
    if (!user) return;
    document.querySelectorAll(".alert-count").forEach((el) => { el.textContent = open.length || ""; });
    const fresh = seen ? open.filter((a) => !seen.has(a.id)) : [];
    if (fresh.length) { const p = patients.find((x) => x.id === fresh[0].patient_id); toast(`${p ? p.full_name + ": " : ""}${fresh[0].message}`, true); beep(); try { if (window.Notification && Notification.permission === "granted") new Notification("Pressure Care", { body: fresh[0].message }); } catch (e) { /* mobile browsers may not allow this */ } }
    seen = new Set([...(seen || []), ...open.map((a) => a.id)]);
    alarm(open);
    await pollChat();
  }

  // "new" is tracked per account in this browser, because read_at is shared by the whole care team
  function resetChats() { chats = []; chatMark = null; chatKnown = null; closeChatPop(); }
  async function pollChat() {
    const msgs = await DB.list("messages", { order: "created_at", limit: 200 });   // newest first
    if (!user) return;
    const key = "pc2_chat_seen_" + user.id;
    if (!chatMark) { try { chatMark = JSON.parse(localStorage.getItem(key)); } catch (e) { /* storage not available */ } }
    if (!chatMark) chatMark = { since: msgs[0]?.created_at || new Date(0).toISOString(), seen: {} };
    const after = (a, b) => Date.parse(a) > Date.parse(b);
    // the chat that is open on screen counts as read
    const reading = page === "chat" && document.visibilityState === "visible" ? msgs.find((m) => m.patient_id === pid) : null;
    if (reading) chatMark.seen[pid] = reading.created_at;
    chats = msgs.filter((m) => { const s = chatMark.seen[m.patient_id]; return m.sender_id !== user.id && (s ? after(m.created_at, s) : !m.read_at || after(m.created_at, chatMark.since)); });
    try { localStorage.setItem(key, JSON.stringify(chatMark)); } catch (e) { /* storage not available */ }
    const fresh = chatKnown ? chats.filter((m) => !chatKnown.has(m.id)) : [];
    chatKnown = new Set([...(chatKnown || []), ...msgs.map((m) => m.id)]);
    if (chats.some((m) => !patients.some((p) => p.id === m.patient_id))) await ctx.reloadPatients();
    renderChats();
    if (fresh.length) popChat(fresh[0]);
  }
  function chatItem(m, count) {
    return h("button", { class: "chatitem", type: "button", onclick: () => { closeChatPop(); ctx.go("chat", m.patient_id); } },
      h("span", { class: "row between" }, h("strong", {}, m.sender_name || "ไม่ระบุชื่อ"), count > 1 ? badge(count + " ข้อความ", "bad") : null),
      h("span", { class: "preview" }, m.body),
      h("small", {}, "แชตของ " + (patients.find((p) => p.id === m.patient_id)?.full_name || "ผู้ป่วย") + " · " + fmt(m.created_at)));
  }
  function renderChats() {
    document.querySelectorAll(".chat-count").forEach((el) => { el.textContent = chats.length || ""; });
    const box = document.querySelector(".chatpanel"), key = chats.map((m) => m.id).join() || "none";
    if (!box || box.dataset.key === key) return;
    box.dataset.key = key;
    const groups = [...new Set(chats.map((m) => m.patient_id))].map((id) => chats.filter((m) => m.patient_id === id));
    set(box, h("strong", {}, "ข้อความใหม่"), groups.length ? groups.map((g) => chatItem(g[0], g.length)) : h("p", { class: "note" }, "ไม่มีข้อความใหม่"),
      h("button", { class: "btn", type: "button", onclick: () => ctx.go("chat") }, "เปิดหน้าแชตทีมดูแล"));
  }
  function closeChatPop() { clearTimeout(popChat.t); document.querySelector(".chatpop")?.remove(); }
  function popChat(m) {   // short preview under the button when a message arrives
    beep(); try { if (window.Notification && Notification.permission === "granted") new Notification("ข้อความใหม่จาก " + (m.sender_name || ""), { body: m.body }); } catch (e) { /* mobile browsers may not allow this */ }
    if (document.querySelector(".layout.chat-open")) return;
    closeChatPop();
    document.body.append(h("div", { class: "chatpop", role: "status" }, chatItem(m, 1), h("button", { class: "x", type: "button", "aria-label": "ปิด", onclick: closeChatPop }, "✕")));
    popChat.t = setTimeout(closeChatPop, 8000);
  }

  // one-tap "turned": saved as a care record, which closes the alerts and restarts the turn timer
  async function saveTurn(patientId) {
    await DB.insert("nursing_records", { patient_id: patientId, result: "turned" });
    closeAlarm(); toast("บันทึกว่าพลิกตัวแล้ว");
    await poll(); if (refresh) await refresh();
  }
  function closeAlarm() { document.querySelector(".alarm")?.remove(); }
  // pop-up for family accounts while their patient has an alert they have not put off (nurses use the alert lists)
  function alarm(open) {
    const first = !ctx.nurse && open.find((a) => !snoozed.has(a.id));
    if (!first) return closeAlarm();
    const list = open.filter((a) => a.patient_id === first.patient_id), key = list.map((a) => a.id + a.escalated).join() + ctx.canEdit;
    if (document.querySelector(".alarm")?.dataset.key === key) return;
    closeAlarm();
    const snooze = () => { list.forEach((a) => snoozed.add(a.id)); closeAlarm(); };
    document.body.append(h("div", { class: "alarm", role: "alertdialog", "aria-modal": "true", "aria-label": "แจ้งเตือนเปลี่ยนท่านอน", "data-key": key },
      h("div", { class: "card" }, h("h2", {}, "ถึงเวลาเปลี่ยนท่านอน"), h("strong", {}, patients.find((p) => p.id === first.patient_id)?.full_name || ""),
        h("ul", {}, list.map((a) => h("li", {}, a.message, h("small", {}, " " + fmt(a.created_at))))),
        list.some((a) => a.escalated) ? h("p", {}, badge("รอพยาบาลดู", "warn")) : null,
        ctx.canEdit ? [h("p", { class: "note" }, "กดเมื่อพลิกตัวผู้ป่วยแล้ว"),
          h("button", { class: "btn primary big", type: "button", onclick: (e) => { const b = e.currentTarget; b.disabled = true; run(() => saveTurn(first.patient_id)).then(() => (b.disabled = false)); } }, "พลิกตัวแล้ว")] : h("p", { class: "note" }, "กรุณาแจ้งพยาบาลหรือผู้ดูแล"),
        h("div", { class: "row between" }, ctx.canEdit ? h("button", { class: "btn", type: "button", onclick: () => { snooze(); ctx.go("records", first.patient_id); } }, "บันทึกรายละเอียด") : h("span"),
          h("button", { class: "btn", type: "button", onclick: snooze }, "ไว้ก่อน")))));
  }

  async function start() {
    user = await DB.user();
    if (!user) return authScreen(false);
    timers.forEach(clearInterval); closeAlarm(); resetChats();
    let busy = false;
    timers = [setInterval(async () => { if (busy || !user) return; busy = true; try { await poll(); if (refresh) await refresh(); } catch (e) { console.error(e); } busy = false; }, 3000),
      setInterval(() => { if (user && ctx.canEdit) DB.rpc("tick").catch(console.error); }, 15000),
      // pick up a role change made by an admin without signing in again
      setInterval(async () => { try { const u = user && await DB.user(); if (u && user && (u.role !== user.role || !!u.nurse_request !== !!user.nurse_request)) await start(); } catch (e) { console.error(e); } }, 10000)];
    familyOn = await DB.familyWrite().catch(() => false);
    if (ctx.canEdit) await DB.rpc("tick");
    await ctx.reloadPatients();
    document.addEventListener("click", () => { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); }, { once: true });
    await show(ctx.nurse ? "overview" : ctx.canEdit && !patients.length ? "patients" : "monitor");
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    root.querySelector(".layout")?.classList.remove("menu-open", "user-open", "chat-open"); document.body.classList.remove("locked");
  });
  run(start);
})();
