// Private DailyFlow mail relay. Keep this project and its source private.
const KEY = "__PAIRING_KEY__";
const OWNER = "pmknexasolutions@gmail.com";

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function signature(text) {
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(text, KEY, Utilities.Charset.UTF_8));
}

function doPost(e) {
  try {
    const {payload, mac} = JSON.parse(e.postData.contents);
    if (!payload || signature(payload) !== mac) return reply({ok:false});
    const msg = JSON.parse(payload);
    if (Math.abs(Date.now() - msg.time) > 120000 ||
        Session.getEffectiveUser().getEmail().toLowerCase() !== OWNER)
      return reply({ok:false});
    const result = {ok:true, proof:signature("confirmed:" + msg.nonce)};
    if (msg.check) return reply(result);
    const lock = LockService.getScriptLock();
    lock.waitLock(4000);
    try {
      const props = PropertiesService.getScriptProperties();
      const seen = JSON.parse(props.getProperty("sent") || "[]");
      if (!seen.includes(msg.id)) {
        MailApp.sendEmail({to:msg.to,subject:msg.subject,body:msg.text,name:"PMK · DailyFlow"});
        props.setProperty("sent",JSON.stringify(seen.concat(msg.id).slice(-140)));
      }
      return reply(result);
    } finally { lock.releaseLock(); }
  } catch (err) { return reply({ok:false}); }
}
