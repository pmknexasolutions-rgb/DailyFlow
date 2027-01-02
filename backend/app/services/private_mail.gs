// Private PMK DailyFlow project. Do not publish or share the script.
const DAILYFLOW_URL = "https://dailyflow-backend-1dx5.onrender.com/api/mail/worker";
const DAILYFLOW_TOKEN = "__WORKER_KEY__";

function connectDailyFlow() {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== "pmknexasolutions@gmail.com") {
    throw Error("Please use the manager Google account pmknexasolutions@gmail.com.");
  }
  MailApp.getRemainingDailyQuota();
  const old = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "checkDailyFlow");
  const timer = ScriptApp.newTrigger("checkDailyFlow").timeBased().everyMinutes(5).create();
  try {
    dailyFlowCall_("install", {});
  } catch (error) {
    ScriptApp.deleteTrigger(timer);
    throw error;
  }
  old.forEach(t => ScriptApp.deleteTrigger(t));
  console.log("Connected. Return to DailyFlow and refresh Leave & permissions.");
}

function dailyFlowCall_(action, data) {
  const response = UrlFetchApp.fetch(DAILYFLOW_URL, {
    method:"post", contentType:"application/json", muteHttpExceptions:true,
    headers:{"Authorization":"Bearer " + DAILYFLOW_TOKEN},
    payload:JSON.stringify({action, ...data})
  });
  if (response.getResponseCode() !== 200) {
    throw Error("DailyFlow returned " + response.getResponseCode() + ". Check your setup or retry in one minute.");
  }
  return JSON.parse(response.getContentText());
}

function checkDailyFlow() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const seen = JSON.parse(props.getProperty("sentJobs") || "[]");
    const {jobs} = dailyFlowCall_("poll", {});
    let remaining = MailApp.getRemainingDailyQuota();
    for (const job of jobs) {
      if (!seen.includes(job.id)) {
        if (remaining < 1) break;
        try {
          MailApp.sendEmail({to:job.to,subject:job.subject,body:job.text,name:"PMK · DailyFlow"});
        } catch (error) {
          dailyFlowCall_("failed", {id:job.id});
          continue;
        }
        remaining--;
        seen.push(job.id);
        props.setProperty("sentJobs", JSON.stringify(seen.slice(-140)));
      }
      dailyFlowCall_("sent", {id:job.id});
    }
  } finally { lock.releaseLock(); }
}
