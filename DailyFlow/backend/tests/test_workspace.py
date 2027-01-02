import json
from datetime import datetime, timezone, timedelta
from test_api import client, firebase_service as fs, auth_header
from app.routes import workspace as w

MANAGER = auth_header("token-manager")
MEMBER = auth_header("token-member-1")
ADMIN = auth_header("token-admin-2")
ADDON = auth_header("google")
API = "/api/google/"
CLAIMS = dict(email=w.MANAGER, sub="owner", aud="project", email_verified=True)


def pair(client, monkeypatch):
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET","test")
    monkeypatch.setattr(w.id_token, "verify_oauth2_token", lambda *a, **k: CLAIMS)
    assert client.post(API+"setup",headers=ADMIN).status_code == 403
    res = client.post(API+"setup", headers=MANAGER).json
    assert "gmail" in json.loads(res["manifest"])["addOns"]
    code = res["script"].split('const PAIR = "')[1].split('"')[0]
    for status in [200,403]:
        assert client.post(API+"pair",json={"code":code},headers=ADDON).status_code == status


def test_addon(client,monkeypatch):
    pair(client,monkeypatch)
    rid = client.post("/api/requests",headers=MEMBER,json=dict(kind="Leave",
        start="2099-01-01",end="2099-01-02",reason="Test")).json["id"]
    body = dict(id=rid,status="Approved")
    assert client.post(API+"request",json=body,headers=ADDON).json["status"]=="Pending"
    for changes in ({"email":"x@example.org"},{"sub":"another"},{"aud":"another"},{"email_verified":False}):
        monkeypatch.setattr(w.id_token,"verify_oauth2_token",lambda *a,**k:{**CLAIMS,**changes})
        assert client.post(API+"decision",headers=ADDON,json=body).status_code==403
    monkeypatch.setattr(w.id_token,"verify_oauth2_token",lambda *a,**k:CLAIMS)
    assert client.post(API+"decision",headers=ADDON,json=body).json["status"]=="Approved"
    assert client.post(API+"decision",headers=ADDON,json=body).status_code==409
    assert client.get("/api/requests",headers=MEMBER).json["items"][0]["status"]=="Approved"


def test_archive_verifies_and_scopes(client,monkeypatch):
    pair(client,monkeypatch)
    col=fs.db.collection("leave_requests")
    w.config().update({"url":"test"})
    for idx,(age,status,mail) in enumerate([(31,"Approved","Submitted"),(29,"Declined","Submitted"),
                                          (60,"Pending","Submitted"),(60,"Approved","Failed")]):
        col.document(str(idx)).set(dict(uid="mem-1" if idx==0 else "mem-2", name="=test",status=status,
              decisionMail=mail,decidedAt=(datetime.now(timezone.utc)-timedelta(days=age)).isoformat()))
    path=API+"maintenance"
    monkeypatch.setattr(w,"remote",lambda op,**k: {"rows":[]})
    run=lambda:client.post(path,headers=ADDON,json=dict(operation="archive"))
    assert run().status_code==503
    assert col.document("0").get().exists
    sheet={}
    def rpc(op,**kw):
        if op=="archive":
            sheet.update({r[0]:r for r in kw["rows"]})
            return {"rows":kw["rows"]}
        return {"rows":[r[-2:] for r in sheet.values()]}
    monkeypatch.setattr(w,"remote",rpc)
    assert run().json["removed"]==1
    assert set(sheet)=={"0","1","3"}
    assert set(fs.db.collections["leave_requests"])=={"1","2","3"}
    assert run().json["verified"]==0
    assert len(client.get(API+"history",headers=MANAGER).json["items"])==3
    assert [r["id"] for r in client.get(API+"history",headers=MEMBER).json["items"]]==["0"]
    sheet["0"][-2]="{}"
    assert client.get(API+"history",headers=MANAGER).status_code==503


def test_drive(client,monkeypatch):
    import io,base64,hashlib
    pair(client,monkeypatch)
    fs.db.collection("projects").document("p").set({"teamId":"a"})
    fs.db.collection("organization").document("teams").set({"teams":[{"id":"a","memberIds":["mem-1"]}]})
    url="/api/projects/p/documents"
    raw=b"%PDF-"+b"a"*800000
    file=lambda:{"file":(io.BytesIO(raw),"project.pdf")}
    res=client.post(url,headers=MANAGER,data=file())
    did=res.json["id"]
    path=url+"/"+did
    assert client.get(path,headers=MEMBER).data==raw
    w.config().update({"url":"test"})
    def move():
        return client.post(API+"maintenance",headers=ADDON,json={"operation":"migrate"})
    monkeypatch.setattr(w,"remote",lambda op,**kw:dict(id="file",size=len(raw),digest="wrong"))
    assert move().status_code==503
    assert client.get(path,headers=MEMBER).data==raw
    assert client.put(path,headers=MANAGER,data=file()).status_code==503
    files={}
    def remote(op,**kw):
        if op=="putFile":
            key=str(len(files)+1)
            files[key]=kw["bytes"]
            data=base64.b64decode(files[key])
            return dict(id=key,digest=hashlib.sha256(data).hexdigest(),size=len(data))
        if op=="trash":
            del files[kw["id"]]
            return dict(removed=kw["id"])
        return dict(bytes=files[kw["id"]])
    monkeypatch.setattr(w,"remote",remote)
    assert move().json["moved"]==1
    assert not fs.db.collections["project_file_parts"]
    assert client.get(path,headers=MEMBER).data==raw
    assert client.get(path,headers=auth_header("token-member-2")).status_code==403
    assert client.delete(path,headers=MEMBER).status_code==403
    files["1"]="YmFk"
    assert client.get(path,headers=MEMBER).status_code==503
    assert client.put(path,headers=MANAGER,data=file()).status_code==201
    assert client.delete(path,headers=MANAGER).status_code==200
    for _ in range(2):
        assert client.post(API+"maintenance",headers=ADDON,json={"operation":"trash"}).json["removed"]==1
    assert files=={}


def test_approved_leave_survives_archiving(client,monkeypatch):
    pair(client,monkeypatch)
    rid = client.post("/api/requests",headers=MEMBER,json=dict(kind="Leave",
        start="2099-01-31",end="2099-02-02",reason="Private")).json["id"]
    def month(m):
        return client.get("/api/attendance?month="+m,headers=MEMBER).json["days"]
    assert not month("2099-01")
    assert client.post(API+"decision",headers=ADDON,json=dict(id=rid,status="Approved")).status_code==200
    assert month("2099-01")["2099-01-31"]["marks"]=={"mem-1":"On leave"}
    assert set(month("2099-02"))=={"2099-02-01","2099-02-02"}
    ref=fs.db.collection("leave_requests").document(rid)
    ref.update(dict(decidedAt="2020-01-01T00:00:00+00:00",decisionMail="Submitted",awaitingMail=False))
    monkeypatch.setattr(w,"remote",lambda op,**kw:kw)
    assert w.archive()["removed"]==1 and not ref.get().exists
    assert month("2099-02")["2099-02-02"]["marks"]=={"mem-1":"On leave"}
    assert set(fs.db.collection("attendance_leave").document(rid).get().to_dict())=={"uid","start","end"}


def test_approved_leave_protection(client):
    col=fs.db.collection("leave_requests")
    for uid,kind,status in [("mem-1","Leave","Approved"),("mem-2","Outside permission","Approved"),
                            ("mem-3","Leave","Declined")]:
        col.document(uid).set(dict(uid=uid,kind=kind,status=status,start="2026-01-01",end="2026-01-02"))
    def put(uid):
        return client.put("/api/attendance/2026-01-02",headers=MANAGER,json=dict(
            changes={uid:"Absent"},version=0))
    assert put("mem-1").status_code==409
    assert put("mem-2").json["marks"]=={"mem-1":"On leave","mem-2":"Absent"}
