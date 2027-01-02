function folder_(){
  const props=props_();
  let id=props.getProperty("folder");
  if(!id) {
    id=Drive.Files.create({name:"DailyFlow · Project files",
      mimeType:"application/vnd.google-apps.folder"}).id;
    props.setProperty("folder",id);
  }
  ensurePrivate_(id);
  return id;
}
function drive_(msg){
  if(!msg.folder || msg.folder!==props_().getProperty("folder")) throw Error("Wrong folder");
  ensurePrivate_(msg.folder);
  if(msg.op==="putFile"){
    const blob=Utilities.newBlob(Utilities.base64Decode(msg.bytes),"application/octet-stream",msg.name);
    const file=Drive.Files.create({name:msg.name,parents:[msg.folder],appProperties:{dailyflow:"v1"}},
      blob,{fields:"id,sha256Checksum,size"});
    return {id:file.id,digest:file.sha256Checksum,size:Number(file.size)};
  }
  const file=Drive.Files.get(msg.id,{fields:"id,parents,ownedByMe,shared,trashed,appProperties,sha256Checksum"});
  if(!file.ownedByMe || file.shared || !file.parents.includes(msg.folder) ||
     file.appProperties.dailyflow!=="v1" || file.sha256Checksum!==msg.digest) throw Error("Unexpected file");
  const url="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(file.id);
  const headers={Authorization:"Bearer "+ScriptApp.getOAuthToken()};
  if(msg.op==="trash"){
    if(!file.trashed) UrlFetchApp.fetch(url,{headers,method:"patch",contentType:"application/json",
      payload:JSON.stringify({trashed:true})});
    return {removed:file.id};
  }
  if(msg.op!=="getFile" || file.trashed) throw Error("Unavailable");
  return {bytes:Utilities.base64Encode(UrlFetchApp.fetch(url+"?alt=media",{headers}).getContent())};
}
