// Phone and browser bridge. The desktop app gets window.deduction from its preload script;
// on a phone the same API is provided here, talking to the AI proxy directly and saving to local storage.
const PROXY = (import.meta.env.VITE_PROXY_URL || "").replace(/\/$/, "");
if (!window.deduction) {
  const SAVE = "science-of-deduction-save";
  const read = () => { try { return JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { return {}; } };
  const write = s => { try { localStorage.setItem(SAVE, JSON.stringify(s)); } catch { /* storage full: keep playing without saving this item */ } };
  const install = () => { const s = read(); if (!s.installId) { s.installId = crypto.randomUUID(); write(s); } return s.installId; };
  const call = async (kind, body) => {
    if (!PROXY) throw new Error("No AI service is set. Build the app with VITE_PROXY_URL set to your proxy address.");
    const r = await fetch(`${PROXY}/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-install": install() },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "AI request failed");
    return j;
  };
  window.deduction = {
    get: async () => { const s = read(); return { ...s, hasKey: !!PROXY, hasCf: !!PROXY, key: undefined, cfKey: undefined }; },
    save: async data => { write({ ...read(), ...data }); return true; },
    setKey: async () => true,
    setCf: async () => true,
    chat: async x => (await call("chat", x)).text,
    generate: x => call("generate", x),
    speak: x => call("speak", x),
    exhibit: x => call("exhibit", x),
    checkin: x => call("checkin", x),
    ambient: x => call("ambient", x),
    evidence: x => call("evidence", x)
  };
}
