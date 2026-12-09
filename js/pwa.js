/* ปุ่มติดตั้งแอป (PWA) ทำงานแยกจากระบบเรนเดอร์หลักของเว็บ */
(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((err) => console.error("SW register failed", err));
    });
  }

  let deferredPrompt = null;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  function makeButton() {
    const btn = document.createElement("button");
    btn.id = "pwa-install-btn";
    btn.type = "button";
    btn.textContent = "ติดตั้งแอป";
    Object.assign(btn.style, {
      position: "fixed", right: "16px", bottom: "16px", zIndex: "9999",
      padding: "10px 16px", borderRadius: "10px", border: "none",
      background: "linear-gradient(150deg,#122c47,#1d7a8c)", color: "#fff",
      fontSize: "14px", cursor: "pointer", boxShadow: "0 6px 18px rgba(8,18,30,.25)"
    });
    document.body.appendChild(btn);
    return btn;
  }

  if (isStandalone()) return; // already installed, don't show the button

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const btn = document.getElementById("pwa-install-btn") || makeButton();
    btn.style.display = "block";
    btn.onclick = async () => {
      btn.style.display = "none";
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
    };
  });

  window.addEventListener("appinstalled", () => {
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.remove();
  });

  // iOS Safari: beforeinstallprompt doesn't exist — show manual instructions instead.
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIos && !isStandalone()) {
    window.addEventListener("load", () => {
      const btn = makeButton();
      btn.onclick = () => alert("ติดตั้งแอปบน iPhone/iPad:\n1. แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) แถบด้านล่างของ Safari\n2. เลือก \"เพิ่มไปยังหน้าจอโฮม\"");
    });
  }
})();
