const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ctx = {Utilities:{
  newBlob:bytes=>({getDataAsString:()=>bytes.toString()}),
  base64DecodeWebSafe:text=>Buffer.from(text,"base64url")
}};
vm.runInNewContext(fs.readFileSync(__dirname+"/../app/services/replies.gs","utf8"),ctx);
function parse(text,auth="pass",flags=[],automatic=false) {
  const headers=[
    ["Subject","Re: DailyFlow - New leave request [DF-"+"a".repeat(32)+"-"+"B".repeat(43)+"]"],
    ["From","Team lead <lead@example.org>"],
    ["In-Reply-To","<message@example.org>"],
    ["Authentication-Results","mx.google.com; dkim=pass; dmarc="+auth+" (p=NONE) header.from=example.org"]
  ];
  if(automatic)headers.push(["Auto-Submitted","auto-replied"]);
  return ctx.parseReply_({labelIds:flags,payload:{
    headers:headers.map(([name,value])=>({name,value})),
    mimeType:"multipart/alternative",parts:[{mimeType:"text/plain",body:{data:Buffer.from(text).toString("base64url")}}]
  }});
}
assert.equal(parse("Approve\r\n\r\n> REJECT").command,"APPROVE");
assert.equal(parse(" reject ").command,"REJECT");
assert.equal(parse("APPROVE").sender,"lead@example.org");
assert.equal(parse("APPROVE","fail"),undefined);
assert.equal(parse("APPROVE","pass",["SPAM"]),undefined);
assert.equal(parse("REJECT","pass",[],true),undefined);
for (const text of ["> APPROVE","approve now","APPROVE\nREJECT","I disagree\nAPPROVE",""]) assert.equal(parse(text),undefined);
console.log("Reply parsing passed");
