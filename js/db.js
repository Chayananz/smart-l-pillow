/* Data layer. Same interface for demo mode (localStorage) and Supabase. */
(function () {
  const cfg = window.PC_CONFIG || {};
  const real = !!(cfg.SUPABASE_URL && cfg.SUPABASE_KEY);
  const POINTS = { back: "หลัง", sacrum: "ก้นกบ", knee: "เข่า", heel: "ส้นเท้า", ankle: "ตาตุ่ม" };

  const NURSE_DOMAIN = "mail.rmutt.ac.th";
  const ROLES = { admin: "แอดมินพยาบาล", nurse: "พยาบาล", patient: "ผู้ป่วย / ญาติ" };

  /* ---------------- Supabase ---------------- */
  function supa() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      mode: "supabase",
      // false until supabase/update-02-family.sql has been run
      async familyWrite() { return !(await sb.rpc("family_write_enabled")).error; },
      async user() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return ok(await sb.from("profiles").select("*").eq("id", data.session.user.id).single());
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signUp({ email, password, full_name, phone }) {
        const d = ok(await sb.auth.signUp({ email, password, options: { data: { full_name, phone } } }));
        return d.session ? "สมัครสำเร็จ" : "สมัครสำเร็จ กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ";
      },
      async signOut() { await sb.auth.signOut(); },
      async list(table, o = {}) {
        let q = sb.from(table).select("*");
        for (const [k, v] of Object.entries(o.eq || {})) q = q.eq(k, v);
        for (const k of o.isNull || []) q = q.is(k, null);
        if (o.order) q = q.order(o.order, { ascending: !!o.asc });
        return ok(await q.limit(o.limit || 500));
      },
      async count(table) {
        const { count, error } = await sb.from(table).select("*", { count: "exact", head: true });
        if (error) throw new Error(error.message); return count || 0;
      },
      async insert(table, row) { return ok(await sb.from(table).insert(row).select().single()); },
      async update(table, id, patch) { return ok(await sb.from(table).update(patch).eq("id", id).select().single()); },
      async remove(table, id) { ok(await sb.from(table).delete().eq("id", id)); },
      async rpc(name, args) { return ok(await sb.rpc(name, args || {})); },
      async upload(patientId, blob) {
        const path = `${patientId}/${crypto.randomUUID()}.jpg`;
        ok(await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" }));
        return path;
      },
      async photoUrl(path) { return ok(await sb.storage.from("photos").createSignedUrl(path, 300)).signedUrl; }
    };
  }

  /* ---------------- Demo (mirrors supabase/schema.sql + update-01 + update-02) ---------------- */
  function demo() {
    const KEY = "pc2_demo_v3";
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2));
    const iso = (ms) => new Date(ms === undefined ? Date.now() : ms).toISOString();
    const MIN = 60000;
    let mem = null;

    function seed() {
      const n = "u-nurse", ad = "u-admin", st = "u-student", pu = "u-patient", p1 = "p-1", p2 = "p-2", now = Date.now();
      const readings = [];
      for (let h = 30 * 24; h > 0; h -= 1) {
        const side = Math.floor(h / 2) % 2;
        const w = (a) => Math.max(0, Math.round(a + Math.sin(h / 3) * 120 + (h % 7) * 15));
        readings.push({ id: uid(), device_id: "body-01", patient_id: p1, at: iso(now - h * 3600000), back: w(side ? 900 : 300), sacrum: w(side ? 1400 : 500), knee: w(400), heel: null, ankle: null, moisture: h % 11 === 0 ? 2800 : w(500) });
        readings.push({ id: uid(), device_id: "foot-01", patient_id: p1, at: iso(now - h * 3600000), back: null, sacrum: null, knee: null, heel: w(side ? 800 : 250), ankle: w(side ? 300 : 750), moisture: null });
      }
      const patient = (id, hn, name, extra) => Object.assign({ id, hn, full_name: name, birth_date: "1950-01-01", gender: "ชาย", ward: "อายุรกรรม", room: "301", bed: "A", admitted_on: iso(now - 5 * 864e5).slice(0, 10), diagnosis: "ข้อมูลสมมติ", wound_site: "", wound_stage: "", assigned_nurse: n, user_id: null, status: "active", turn_interval_min: 120, last_turn_at: null, turn_due_at: iso(now + 120 * MIN), created_at: iso() }, extra);
      return {
        session: null,
        profiles: [
          { id: ad, email: "admin@demo.local", full_name: "แอดมินพยาบาล ตัวอย่าง", phone: "", role: "admin", nurse_request: false, created_at: iso() },
          { id: st, email: "student@" + NURSE_DOMAIN, full_name: "นักศึกษา รออนุมัติ", phone: "", role: "patient", nurse_request: true, created_at: iso() },
          { id: n, email: "nurse@demo.local", full_name: "พยาบาล ตัวอย่าง", phone: "", role: "nurse" },
          { id: pu, email: "patient@demo.local", full_name: "ผู้ป่วย ทดสอบหนึ่ง", phone: "", role: "patient" }],
        patients: [patient(p1, "HN-0001", "ผู้ป่วย ทดสอบหนึ่ง", { user_id: pu }), patient(p2, "HN-0002", "ผู้ป่วย ทดสอบสอง", { room: "302", bed: "B", gender: "หญิง" })],
        relatives: [], signup_rules: [{ id: 1, nurse_domain: NURSE_DOMAIN, auto_nurse: false }], settings: [{ id: 1, pressure_on: 600, moisture_wet: 2000, wet_confirm_sec: 5, offline_sec: 60 }],
        devices: [{ id: "body-01", kind: "body", patient_id: p1, last_seen: null, latest: {}, state: {} }, { id: "foot-01", kind: "foot", patient_id: p1, last_seen: null, latest: {}, state: {} }],
        device_keys: { "body-01": "demo", "foot-01": "demo" },
        readings, alerts: [], nursing_records: [], wounds: [], braden: [],
        schedules: [{ id: uid(), patient_id: p1, task: "ทำแผล", detail: "ตรวจและทำแผลบริเวณก้นกบ", due_at: iso(now + 3 * 3600000), done_at: null }],
        messages: [], access_log: [], photos: {}
      };
    }
    function load() {
      try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) { /* storage unavailable */ }
      return mem || seed();
    }
    function save(db) {
      mem = db;
      if (db.readings.length > 4000) db.readings = db.readings.slice(-4000);
      try { localStorage.setItem(KEY, JSON.stringify(db)); }
      catch (e) { throw new Error("พื้นที่เก็บข้อมูลโหมดทดลองเต็ม กดรีเซ็ตข้อมูลที่หน้าบัญชี"); }
    }
    // session is per tab so a nurse tab and a patient tab can run side by side
    const sess = { get: () => { try { return sessionStorage.getItem(KEY + "_u"); } catch (e) { return sess.v; } }, set: (v) => { sess.v = v; try { v ? sessionStorage.setItem(KEY + "_u", v) : sessionStorage.removeItem(KEY + "_u"); } catch (e) { /* ignore */ } } };
    const me = (db) => db.profiles.find((p) => p.id === sess.get()) || null;
    const isNurse = (db) => !!me(db) && ["nurse", "admin"].includes(me(db).role);
    const isAdmin = (db) => !!me(db) && me(db).role === "admin";
    const needAdmin = (db) => { if (!isAdmin(db)) throw new Error("เฉพาะแอดมินพยาบาล"); };
    const can = (db, pid) => isNurse(db) || db.patients.some((p) => p.id === pid && me(db) && p.user_id === me(db).id);
    const needNurse = (db) => { if (!isNurse(db)) throw new Error("เฉพาะพยาบาล"); };
    const needAccess = (db, pid) => { if (!can(db, pid)) throw new Error("ไม่มีสิทธิ์"); };
    const stamp = (who) => ({ recorder_name: who.full_name, recorder_role: who.role });
    const newHn = () => "HOME-" + uid().replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase();

    function raise(db, pid, type, point, message) {
      if (!db.alerts.some((a) => a.patient_id === pid && a.type === type && a.point === point && !a.resolved_at))
        db.alerts.push({ id: uid(), patient_id: pid, type, point, message, escalated: false, created_at: iso(), resolved_at: null, resolved_by: null });
    }
    function checkTurn(db, p) { if (p.status === "active" && Date.parse(p.turn_due_at) <= Date.now()) raise(db, p.id, "turn", "", "ถึงเวลาพลิกตะแคงตัว"); }

    const rpc = {
      ingest_reading(db, a) {
        const d = db.devices.find((x) => x.id === a.p_device_id);
        if (!d || db.device_keys[d.id] !== a.p_device_key) throw new Error("invalid device");
        const s = db.settings[0], now = Date.now();
        const v = {};
        (d.kind === "body" ? ["back", "sacrum", "knee", "moisture"] : ["heel", "ankle"]).forEach((k) => {
          const x = a["p_" + k]; if (x === undefined || x === null) return;
          if (x < 0 || x > 4095) throw new Error("value out of range"); v[k] = x;
        });
        let st = d.state || {};
        if (!d.last_seen || now - Date.parse(d.last_seen) > s.offline_sec * 1000) st = {};
        const p = db.patients.find((x) => x.id === d.patient_id && x.status === "active");
        if (p) {
          db.readings.push(Object.assign({ id: uid(), device_id: d.id, patient_id: p.id, at: iso(), back: null, sacrum: null, knee: null, heel: null, ankle: null, moisture: null }, v));
          for (const pt of Object.keys(POINTS)) {
            if (v[pt] === undefined) continue;
            if (v[pt] >= s.pressure_on) {
              st[pt] = st[pt] || iso(now);
              if (now - Date.parse(st[pt]) >= p.turn_interval_min * MIN) raise(db, p.id, "pressure", pt, "มีแรงกดต่อเนื่องนานเกินกำหนดที่" + POINTS[pt]);
            } else delete st[pt];
          }
          if (v.moisture !== undefined) {
            if (v.moisture >= s.moisture_wet) {
              st.wet = st.wet || iso(now);
              if (now - Date.parse(st.wet) >= s.wet_confirm_sec * 1000) raise(db, p.id, "wet", "", "ตรวจพบความเปียกชื้น (ปัสสาวะ/อุจจาระ) กรุณาตรวจ ทำความสะอาด และเปลี่ยนผ้าอ้อม");
            } else delete st.wet;
          }
          checkTurn(db, p);
        }
        d.state = st; d.latest = v; d.last_seen = iso(now);
        return { ok: true, assigned: !!p };
      },
      tick(db) { db.patients.filter((p) => can(db, p.id)).forEach((p) => checkTurn(db, p)); },
      register_device(db, a) {
        needNurse(db);
        if (!/^[A-Za-z0-9_-]{3,40}$/.test(a.p_id)) throw new Error("รหัสอุปกรณ์ใช้ได้เฉพาะ A-Z 0-9 _ - ยาว 3-40 ตัว");
        const k = uid().replace(/-/g, "");
        db.devices = db.devices.filter((d) => d.id !== a.p_id);
        db.devices.push({ id: a.p_id, kind: a.p_kind, patient_id: a.p_patient, last_seen: null, latest: {}, state: {} });
        db.device_keys[a.p_id] = k; return k;
      },
      link_patient_account(db, a) {
        needNurse(db);
        const u = db.profiles.find((p) => p.role === "patient" && p.email.toLowerCase() === a.p_email.trim().toLowerCase());
        if (!u) throw new Error("ไม่พบบัญชีผู้ป่วยอีเมลนี้");
        db.patients.forEach((p) => { if (p.user_id === u.id) p.user_id = null; });
        db.patients.find((p) => p.id === a.p_patient).user_id = u.id;
      },
      set_user_role(db, a) {
        needAdmin(db);
        const u = db.profiles.find((p) => p.id === a.p_user);
        if (!u) throw new Error("ไม่พบบัญชีนี้");
        if (!ROLES[a.p_role]) throw new Error("บทบาทไม่ถูกต้อง");
        if (u.role === "admin" && a.p_role !== "admin" && db.profiles.filter((p) => p.role === "admin").length <= 1) throw new Error("ต้องมีแอดมินอย่างน้อย 1 คน");
        u.role = a.p_role; u.nurse_request = false;
        db.patients.forEach((p) => { if (a.p_role === "patient") { if (p.assigned_nurse === u.id) p.assigned_nurse = null; } else if (p.user_id === u.id) p.user_id = null; });
      },
      set_signup_rule(db, a) { needAdmin(db); db.signup_rules[0].auto_nurse = !!a.p_auto; },
      mark_read(db, a) { if (can(db, a.p_patient)) db.messages.forEach((m) => { if (m.patient_id === a.p_patient && !m.read_at && m.sender_id !== sess.get()) m.read_at = iso(); }); },
      log_access(db) { if (me(db)) db.access_log.push({ id: uid(), user_id: sess.get(), at: iso() }); },
      sensor_trend(db, a) {
        const size = (a.p_hours <= 24 ? 15 : a.p_hours <= 168 ? 120 : 480) * MIN, from = Date.now() - a.p_hours * 3600000, b = {};
        db.readings.filter((r) => r.patient_id === a.p_patient && can(db, r.patient_id) && Date.parse(r.at) >= from).forEach((r) => {
          const t = Math.floor(Date.parse(r.at) / size) * size;
          const o = b[t] || (b[t] = {});
          ["back", "sacrum", "knee", "heel", "ankle", "moisture"].forEach((k) => { if (r[k] !== null) (o[k] || (o[k] = [])).push(r[k]); });
        });
        return Object.keys(b).sort((x, y) => x - y).map((t) => {
          const row = { at: iso(Number(t)) };
          ["back", "sacrum", "knee", "heel", "ankle", "moisture"].forEach((k) => { const l = b[t][k]; row[k] = l ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null; });
          return row;
        });
      }
    };

    // same effects as the database triggers
    function onInsert(db, table, row) {
      const who = me(db);
      if (table === "patients") {
        if (!isNurse(db)) {
          if (who.role !== "patient" || who.nurse_request) throw new Error("ไม่มีสิทธิ์");
          if (db.patients.some((p) => p.user_id === who.id)) throw new Error("บัญชีนี้มีข้อมูลผู้ป่วยแล้ว");
          Object.assign(row, { user_id: who.id, assigned_nurse: null, status: "active", turn_interval_min: 120, hn: row.hn || newHn(), family_name: who.full_name, family_at: iso() });
        }
        if (db.patients.some((p) => p.hn === row.hn)) throw new Error("เลข HN นี้มีอยู่แล้ว");
        Object.assign(row, { status: row.status || "active", turn_interval_min: row.turn_interval_min || 120, last_turn_at: null, created_at: iso() });
        row.turn_due_at = iso(Date.now() + row.turn_interval_min * MIN);
      }
      if (table === "messages") Object.assign(row, { sender_id: who.id, sender_name: who.full_name, created_at: iso(), read_at: null });
      if (table === "wounds") Object.assign(row, { assessed_at: row.assessed_at || iso(), deleted_at: null, created_by: who.id }, stamp(who));
      if (table === "braden") Object.assign(row, stamp(who), { created_by: who.id, assessed_at: iso(), total: ["sensory", "moisture", "activity", "mobility", "nutrition", "friction"].reduce((s, k) => s + Number(row[k]), 0) });
      if (table === "schedules") Object.assign(row, stamp(who), { recorder_id: who.id, created_at: iso(), done_at: null, done_by: null, done_role: null });
      if (table === "nursing_records") {
        Object.assign(row, { nurse_id: who.id, nurse_name: who.full_name, recorder_role: who.role, assessed_at: iso() });
        const p = db.patients.find((x) => x.id === row.patient_id);
        const open = db.alerts.filter((a) => a.patient_id === p.id && !a.resolved_at);
        const close = (a) => { a.resolved_at = iso(); a.resolved_by = who.full_name; };
        const clear = (keys) => db.devices.filter((d) => d.patient_id === p.id).forEach((d) => keys.forEach((k) => delete d.state[k]));
        if (row.result === "escalated") open.forEach((a) => { a.escalated = true; });
        else {
          if (row.result === "turned") p.last_turn_at = iso();
          p.turn_due_at = iso(Date.now() + p.turn_interval_min * MIN);
          open.filter((a) => a.type !== "wet").forEach(close); clear(Object.keys(POINTS));
        }
        if (row.cleaned_wet) { open.filter((a) => a.type === "wet").forEach(close); clear(["wet"]); }
      }
    }
    // family (patient accounts) may add these for their own patient; the rest is nurse only
    const FAMILY_ADD = ["relatives", "nursing_records", "wounds", "braden", "schedules", "messages"];
    function visible(db, table, r) {
      if (!me(db)) return false;
      if (table === "signup_rules") return isAdmin(db);
      if (isNurse(db) || table === "settings") return true;
      if (table === "profiles") return r.id === me(db).id;
      if (table === "access_log") return false;
      return can(db, table === "patients" ? r.id : r.patient_id);
    }
    const tx = (fn) => { const db = load(); const out = fn(db); save(db); return out === undefined ? null : JSON.parse(JSON.stringify(out)); };

    return {
      mode: "demo",
      async familyWrite() { return true; },
      async user() { return me(load()); },
      async signIn(email) { tx((db) => { const u = db.profiles.find((p) => p.email.toLowerCase() === email.trim().toLowerCase()); if (!u) throw new Error("ไม่พบบัญชีนี้ในโหมดทดลอง"); sess.set(u.id); }); },
      async signUp({ email, full_name, phone }) { tx((db) => { if (db.profiles.some((p) => p.email === email)) throw new Error("อีเมลนี้ถูกใช้แล้ว"); const rule = db.signup_rules[0], match = email.split("@")[1]?.toLowerCase() === rule.nurse_domain; db.profiles.push({ id: uid(), email, full_name, phone, role: match && rule.auto_nurse ? "nurse" : "patient", nurse_request: match && !rule.auto_nurse, created_at: iso() }); }); return "สมัครสำเร็จ (โหมดทดลอง)"; },
      async signOut() { sess.set(null); },
      async list(table, o = {}) {
        const db = load();
        let rows = db[table].filter((r) => visible(db, table, r));
        for (const [k, v] of Object.entries(o.eq || {})) rows = rows.filter((r) => r[k] === v);
        for (const k of o.isNull || []) rows = rows.filter((r) => r[k] === null || r[k] === undefined);
        if (o.order) rows = rows.slice().sort((a, b) => String(a[o.order]).localeCompare(String(b[o.order])) * (o.asc ? 1 : -1));
        return JSON.parse(JSON.stringify(rows.slice(0, o.limit || 500)));
      },
      async count(table) { return (await this.list(table, { limit: 1e9 })).length; },
      async insert(table, row) {
        return tx((db) => {
          if (!me(db)) throw new Error("ไม่มีสิทธิ์");
          if (FAMILY_ADD.includes(table)) needAccess(db, row.patient_id);
          else if (table !== "patients") needNurse(db);   // patients is checked in onInsert
          const r = Object.assign({ id: uid() }, row); onInsert(db, table, r); db[table].push(r); return r;
        });
      },
      async update(table, id, patch) {
        return tx((db) => {
          if (table === "profiles" || table === "signup_rules") throw new Error("ไม่มีสิทธิ์");
          const r = db[table].find((x) => x.id === id), who = me(db), nurse = isNurse(db);
          if (!who || !r) throw new Error("ไม่มีสิทธิ์");
          const old = Object.assign({}, r);
          if (table === "patients" && !nurse) {
            if (r.user_id !== who.id) throw new Error("ไม่มีสิทธิ์");
            const keep = {}; ["id", "user_id", "assigned_nurse", "status", "turn_interval_min", "last_turn_at", "turn_due_at", "created_at"].forEach((k) => { keep[k] = r[k]; });
            Object.assign(r, patch, keep, { hn: patch.hn || old.hn, family_name: who.full_name, family_at: iso() });
          } else if (table === "wounds" && !nurse) {
            needAccess(db, r.patient_id); if (r.created_by !== who.id) throw new Error("ซ่อนได้เฉพาะรายการที่คุณบันทึก");
            r.deleted_at = patch.deleted_at;
          } else if (table === "schedules") {
            needAccess(db, r.patient_id); if (nurse) Object.assign(r, patch);
            if (!old.done_at && patch.done_at) Object.assign(r, { done_at: iso(), done_by: who.full_name, done_role: who.role });
          } else { needNurse(db); Object.assign(r, patch); }
          if (table === "patients") {
            if (db.patients.some((p) => p.id !== r.id && p.hn === r.hn)) throw new Error("เลข HN นี้มีอยู่แล้ว");
            if (r.turn_interval_min !== old.turn_interval_min) r.turn_due_at = iso((r.last_turn_at ? Date.parse(r.last_turn_at) : Date.now()) + r.turn_interval_min * MIN);
          }
          return r;
        });
      },
      async remove(table, id) {
        tx((db) => {
          const r = db[table].find((x) => x.id === id);
          if (table === "relatives" && r) needAccess(db, r.patient_id); else needNurse(db);
          db[table] = db[table].filter((x) => x.id !== id);
        });
      },
      async rpc(name, args) { return tx((db) => rpc[name](db, args || {})); },
      async upload(patientId, blob) {
        const url = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(blob); });
        return tx((db) => { needAccess(db, patientId); const path = patientId + "/" + uid(); db.photos[path] = url; return path; });
      },
      async photoUrl(path) { return load().photos[path]; },
      reset() { mem = null; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } sess.set(null); }
    };
  }

  window.POINTS = POINTS;
  window.ROLES = ROLES;
  window.NURSE_DOMAIN = NURSE_DOMAIN;
  window.DB = real ? supa() : demo();
})();
