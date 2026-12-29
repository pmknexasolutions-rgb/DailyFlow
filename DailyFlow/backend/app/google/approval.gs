// DailyFlow Workspace. New project only. Never paste over your email sender.
const BASE = "https://dailyflow-backend-1dx5.onrender.com/api/google/";
const OWNER = "pmknexasolutions@gmail.com";
const PAIR = "__PAIR__";

function connectWorkspace() {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== OWNER)
    throw Error("Use the PMK manager account.");
  const props = PropertiesService.getScriptProperties();
  const linked = call_("pair", {code: PAIR});
  props.setProperty("key",linked.key);
  const old = ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==="dailyMaintenance");
  ScriptApp.newTrigger("dailyMaintenance").timeBased().everyDays(1).atHour(2).create();
  old.forEach(t=>ScriptApp.deleteTrigger(t));
  console.log("Manager linked. Install the Gmail add-on under Deploy > Test deployments.");
}

function call_(path, body) {
  const response = UrlFetchApp.fetch(BASE+path, {
    method:"post",contentType:"application/json",muteHttpExceptions:true,
    headers:{Authorization:"Bearer "+ScriptApp.getIdentityToken()},
    payload:JSON.stringify(body)
  });
  let result;
  try {result=JSON.parse(response.getContentText());} catch(e){throw Error("DailyFlow unavailable. Retry shortly.");}
  if(response.getResponseCode()!==200) throw Error(result.error||"DailyFlow rejected the request.");
  return result;
}

function safe_(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function card_(text,buttons) {
  const section=CardService.newCardSection().addWidget(CardService.newTextParagraph().setText(text));
  if(buttons) section.addWidget(buttons);
  return CardService.newCardBuilder().setHeader(CardService.newCardHeader()
    .setTitle("PMK DailyFlow").setSubtitle("Leave & permissions")).addSection(section).build();
}
function homeCard(){return card_("Open a DailyFlow request email to review it here.");}

function requestCard(e) {
  try {
    GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
    const message=GmailApp.getMessageById(e.gmail.messageId);
    const sender=message.getFrom().toLowerCase();
    if(!(sender===OWNER || sender.endsWith("<"+OWNER+">")) ||
       !message.getSubject().startsWith("DailyFlow · New ")) return homeCard();
    const hits=message.getPlainBody().match(/https:\/\/dailyflow-nine-kappa\.vercel\.app\/requests\?request=[a-f0-9]{32}/g);
    if(!hits) return homeCard();
    const id=hits[hits.length-1].split("=")[1];
    return review_(call_("request",{id}));
  } catch(err){return card_(safe_(err.message));}
}
function review_(r) {
  const text="<b>"+safe_(r.name)+"</b><br>"+safe_(r.email)+"<br><br>"+safe_(r.kind)+
    "<br>"+safe_(r.start)+" – "+safe_(r.end)+(r.out?"<br>"+safe_(r.out)+" – "+safe_(r.back)+" IST":"")+
    "<br><br><b>Reason</b><br>"+safe_(r.reason)+"<br><br>Status · "+safe_(r.status);
  if(r.status!=="Pending") return card_(text+"<br>Decision email · "+safe_(r.decisionMail));
  const buttons=CardService.newButtonSet();
  for(const status of ["Approved","Declined"]) {
    buttons.addButton(CardService.newTextButton().setText(status==="Approved"?"Approve":"Reject")
      .setOnClickAction(CardService.newAction().setFunctionName("makeDecision").setParameters({id:r.id,status})));
  }
  return card_(text+"<br><br>Decisions are final.",buttons);
}
function makeDecision(e) {
  const params=e.commonEventObject.parameters;
  let result;
  try {result=review_(call_("decision",{id:params.id,status:params.status}));}
  catch(err){result=card_(safe_(err.message)+" Reopen the request to check its status.");}
  return CardService.newActionResponseBuilder().setNavigation(CardService.newNavigation().updateCard(result)).build();
}
