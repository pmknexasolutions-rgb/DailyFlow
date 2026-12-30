// DailyFlow Replies. Use a NEW private standalone project. No deployment.
const PAIR_CODE = "__PAIR__";
const MANAGER = "pmknexasolutions@gmail.com";
const SERVICE = "https://dailyflow-backend-1dx5.onrender.com/api/google/replies/";

function post_(path, data) {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== MANAGER)
    throw Error("Use the DailyFlow manager mailbox.");
  const res = UrlFetchApp.fetch(SERVICE + path, {
    method:"post", muteHttpExceptions:true, contentType:"application/json",
    headers:{Authorization:"Bearer " + ScriptApp.getIdentityToken()},
    payload:JSON.stringify(data)
  });
  if (res.getResponseCode() !== 200)
    throw Error("DailyFlow returned " + res.getResponseCode() +
      (path === "pair" ? ". Copy a fresh Code.gs and run connectReplies again." : ". Retry later."));
  return JSON.parse(res.getContentText());
}

function connectReplies() {
  if (Gmail.Users.getProfile("me").emailAddress.toLowerCase() !== MANAGER)
    throw Error("Use the manager Gmail account.");
  const old = ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==="checkReplies");
  const timer = ScriptApp.newTrigger("checkReplies").timeBased().everyMinutes(5).create();
  try { post_("pair", {code:PAIR_CODE}); }
  catch(err) { ScriptApp.deleteTrigger(timer); throw err; }
  old.forEach(t=>ScriptApp.deleteTrigger(t));
  console.log("Reply approval connected. Return to DailyFlow and refresh.");
}

function plain_(part) {
  if (part.filename) return "";
  if (part.mimeType === "text/plain" && part.body && part.body.data)
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(part.body.data)).getDataAsString();
  if (!String(part.mimeType).startsWith("multipart/")) return "";
  for (const item of part.parts || []) {
    const text = plain_(item);
    if (text) return text;
  }
  return "";
}

function parseReply_(msg) {
  if ((msg.labelIds || []).some(x=>["SPAM","TRASH","SENT","DRAFT"].includes(x))) return;
  const headers = msg.payload.headers || [];
  const values = name => headers.filter(h=>h.name.toLowerCase() === name).map(h=>h.value);
  const field = name => values(name).length===1 ? values(name)[0].trim() : "";
  if (!field("in-reply-to") || values("auto-submitted").some(x=>x.toLowerCase()!=="no")) return;
  const ticket = field("subject").match(/\[DF-([a-f0-9]{32})-([A-Za-z0-9_-]{43})\]$/);
  if (!ticket) return;
  const from = field("from").toLowerCase();
  const angle = from.match(/^[^<>]*<([^<>]+)>$/);
  const sender = angle ? angle[1] : from;
  if (!/^[^@\s,;<>]+@[a-z0-9.-]+$/.test(sender)) return;
  const report = values("authentication-results").find(x=>/^\s*mx\.google\.com\s*;/i.test(x)) || "";
  const passed = report.match(/\bdmarc=pass\b[^;]*?\bheader\.from=([a-z0-9.-]+)/i);
  if (!passed || passed[1].toLowerCase()!==sender.split("@")[1]) return;
  const text = plain_(msg.payload).trim();
  const command = text.split(/\r?\n/)[0].trim().toUpperCase();
  if (!["APPROVE","REJECT"].includes(command)) return;
  if (text.split(/\r?\n/).slice(1).some(line=>/^\s*(APPROVE|REJECT)\s*$/i.test(line))) return;
  return {id:ticket[1], proof:ticket[2], sender, command};
}

function checkReplies() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const seen = new Set(JSON.parse(props.getProperty("done") || "[]"));
    const list = Gmail.Users.Messages.list("me", {
      q:'newer_than:15d subject:DailyFlow subject:request -from:me -in:spam -in:trash',
      maxResults:300
    });
    const messages = (list.messages || []).filter(m=>!seen.has(m.id)).reverse();
    const start = Date.now();
    for (const m of messages) {
      if (Date.now()-start > 240000) break;
      const msg = Gmail.Users.Messages.get("me",m.id,{format:"full"});
      const result = parseReply_(msg);
      if (result) post_("decide",result);
      seen.add(m.id);
      props.setProperty("done",JSON.stringify([...seen].slice(-350)));
    }
  } finally { lock.releaseLock(); }
}
