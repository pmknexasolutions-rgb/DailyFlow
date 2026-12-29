import { useState, useRef } from "react";
import api from "../services/api";

export default function WorkspaceSetup({refresh}) {
  const [status, show] = useState({});
  const [busy, wait] = useState(false);
  const [notice, tell] = useState("");
  const [manual, display] = useState("");
  const [url, setUrl] = useState("");
  const files = useRef(null);

  async function run(action) {
    if (busy) return;
    wait(true);
    tell("");
    display("");
    try { await action(); }
    catch (e) { tell(e.response?.data?.error || "Could not reach DailyFlow. Try again shortly."); }
    finally { wait(false); }
  }
  function check() {
    run(async () => {
      const {data} = await api.get("/google/status");
      show(data);
      tell(data.enabled ? "Storage connected." : data.paired ? "Manager linked. Finish installing the Gmail panel." : "Start with step 1.");
    });
  }
  function copy(key) {
    run(async () => {
      if (!files.current || files.current.expires < Date.now()) {
        files.current = {...(await api.post("/google/setup")).data, expires:Date.now()+1750000};
      }
      const text = files.current[key];
      try {
        await navigator.clipboard.writeText(text);
        tell((key==="manifest" ? "Manifest" : "Code.gs")+" copied. Replace the entire file in the new project.");
      } catch {
        display(text);
        tell("Select all the text below and copy it manually. Keep it private.");
      }
    });
  }
  function connect() {
    run(async () => {
      show((await api.post("/google/connect",{url:url.trim()})).data);
      tell("Connected. Open the private sheet and folder below.");
      await refresh();
    });
  }
  function maintain(operation) {
    run(async () => {
      const {data} = await api.post("/google/maintenance",{operation},{headers:{"X-DailyFlow-Manual":"1"}});
      tell(operation==="archive" ? data.verified+" records verified · "+data.removed+" removed from Firestore."
        : data.moved ? "One file verified and moved." : "No Firestore files left to move.");
      await refresh();
    });
  }
  return <details className="co-card mail-setup workspace-setup" onToggle={e=>{if(e.currentTarget.open)check()}}>
    <summary>Gmail approvals, Sheets &amp; Drive</summary>
    <p>Use pmknexasolutions@gmail.com. Keep the existing email sender unchanged. Keep this new script private.</p>
    <div className="co-line">
      <strong>{status.paired ? "Manager linked" : "Manager setup"} · {status.enabled?"Storage connected":"Storage pending"}</strong>
      <button disabled={busy} onClick={check}>Check setup</button>
    </div>
    <section>
      <h3>1. Approve or reject in Gmail</h3>
      <p>In <a href="https://script.google.com/home" target="_blank" rel="noreferrer">Apps Script</a>, choose New project. Name it PMK DailyFlow Workspace. In Project Settings, enable “Show appsscript.json manifest file in editor”.</p>
      <p>In Editor, replace all of appsscript.json with the manifest. Save. Replace all of Code.gs, including myFunction, with the second copy. Save again.</p>
      <div className="co-links">
        <button disabled={busy} onClick={()=>copy("manifest")}>Copy manifest</button>
        <button disabled={busy} onClick={()=>copy("script")}>Copy Code.gs</button>
      </div>
      <p>Within 30 minutes, select <b>connectWorkspace</b> and click Run. Review the permissions. Then choose Deploy → Test deployments → Google Workspace Add-on → Install.</p>
      <p>Reload Gmail, open a request email and click PMK DailyFlow in the side panel. Review the details before deciding.</p>
    </section>
    <section>
      <h3>2. Archive decisions in Sheets</h3>
      <p>In the same new project, choose Deploy → New deployment → Web app. Set Execute as to Me and access to Anyone. Deploy and copy the new Web app URL. Only signed calls can access storage.</p>
      <p>Each night, DailyFlow copies decisions to a private sheet. After 30 days it removes the Firestore copy only after verification and email submission. Pending requests stay in DailyFlow.</p>
      {status.enabled && <div className="co-links">
        <a target="_blank" rel="noreferrer" href={"https://docs.google.com/spreadsheets/d/"+status.sheet}>Open history sheet</a>
        <button disabled={busy} onClick={()=>maintain("archive")}>Archive now</button>
      </div>}
    </section>
    <section>
      <h3>3. Store team documents in Drive</h3>
      <p>New files go to a private folder. Existing Firestore files move in verified batches each night. Team members open files in DailyFlow. Deleted or replaced files go to Drive trash during cleanup.</p>
      {status.enabled && <div className="co-links">
        <a target="_blank" rel="noreferrer" href={"https://drive.google.com/drive/folders/"+status.folder}>Open private folder</a>
        <button disabled={busy} onClick={()=>maintain("migrate")}>Move next file</button>
      </div>}
    </section>
    {!status.enabled && <form className="grid gap-3" onSubmit={e=>{e.preventDefault();connect()}}>
      <label htmlFor="workspace-url">New Workspace web app URL</label>
      <input id="workspace-url" type="url" required value={url} onChange={e=>setUrl(e.target.value)}
        className="min-w-0 w-full border border-slate-300 px-3 py-3 rounded-xl" placeholder="https://script.google.com/macros/s/…/exec"/>
      <label><input type="checkbox" required/> Enable verified migration and nightly cleanup as described above.</label>
      <button disabled={busy} className="co-primary justify-self-start">Connect Sheets &amp; Drive</button>
    </form>}
    {manual && <textarea className="w-full" aria-label="Private setup file" readOnly onFocus={e=>e.target.select()} value={manual}/>}
    <p role="status">{busy?"Working…":notice}</p>
  </details>;
}
