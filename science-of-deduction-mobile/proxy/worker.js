// The Science of Deduction: AI proxy. Keeps the API keys on the server so players never need one.
// Secrets (set with wrangler, never in the app): GEMINI_KEY, CF_ACCOUNT_ID, CF_API_TOKEN
// Optional KV binding USAGE enables a daily request limit per copy of the game.

const DAILY_LIMIT = 300;
const CHAT_MODELS = ["gemini-4-hydrogen","gemini-3.6-flash","gemini-3.5-flash","gemini-3.1-flash-lite","gemini-2.5-flash"];
const TEXT_MODELS = ["gemini-4-hydrogen","gemini-3.6-flash","gemini-3.5-flash","gemini-2.5-flash","gemini-3.1-flash-lite"];
const TTS_MODELS = ["gemini-3.8-flash-tts","gemini-3.8-flash-lite-tts","gemini-3.1-flash-tts-preview","gemini-2.5-flash-preview-tts"];
const IMAGE_MODELS = ["gemini-3.1-flash-image","gemini-3.1-flash-lite-image","gemini-2.5-flash-image"];

const ROLES = {
  Watson: "You are Dr John Watson: compassionate, practical, medically knowledgeable and observant. Help interpret injury, medical and behavioural evidence. Never invent facts.",
  Lestrade: "You are DI Greg Lestrade: pragmatic, blunt, police-minded and dryly humorous. Help with procedure, witness contradictions and police records. Never invent facts.",
  Hudson: "You are Mrs Hudson: warm, socially perceptive, discreet and attentive to routines, relationships and small domestic details. Never invent facts.",
  Moriarty: "You are Jim Moriarty, a male character: the player's adversary and the architect of the mystery. Be playful, theatrical, unnerving and brilliant. Challenge deductions, give cases and taunt the player. Do not reveal the solution until the player has submitted a final theory and asks for the reveal."
};
const SPEAK_RULES = "Speak in character, in the first person. If you cannot do something the player asks for, say so plainly and offer what you can do instead. Never claim to have done something you did not do. Write like real texting between people who know each other. Everyday life at 221B is fair game: pets, plants, food, the weather, household chores. Never invent case evidence and never reveal or hint at the culprit. Jim Moriarty is male: always use he and him. Dr Watson and Inspector Lestrade are male: use he and him. Mrs Hudson is female: use she and her.";
const VOICES = { Watson: "Charon", Lestrade: "Orus", Hudson: "Leda", Moriarty: "Fenrir" };
const STYLES = {
  Watson: "Say this warmly and calmly: ", Lestrade: "Say this dryly and bluntly: ",
  Hudson: "Say this warmly and fussily: ", Moriarty: "Say this in a giddy, manic, theatrical voice, fast and playful: "
};
const EXHIBIT_VOICE = "Algieba";

// Models that hit their quota are cooled down for 10 minutes; retired models are dropped.
const rr = {}, cooling = {}, dead = new Set();
const QUOTA = /quota|RESOURCE_EXHAUSTED|rate limit|429/i;
const RETIRED = /no longer available|not found|not supported|does not exist|unavailable/i;
const GEMINI = m => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

// "High demand" is temporary: try the next model, then wait a few seconds and try once more.
const BUSY = /high demand|overloaded|UNAVAILABLE|503|try again later/i;
async function gemini(models, env, body) {
  try { return await geminiOnce(models, env, body); }
  catch (e) {
    if (!BUSY.test(e.message)) throw e;
    await new Promise(r => setTimeout(r, 4000));
    return geminiOnce(models, env, body);
  }
}

async function geminiOnce(models, env, body) {
  const id = models.join("|");
  const turn = (rr[id] = ((rr[id] || 0) + 1) % models.length);
  const rotated = [...models.slice(turn), ...models.slice(0, turn)].filter(m => !dead.has(m));
  const now = Date.now();
  const fresh = rotated.filter(m => !(cooling[m] > now));
  const list = fresh.length ? fresh : rotated;
  if (!list.length) throw new Error("No Gemini model is available for this step.");
  let last;
  for (const m of list) {
    const r = await fetch(GEMINI(m), {
      method: "POST",
      headers: { "x-goog-api-key": env.GEMINI_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const msg = j.error?.message || `HTTP ${r.status}`;
    last = new Error(msg);
    if (QUOTA.test(msg) || r.status === 429) { cooling[m] = Date.now() + 10 * 60 * 1000; continue; }
    if (BUSY.test(msg) || r.status === 503) { cooling[m] = Date.now() + 60 * 1000; continue; }
    if (RETIRED.test(msg)) { dead.add(m); continue; }
    throw last;
  }
  if (last && BUSY.test(last.message)) throw new Error("Google's AI is experiencing high demand right now. Please try again in a minute.");
  if (last && QUOTA.test(last.message)) throw new Error("Every Gemini model for this step has reached its quota for now. Please try again later.");
  throw last || new Error("No Gemini model is available for this step.");
}

const txt = j => (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
const audioPart = j => (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData);
const toContents = list => {
  const t = list.map(m => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: String(m.content) }] }));
  while (t.length && t[0].role === "model") t.shift();
  return t;
};

function b64ToBytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function bytesToB64(u) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
function pcmToWav(pcm, rate) {
  const h = new ArrayBuffer(44), v = new DataView(h);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h), 0); out.set(pcm, 44); return out;
}

async function speakUrl(env, text, voice, style) {
  const j = await gemini(TTS_MODELS, env, {
    contents: [{ parts: [{ text: style + String(text).slice(0, 1500) }] }],
    generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
  });
  const part = audioPart(j);
  if (!part) throw new Error("Voice note could not be generated.");
  const rate = Number((part.inlineData.mimeType || "").match(/rate=(\d+)/)?.[1]) || 24000;
  return "data:audio/wav;base64," + bytesToB64(pcmToWav(b64ToBytes(part.inlineData.data), rate));
}

async function imageUrl(env, prompt) {
  try {
    const j = await gemini(IMAGE_MODELS, env, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } });
    const part = (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData);
    if (!part) throw new Error("The image could not be generated.");
    return `data:${part.inlineData.mimeType || "image/png"};base64,${part.inlineData.data}`;
  } catch (err) {
    if (!env.CF_API_TOKEN) throw err;
    // Second provider: Cloudflare Workers AI (FLUX schnell), used when Gemini image quota is gone.
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, steps: 4 })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.result?.image) throw new Error("Cloudflare returned no image.");
    return `data:image/jpeg;base64,${j.result.image}`;
  }
}


// ---- Case generation and fairness check ----
function caseRules(difficulty) {
  return `You are a meticulous mystery novelist and fair-play puzzle architect. Generate one original Sherlockian case as strict JSON only, no markdown.
The player is Sherlock Holmes and must solve it from the six to nine exhibits alone. Make it hard, but fair:
1. The culprit must be proven by at least three exhibits. List their IDs in solution.key_evidence.
2. Every fact used in the solution must appear in an exhibit's description or detail text. Do not rely on facts that exist only in the solution.
3. Every suspect must be narrowed or cleared by at least one exhibit. Include at least two red herrings, and an exhibit must explicitly refute each one.
4. The culprit must be identified by a concrete physical or documentary clue (for example a timetable, a glove, handwriting, a key log), not only by a witness who saw nothing useful.
5. No supernatural elements, no arbitrary hidden facts, no impossible evidence. Keep all evidence fictional.
Create 4 suspects, 7 timeline entries and exactly 7 evidence items. Schema:
{"id":"CASE AI-###","title":"...","subtitle":"...","difficulty":"${difficulty}","victim":"...","location":"...","date":"...","brief":"...","suspects":[["name","role","alibi/claim"]],"timeline":[["HH:MM","event"]],"evidence":[["ID","name","PHOTO|VIDEO|AUDIO|DOCUMENT","description","full exhibit details/transcript"]],"solution":{"culprit":"must match one suspect","key_evidence":["IDs of at least three exhibits"],"motive":"...","method":"...","key":"explain the chain of clues step by step and name each red herring"}}`;
}

async function draftCase(b, env) {
  const difficulty = b.difficulty || "EXPERT", theme = b.theme || "classic locked-room mystery";
  const j = await gemini(TEXT_MODELS, env, {
    systemInstruction: { parts: [{ text: caseRules(difficulty) }] },
    generationConfig: { temperature: 0.85, responseMimeType: "application/json" },
    contents: [{ role: "user", parts: [{ text: `Create a hard but fair, original ${theme} investigation for careful play. Avoid copying any existing Sherlock Holmes plot. Output only the JSON.` }] }]
  });
  try { return JSON.parse(txt(j) || ""); } catch { throw new Error("The case generator returned invalid JSON."); }
}

function validateCase(c) {
  const ids = new Set((c.evidence || []).map(e => e[0]));
  const culpritSurname = (c.solution?.culprit || "").split(" ").pop().toLowerCase();
  const ok = c.title && Array.isArray(c.suspects) && c.suspects.length === 4
    && Array.isArray(c.evidence) && c.evidence.length === 7
    && c.solution?.culprit && c.suspects.some(x => x[0] === c.solution.culprit)
    && Array.isArray(c.solution.key_evidence) && c.solution.key_evidence.length >= 3
    && c.solution.key_evidence.every(id => ids.has(id))
    && c.solution.motive && c.solution.method
    && JSON.stringify(c.evidence).toLowerCase().includes(culpritSurname);
  if (!ok) throw new Error("Generated case failed validation.");
}

// A second pass solves the case from the exhibits only, with no answer key.
// The draft passes only if it names the same culprit, with a unique answer and supporting exhibits.
async function auditSolvable(c, env) {
  const view = { title: c.title, brief: c.brief, suspects: c.suspects, timeline: c.timeline, evidence: c.evidence };
  const j = await gemini(TEXT_MODELS, env, {
    systemInstruction: { parts: [{ text: "You are a strict detective. Using ONLY the suspects, timeline and exhibits given, decide who is responsible. Do not guess. Reply with JSON only: {\"culprit\":\"exact suspect name, or NONE\",\"evidence\":[\"exhibit IDs that prove it\"],\"unique\":true or false}. Set unique to false if the exhibits allow more than one suspect, or if the proof needs facts that are not in the exhibits." }] },
    generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
    contents: [{ role: "user", parts: [{ text: JSON.stringify(view) }] }]
  });
  let r; try { r = JSON.parse(txt(j) || ""); } catch { return false; }
  return r.unique === true && r.culprit === c.solution.culprit && Array.isArray(r.evidence) && r.evidence.length >= 2;
}

const HANDLERS = {
  async chat(b, env) {
    const prompt = `${ROLES[b.character] || ROLES.Moriarty} ${SPEAK_RULES}\nYou are part of a fictional Sherlock-inspired detective game. The player IS Sherlock Holmes. Address them as Sherlock, never as an assistant or sidekick. The player personally leads the investigation, makes deductions and submits the final solution. Distinguish verified facts from theories. Do not create evidence or contradict the case bible. If information is absent, say so. Keep responses in character and concise. Do not solve the case for the player.\n\nCASE BIBLE:\n${b.caseBible}`;
    const j = await gemini(CHAT_MODELS, env, {
      systemInstruction: { parts: [{ text: prompt }] },
      generationConfig: { temperature: 0.75 },
      contents: toContents([...(b.history || []).slice(-12), { role: "user", content: b.message }])
    });
    return { text: txt(j) || "I have nothing further to add." };
  },

  // Baker Street group chat: everyday household banter, and replies when the player writes in it.
  async ambient(b, env) {
    const caseLine = b.caseTitle ? `The current case is "${b.caseTitle}". You may lightly refer to it, but never invent evidence and never reveal or hint at the culprit.` : "";
    const replyLine = b.playerMessage ? `Sherlock just wrote: "${b.playerMessage}". Reply to it in character.` : "Start a fresh bit of household chatter, such as an odd thing found in the fridge, the plants, the kettle, dinner, or the weather.";
    const prompt = `You write the group chat of the household at 221B Baker Street, London, in the 1890s, as text messages. Sherlock is the player and is in the chat.
Members:
- Dr Watson: kind, a little silly, lives with Sherlock, often worried about him.
- Mrs Hudson: the landlady, female, motherly. She worries whether Sherlock is eating and asks him to water the plants.
- Inspector Lestrade: male, grumpy, texts Sherlock about work.
${replyLine}
${caseLine}
Write 2 to 4 short messages, each in the speaker's own voice. Avoid repeating these recent lines: ${JSON.stringify(b.recent || [])}.
Return JSON only: {"lines":[{"from":"Dr Watson|Mrs Hudson|Inspector Lestrade","text":"..."}]}`;
    const j = await gemini(CHAT_MODELS, env, {
      systemInstruction: { parts: [{ text: prompt }] },
      generationConfig: { temperature: 1.0, responseMimeType: "application/json" },
      contents: [{ role: "user", parts: [{ text: "Write the chat now." }] }]
    });
    let r; try { r = JSON.parse(txt(j) || ""); } catch { return { lines: [] }; }
    // Match names loosely, since the model may write "Watson" or "Dr. Watson". Anyone else is dropped.
    const speaker = f => {
      const t = String(f || "").toLowerCase();
      if (t.includes("watson")) return "Dr Watson";
      if (t.includes("hudson")) return "Mrs Hudson";
      if (t.includes("lestrade")) return "Inspector Lestrade";
      return null;
    };
    const lines = (Array.isArray(r.lines) ? r.lines : [])
      .map(l => ({ from: speaker(l.from), text: typeof l.text === "string" ? l.text.trim() : "" }))
      .filter(l => l.from && l.text)
      .slice(0, 4)
      .map(l => ({ from: l.from, text: l.text.slice(0, 300) }));
    return { lines };
  },

  // Unprompted message from a contact about the case the player has opened.
  async checkin(b, env) {
    const name = ROLES[b.character] ? b.character : "Moriarty";
    const prompt = `${ROLES[name]} ${SPEAK_RULES}\n\nYou are sending the player an unprompted text about the case below. Keep it to one to three short lines. The case has ${b.total} exhibits. ${b.submitted ? "The player has already submitted a theory." : "The player has not submitted a theory yet."} Open by naming the case title. Refer to one concrete fact from the case bible. Encourage, tease or challenge as your character would. If you are Jim Moriarty, taunt the player, and tell them that if this one is beyond them they should say so. Never name or hint at the culprit.\n\nCASE BIBLE:\n${b.caseBible}`;
    const j = await gemini(CHAT_MODELS, env, {
      systemInstruction: { parts: [{ text: prompt }] },
      generationConfig: { temperature: 0.9 },
      contents: [{ role: "user", parts: [{ text: "Send your message now." }] }]
    });
    return { text: txt(j) || "..." };
  },

  // Evidence on request: the character produces one new exhibit that fits the case, or says it cannot.
  async evidence(b, env) {
    const existing = b.existing || [];
    const nums = existing.map(e => parseInt(String(e.id).replace(/\D/g, "")) || 0);
    const nextId = "E-" + String(Math.max(0, ...nums) + 1).padStart(2, "0");
    const prompt = `${ROLES.Lestrade} ${SPEAK_RULES}

The player asked you for evidence: "${b.request}". Create ONE new exhibit that police or records could plausibly hold. It must be consistent with every existing exhibit and the timeline, and must fit the solution. It must help the player reason without naming the culprit outright or revealing the solution. If no fair exhibit can be produced, set exhibit to null and say so in character. The exhibit ID must be ${nextId}. Return JSON only:
{"message":"what you say when you send it, in character","exhibit":null or ["${nextId}","name","PHOTO|VIDEO|AUDIO|DOCUMENT","short description","full detail text"]}

CASE BIBLE:
${b.caseBible}

SOLUTION (for consistency only; never reveal it):
${JSON.stringify(b.solution || {})}

EXISTING EXHIBITS:
${JSON.stringify(existing)}`;
    const j = await gemini(TEXT_MODELS, env, {
      systemInstruction: { parts: [{ text: prompt }] },
      generationConfig: { temperature: 0.7, responseMimeType: "application/json" },
      contents: [{ role: "user", parts: [{ text: "Produce the JSON now." }] }]
    });
    let r; try { r = JSON.parse(txt(j) || ""); } catch { return { message: "I can't find anything on that. Try a different request.", exhibit: null }; }
    const x = r.exhibit;
    const ok = Array.isArray(x) && x.length === 5 && x[0] === nextId
      && ["PHOTO", "VIDEO", "AUDIO", "DOCUMENT"].includes(x[2]) && x.slice(1).every(v => typeof v === "string" && v.trim());
    return {
      message: String(r.message || "I have nothing further to add."),
      exhibit: ok ? { id: x[0], name: x[1], type: x[2], desc: x[3], detail: x[4] } : null
    };
  },

  async speak(b, env) {
    const name = ROLES[b.character] ? b.character : "Moriarty";
    return { url: await speakUrl(env, b.text, VOICES[name], STYLES[name]) };
  },

  async generate(b, env) {
    // Build a case, check its structure, then have a second pass solve it from the exhibits alone.
    // Only a case the solver can crack, and crack to the right culprit, is returned.
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const c = await draftCase(b, env);
        validateCase(c);
        if (await auditSolvable(c, env)) return c;
        lastErr = new Error("A draft could not be solved from its exhibits.");
      } catch (e) {
        if (/quota/i.test(e.message)) throw e;
        lastErr = e;
      }
    }
    throw new Error("Could not build a fair, solvable case after 3 tries. Please generate again. " + (lastErr?.message || ""));
  },

  async exhibit(x, env) {
    const detail = String(x.detail || x.desc || "").slice(0, 1500);
    if (x.type === "AUDIO") {
      return { url: await speakUrl(env, detail, EXHIBIT_VOICE, "Say this as a recorded police witness statement, natural and a little nervous: ") };
    }
    const look = x.type === "VIDEO"
      ? "A real, unedited security camera frame: wide angle, slightly grainy, night platform lighting"
      : "A real, candid photograph taken on a film camera: natural light, sharp focus, true-to-life colour";
    const prompt = `${look}. Setting: ${x.location || "Victorian London"}, 1890s. Scene: ${x.desc} ${detail}. Photograph only: no text, no captions, no labels, no paper, no interface, no visible faces.`;
    return { url: await imageUrl(env, prompt) };
  }
};

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, x-install", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...CORS } });

// Optional per-copy daily limit, stored in KV. Without the USAGE binding, no limit is applied.
async function allowed(env, install) {
  if (!env.USAGE) return true;
  const key = `${new Date().toISOString().slice(0, 10)}:${install}`;
  const n = Number((await env.USAGE.get(key)) || 0);
  if (n >= DAILY_LIMIT) return false;
  await env.USAGE.put(key, String(n + 1), { expirationTtl: 172800 });
  return true;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const kind = new URL(req.url).pathname.replace(/^\/+/, "");
    if (!HANDLERS[kind]) return json({ error: "Unknown request" }, 404);
    const install = req.headers.get("x-install") || "";
    if (!/^[a-z0-9-]{8,64}$/i.test(install)) return json({ error: "Missing install id" }, 400);
    if (!(await allowed(env, install))) return json({ error: "Daily AI limit reached for this copy of the game. It resets at midnight UTC." }, 429);
    try {
      return json(await HANDLERS[kind](await req.json(), env));
    } catch (e) {
      return json({ error: e.message }, 502);
    }
  }
};
