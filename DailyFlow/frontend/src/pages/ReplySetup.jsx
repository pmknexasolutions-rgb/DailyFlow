import { useEffect, useRef, useState } from "react";
import api from "../services/api";

export default function ReplySetup() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState("");
  const files = useRef(null);

  async function check() {
    try {
      const {data} = await api.get("/google/replies/status");
      setConnected(data.connected);
      setNotice(data.connected ? "Manager mailbox linked. New lead emails include reply instructions." :
        "Until linked, team leads can use the DailyFlow link in their email.");
    } catch {
      setNotice("Could not check setup. Try again shortly.");
    }
  }
  useEffect(()=>{check();},[]);

  async function copy(which) {
    setBusy(true);
    setManual("");
    try {
      if (!files.current || files.current.until < Date.now()) {
        const {data} = await api.post("/google/replies/setup");
        files.current = {...data, until:Date.now()+1750000};
      }
      const text = files.current[which];
      try {
        await navigator.clipboard.writeText(text);
        setNotice((which==="manifest"?"Manifest":"Code.gs")+" copied. Paste into the new Replies project only.");
      } catch {
        setManual(text);
        setNotice("Select all text below and copy it manually. Keep it private.");
      }
    } catch {
      setNotice("Could not prepare setup. Please retry.");
    } finally {setBusy(false);}
  }

  return <details className="co-card mail-setup">
    <summary>Team lead email replies · {connected?"Manager linked":"Set up"}</summary>
    <p>Members’ requests go to their team lead. Leads’ own requests and those without an available lead go to the manager.</p>
    <p>Only pmknexasolutions@gmail.com needs to authorize this script. Google grants read access to the entire mailbox. The script searches for DailyFlow replies and sends only the request reference, verification code, sender and decision to DailyFlow.</p>
    <ol className="list-decimal pl-5 space-y-4">
      <li>Open <a className="underline" href="https://script.google.com/home" target="_blank" rel="noreferrer">Apps Script</a> and create a <b>new private project</b> called DailyFlow Replies. Leave the existing projects unchanged.</li>
      <li>In Project Settings enable “Show appsscript.json manifest file in editor”. In Editor replace all of appsscript.json and save.
        <div><button disabled={busy} className="font-semibold underline" onClick={()=>copy("manifest")}>Copy replies manifest</button></div>
      </li>
      <li>Replace all of Code.gs, including myFunction, and save.
        <div><button disabled={busy} className="font-semibold underline" onClick={()=>copy("script")}>Copy replies Code.gs</button></div>
      </li>
      <li>Within 30 minutes, select <b>connectReplies</b>, click Run and review Google’s permissions. No deployment is needed. Return here and check the connection.</li>
    </ol>
    {manual && <textarea className="w-full" readOnly aria-label="Private reply setup" onFocus={e=>e.target.select()} value={manual}/>}
    <button className="co-primary" disabled={busy} onClick={check}>Check reply connection</button>
    <p role="status">{notice}</p>
    <p>Leads can reply with just APPROVE or REJECT from their registered email within 14 days. Keep the subject unchanged. Processing runs every five minutes. If the request stays pending, open it in DailyFlow. For older requests or a changed lead, choose Resend to current approver.</p>
  </details>;
}
