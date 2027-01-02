// This deployment is separate from the email sender. Only signed calls can use it.
function props_(){return PropertiesService.getScriptProperties();}
function sign_(text) {
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(text,
    props_().getProperty("key"),Utilities.Charset.UTF_8));
}
function json_(body){
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  try {
    const {payload, mac}=JSON.parse(e.postData.contents);
    if(!props_().getProperty("key") || !payload || sign_(payload)!==mac) return json_({error:true});
    const msg=JSON.parse(payload);
    if(!Number.isFinite(msg.at) || Math.abs(Date.now()-msg.at)>120000 ||
       Session.getEffectiveUser().getEmail().toLowerCase()!==OWNER) return json_({error:true});
    const data=storage_(msg);
    const result=JSON.stringify({nonce:msg.nonce,data});
    return json_({result,mac:sign_("response:"+result)});
  } catch(err) {return json_({error:true});}
}
function locked_(fn) {
  const lock=LockService.getScriptLock();
  lock.waitLock(5000);
  try {return fn();} finally {lock.releaseLock();}
}
function ensurePrivate_(id) {
  const f=Drive.Files.get(id,{fields:"trashed,ownedByMe,shared"});
  if(f.trashed || !f.ownedByMe || f.shared) throw Error("Storage unavailable or shared");
}
function sheet_() {
  const props=props_();
  let id=props.getProperty("sheet");
  if(!id){
    const book=Sheets.Spreadsheets.create({
      properties:{title:"DailyFlow · Leave history"},sheets:[{properties:{title:"History"}}]
    });
    id=book.spreadsheetId;
    Sheets.Spreadsheets.Values.update({values:[["ID","Name","Email","Type","Start","End","Out","Back","Reason","Status","Decided","Record","Signature"]]},
      id,"History!A1:M1",{valueInputOption:"RAW"});
    props.setProperty("sheet",id);
  }
  ensurePrivate_(id);
  return id;
}
function history_(msg) {
  const id=sheet_();
  const getRows=()=>Sheets.Spreadsheets.Values.get(id,"History!A2:M").values||[];
  const rows=getRows();
  if(msg.op==="history"){
    return {rows:rows.filter(r=>r[0]).map(r=>[r[11],r[12]])};
  }
  const index=new Map(rows.map((r,i)=>[r[0],i+2]));
  const added=[],updates=[];
  for(const row of msg.rows) {
    if(!index.has(row[0])) added.push(row);
    else if(JSON.stringify(rows[index.get(row[0])-2])!==JSON.stringify(row)) {
      const n=index.get(row[0]);
      updates.push({range:"History!A"+n+":M"+n,values:[row]});
    }
  }
  if(updates.length) Sheets.Spreadsheets.Values.batchUpdate({valueInputOption:"RAW",data:updates},id);
  if(added.length) Sheets.Spreadsheets.Values.append({values:added},id,"History!A:M",
     {valueInputOption:"RAW",insertDataOption:"INSERT_ROWS"});
  const verified=new Map(getRows().map(r=>[r[0],r]));
  return {rows:msg.rows.filter(r=>JSON.stringify(verified.get(r[0]))===JSON.stringify(r))};
}
function storage_(msg){
  if(msg.op==="setup") return locked_(()=>({sheet:sheet_(),folder:folder_()}));
  if(msg.op==="archive" || msg.op==="history"){
    if(props_().getProperty("sheet")!==msg.sheet) throw Error("Wrong archive");
    return locked_(()=>history_(msg));
  }
  return drive_(msg);
}
function dailyMaintenance(){
  const failed=[];
  for (const operation of ["archive","migrate","trash"]) {
    try {
      for(let i=0;i<6;i++) {
        const output=call_("maintenance",{operation});
        if(output.enabled===false) return;
        if(!output.more) break;
      }
    } catch(err) {failed.push(operation);}
  }
  if(failed.length) throw Error("DailyFlow maintenance failed for "+failed.join(", "));
}
