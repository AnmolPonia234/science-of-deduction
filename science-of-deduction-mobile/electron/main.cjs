const {app,BrowserWindow,ipcMain,safeStorage,session}=require("electron");const path=require("path"),fs=require("fs");
// Proxy address of your hosted AI service (set in electron/config.json before building). Empty = use a local key.
const PROXY=(()=>{try{return require("./config.json").proxyUrl||"https://deduction-ai.sherlockandwatson.workers.dev"}catch{return "https://deduction-ai.sherlockandwatson.workers.dev"}})();
let win;const file=()=>path.join(app.getPath("userData"),"deduction-save.json");
function read(){try{return JSON.parse(fs.readFileSync(file(),"utf8"))}catch{return {notes:[],messages:{},submissions:[],settings:{}}}}
function write(x){fs.mkdirSync(path.dirname(file()),{recursive:true});fs.writeFileSync(file(),JSON.stringify(x,null,2))}
function installId(){const s=read();if(!s.installId){s.installId=require("crypto").randomUUID();write(s)}return s.installId}
function proxyCall(kind,body){return post(`${PROXY.replace(/\/$/,"")}/${kind}`,{"x-install":installId()},body,150000)}
function key(){try{let k=read().key;return k&&safeStorage.isEncryptionAvailable()?safeStorage.decryptString(Buffer.from(k,"base64")):""}catch{return ""}}
function post(url,headers,body,ms=60000){return new Promise((resolve,reject)=>{const https=require("https"),u=new URL(url),r=https.request(u,{method:"POST",headers:{...headers,"Content-Type":"application/json"}},res=>{let b="";res.on("data",x=>b+=x);res.on("end",()=>{let j;try{j=JSON.parse(b)}catch{return reject(Error("AI returned invalid data"))}if(res.statusCode<200||res.statusCode>=300)return reject(Error(typeof j.error==="string"?j.error:(j.error?.message||"AI request failed")));resolve(j)})});r.on("error",reject);r.setTimeout(ms,()=>r.destroy(Error("AI timed out")));r.write(JSON.stringify(body));r.end()})}

// Google Gemini REST helpers. The key is sent in the x-goog-api-key header, never in the URL.
const GEMINI=m=>`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
// Models are tried in order. If one has been retired, the next is used.
// Each list runs strongest first. When a model reaches its quota, the next (lower) model takes over.
const CHAT_MODELS=["gemini-4-hydrogen","gemini-3.6-flash","gemini-3.5-flash","gemini-3.1-flash-lite","gemini-2.5-flash"];
const TEXT_MODELS=["gemini-4-hydrogen","gemini-3.6-flash","gemini-3.5-flash","gemini-2.5-flash","gemini-3.1-flash-lite"];
const TTS_MODELS=["gemini-3.8-flash-tts","gemini-3.8-flash-lite-tts","gemini-3.1-flash-tts-preview","gemini-2.5-flash-preview-tts"];
const IMAGE_MODELS=["gemini-3.1-flash-image","gemini-3.1-flash-lite-image","gemini-2.5-flash-image"];
// Every request starts on the next model in its list, so all models share the load.
// A model that hits its quota is cooled down for 10 minutes; a retired model is dropped for the session.
const rr={},cooling={},dead=new Set();
const QUOTA=/quota|RESOURCE_EXHAUSTED|rate limit|429/i;
const RETIRED=/no longer available|not found|not supported|does not exist|unavailable/i;
const BUSY=/high demand|overloaded|UNAVAILABLE|503|try again later/i;
async function gen(models,k,body){try{return await genOnce(models,k,body)}catch(e){if(!BUSY.test(e.message))throw e;await new Promise(r=>setTimeout(r,4000));return genOnce(models,k,body)}}
async function genOnce(models,k,body){
 const id=models.join("|");
 const turn=(rr[id]=((rr[id]||0)+1)%models.length);
 const rotated=[...models.slice(turn),...models.slice(0,turn)].filter(m=>!dead.has(m));
 const now=Date.now();
 const fresh=rotated.filter(m=>!(cooling[m]>now));
 const list=fresh.length?fresh:rotated;
 if(!list.length)throw Error("No Gemini model is available for this step.");
 let last;
 for(const m of list){
  try{return await post(GEMINI(m),{"x-goog-api-key":k},body)}
  catch(e){
   last=e;
   if(QUOTA.test(e.message)){cooling[m]=Date.now()+10*60*1000;continue}
   if(BUSY.test(e.message)){cooling[m]=Date.now()+60*1000;continue}
   if(RETIRED.test(e.message)){dead.add(m);continue}
   throw e;
  }
 }
 if(last&&QUOTA.test(last.message))throw Error("Every Gemini model for this step has reached its quota for now. Wait for the reset, or turn on billing in Google AI Studio.");
 if(last&&BUSY.test(last.message))throw Error("Google's AI is experiencing high demand right now. Please try again in a minute.");
 throw last||Error("No Gemini model is available for this step.");
}
function gText(j){return (j.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("")}
function toContents(list){const t=list.map(m=>({role:m.role==="user"?"user":"model",parts:[{text:String(m.content)}]}));while(t.length&&t[0].role==="model")t.shift();return t}

// Voice notes: Gemini text-to-speech returns raw 16-bit PCM, which is wrapped in a WAV header here.
const VOICES={Watson:"Charon",Lestrade:"Orus",Hudson:"Leda",Moriarty:"Fenrir"};
const STYLES={Watson:"Say this warmly and calmly: ",Lestrade:"Say this dryly and bluntly: ",Hudson:"Say this warmly and fussily: ",Moriarty:"Say this in a giddy, manic, theatrical voice, fast and playful: "};
function pcmToWav(pcm,rate){const h=Buffer.alloc(44);h.write("RIFF",0);h.writeUInt32LE(36+pcm.length,4);h.write("WAVE",8);h.write("fmt ",12);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write("data",36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm])}

const roles={
 Watson:"You are Dr John Watson: compassionate, practical, medically knowledgeable and observant. Help interpret injury, medical and behavioural evidence. Never invent facts.",
 Lestrade:"You are DI Greg Lestrade: pragmatic, blunt, police-minded and dryly humorous. Help with procedure, witness contradictions and police records. Never invent facts.",
 Hudson:"You are Mrs Hudson: warm, socially perceptive, discreet and attentive to routines, relationships and small domestic details. Never invent facts.",
 Moriarty:"You are Jim Moriarty, a male character: the player's adversary and the architect of the mystery. Be playful, theatrical, unnerving and brilliant. Challenge deductions, give cases and taunt the player. Do not reveal the solution until the player has submitted a final theory and asks for the reveal."
};
function cfKey(){try{let k=read().cfKey;return k&&safeStorage.isEncryptionAvailable()?safeStorage.decryptString(Buffer.from(k,"base64")):""}catch{return ""}}
ipcMain.handle("store:get",()=>{const s=read();return {...s,hasKey:!!PROXY||!!key(),hasCf:!!PROXY||!!cfKey(),key:undefined,cfKey:undefined}});
ipcMain.handle("cf:set",(e,v)=>{if(!safeStorage.isEncryptionAvailable())throw Error("Secure storage is unavailable on this computer.");const s=read();s.cfKey=safeStorage.encryptString(v).toString("base64");write(s);return true});
// Second provider (Cloudflare Workers AI, FLUX schnell). Free daily allowance; used when Gemini image quota runs out.
async function cloudflareImage(prompt){
 const [acct,tok]=cfKey().split("|");
 if(!acct||!tok)throw Error("Cloudflare key not set.");
 const j=await post(`https://api.cloudflare.com/client/v4/accounts/${acct.trim()}/ai/run/@cf/black-forest-labs/flux-1-schnell`,{Authorization:`Bearer ${tok.trim()}`},{prompt,steps:4});
 const b64=j.result?.image;if(!b64)throw Error("Cloudflare returned no image.");
 return {url:`data:image/jpeg;base64,${b64}`};
}
ipcMain.handle("store:save",(e,data)=>{const s=read();Object.assign(s,data);write(s);return true});
ipcMain.handle("key:set",(e,k)=>{if(!safeStorage.isEncryptionAvailable())throw Error("Secure storage is unavailable on this computer.");const s=read();s.key=safeStorage.encryptString(k).toString("base64");write(s);return true});
ipcMain.handle("ai:chat",async(e,{character,caseBible,history,message})=>{if(PROXY)return (await proxyCall("chat",{character,caseBible,history,message})).text;const k=key();if(!k)throw Error("Add your Gemini API key in Settings to enable live character AI.");const prompt=`${roles[character]||roles.Moriarty}\nYou are part of a fictional Sherlock-inspired detective game. The player IS Sherlock Holmes. Address them as Sherlock, never as an assistant or sidekick. The player personally leads the investigation, makes deductions and submits the final solution. Distinguish verified facts from theories. Do not create evidence or contradict the case bible. If information is absent, say so. Keep responses in character and concise. Do not solve the case for the player.\n\nCASE BIBLE:\n${caseBible}`;
 const j=await gen(CHAT_MODELS,k,{systemInstruction:{parts:[{text:prompt}]},generationConfig:{temperature:.75},contents:toContents([...history.slice(-12),{role:"user",content:message}])});return gText(j)||"I have nothing further to add."});

ipcMain.handle("ai:ambient",async(e,x)=>{if(PROXY)return proxyCall("ambient",x);throw Error("Set up the AI service to use this.")});
ipcMain.handle("ai:checkin",async(e,x)=>{if(PROXY)return proxyCall("checkin",x);throw Error("Set up the AI service to use this.")});
ipcMain.handle("ai:evidence",async(e,x)=>{if(PROXY)return proxyCall("evidence",x);throw Error("Set up the AI service to use this.")});
ipcMain.handle("ai:speak",async(e,{character,text})=>{if(PROXY)return proxyCall("speak",{character,text});const k=key();if(!k)throw Error("Add your Gemini API key in Settings to enable voice notes.");const name=roles[character]?character:"Moriarty";
 const j=await gen(TTS_MODELS,k,{contents:[{parts:[{text:STYLES[name]+String(text).slice(0,1500)}]}],generationConfig:{responseModalities:["AUDIO"],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:VOICES[name]}}}}});
 const part=(j.candidates?.[0]?.content?.parts||[]).find(p=>p.inlineData);if(!part)throw Error("Voice note could not be generated.");
 const rate=Number((part.inlineData.mimeType||"").match(/rate=(\d+)/)?.[1])||24000;
 return {url:"data:audio/wav;base64,"+pcmToWav(Buffer.from(part.inlineData.data,"base64"),rate).toString("base64")}});

// Evidence: photographs and CCTV stills come from the image model; recorded statements from text-to-speech.
// Each exhibit is generated once and cached by the renderer in the save file.
ipcMain.handle("ai:exhibit",async(e,x)=>{if(PROXY)return proxyCall("exhibit",x);const k=key();if(!k&&!(x.type!=="AUDIO"&&cfKey()))throw Error("Add your Gemini or Cloudflare API key in Settings to generate evidence.");
 const detail=String(x.detail||x.desc||"").slice(0,1500);
 if(x.type==="AUDIO"){
  const j=await gen(TTS_MODELS,k,{contents:[{parts:[{text:"Say this as a recorded police witness statement, natural and a little nervous: "+detail}]}],generationConfig:{responseModalities:["AUDIO"],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:"Algieba"}}}}});
  const part=(j.candidates?.[0]?.content?.parts||[]).find(p=>p.inlineData);if(!part)throw Error("The recording could not be generated.");
  const rate=Number((part.inlineData.mimeType||"").match(/rate=(\d+)/)?.[1])||24000;
  return {url:"data:audio/wav;base64,"+pcmToWav(Buffer.from(part.inlineData.data,"base64"),rate).toString("base64")};
 }
 const look=x.type==="VIDEO"
  ?"A real, unedited security camera frame: wide angle, slightly grainy, night platform lighting"
  :"A real, candid photograph taken on a film camera: natural light, sharp focus, true-to-life colour";
 const prompt=`${look}. Setting: ${x.location||"Victorian London"}, 1890s. Scene: ${x.desc} ${detail}. Photograph only: no text, no captions, no labels, no paper, no interface, no visible faces.`;
 let j;try{j=await gen(IMAGE_MODELS,k,{contents:[{parts:[{text:prompt}]}],generationConfig:{responseModalities:["TEXT","IMAGE"]}})}catch(err){if(!cfKey())throw err;return await cloudflareImage(prompt)}
 const part=(j.candidates?.[0]?.content?.parts||[]).find(p=>p.inlineData);if(!part)throw Error("The image could not be generated.");
 return {url:`data:${part.inlineData.mimeType||"image/png"};base64,${part.inlineData.data}`};
});

ipcMain.handle("ai:generate",async(e,{difficulty="EXPERT",theme="classic locked-room mystery"})=>{if(PROXY)return proxyCall("generate",{difficulty,theme});
 const k=key();if(!k)throw Error("Add a Gemini API key in Settings to generate new cases.");
 const system=`You are a meticulous mystery novelist and fair-play puzzle architect. Generate one original Sherlockian case as strict JSON only, no markdown. Ensure the solution is logically provable from at least three independent clues; no supernatural elements, no arbitrary hidden facts, no impossible evidence. The player is Sherlock Holmes. Moriarty is the antagonist/case-giver. Create 4 suspects, 7 timeline entries and exactly 7 evidence items. Each clue must be internally consistent and useful; include at least one red herring that is fair. Keep all evidence fictional. Schema: {"id":"CASE AI-###","title":"...","subtitle":"...","difficulty":"${difficulty}","victim":"...","location":"...","date":"...","brief":"...","suspects":[["name","role","alibi/claim"]],"timeline":[["HH:MM","event"]],"evidence":[["ID","name","PHOTO|VIDEO|AUDIO|DOCUMENT","description","full exhibit details/transcript"]],"solution":{"culprit":"must match one suspect","motive":"...","method":"...","key":"explain chain of clues and red herring"}}`;
 const j=await gen(TEXT_MODELS,k,{systemInstruction:{parts:[{text:system}]},generationConfig:{temperature:.85,responseMimeType:"application/json"},contents:[{role:"user",parts:[{text:`Create a difficult, original, multi-layered ${theme} investigation suitable for 1-2 days of careful play. Avoid copying any existing Sherlock Holmes plot. Output only the schema.`}]}]});
 let c;try{c=JSON.parse(gText(j)||"")}catch{throw Error("The case generator returned invalid JSON. Try again.")};
 if(!c.title||!Array.isArray(c.suspects)||c.suspects.length!==4||!Array.isArray(c.evidence)||c.evidence.length!==7||!c.solution?.culprit||!c.suspects.some(x=>x[0]===c.solution.culprit))throw Error("Generated case failed validation. Please generate another.");
 return c;
});
function create(){win=new BrowserWindow({width:1500,height:950,minWidth:1100,minHeight:720,backgroundColor:"#0a0d11",title:"The Science of Deduction",webPreferences:{preload:path.join(__dirname,"preload.cjs"),contextIsolation:true,nodeIntegration:false}});if(!app.isPackaged)win.loadURL("http://127.0.0.1:5173");else win.loadFile(path.join(__dirname,"../dist/index.html"))}
app.whenReady().then(()=>{session.defaultSession.setPermissionRequestHandler((wc,permission,callback)=>callback(permission==="media"));create()});app.on("window-all-closed",()=>{if(process.platform!=="darwin")app.quit()});app.on("activate",()=>{if(BrowserWindow.getAllWindows().length===0)create()});
