import re
import time
import pytest
from test_api import client, firebase_service as fs
from test_teams import project_fixture, ONE, TWO, ADMIN
from test_workspace import ADDON, CLAIMS, API, pair
from test_company import LEAVE, URL
from app.routes import company as c
from app.routes import workspace as w

BASE = API+"replies/"


def setup(client, monkeypatch):
    project_fixture(client)
    pair(client,monkeypatch)
    assert client.post(BASE+"setup",headers=TWO).status_code==403
    data = client.post(BASE+"setup",headers=ADMIN).json
    code = data["script"].split('const PAIR_CODE = "')[1].split('"')[0]
    assert "gmail.readonly" in data["manifest"]
    assert client.post(BASE+"pair",headers=ADDON,json={"code":code}).status_code==409
    monkeypatch.setattr(w.id_token,"verify_oauth2_token",lambda token,*a,**kw:dict(CLAIMS,aud="replies" if token=="google" else "other"))
    assert client.post(BASE+"pair",headers=ADDON,json={"code":code}).status_code==200
    assert client.post(BASE+"pair",headers=ADDON,json={"code":code}).status_code==403
    assert client.get(BASE+"status",headers=ADMIN).json["connected"]
    sent=[]
    def send(*values):
        sent.append(values)
        return "Submitted"
    monkeypatch.setattr(c,"send_notification",send)
    return sent


def payload(message):
    to,subject,text,_=message
    key,proof = re.search(r'\[DF-([a-f0-9]{32})-([\w-]{43})\]',subject).groups()
    return dict(id=key,proof=proof,sender=to,command="APPROVE")


@pytest.mark.parametrize("command,status",[("APPROVE","Approved"),("REJECT","Declined")])
def test_reply(client,monkeypatch,command,status):
    sent=setup(client,monkeypatch)
    key=client.post(URL,headers=ONE,json=dict(LEAVE,leadUid="mgr-1",approverEmail="other@example.org")).json["id"]
    assert sent[0][0]=="member2@gmrit.edu.in"
    assert "APPROVE" in sent[0][2]
    body=dict(payload(sent[0]),command=command)
    assert body["id"]==key
    assert body["proof"] not in client.get(URL,headers=ONE).get_data(as_text=True)
    assert client.get(URL,headers=TWO).json["items"][0]["review"]
    assert client.post(BASE+"decide",headers=TWO,json=body).status_code==403
    def send(**changes):
        return client.post(BASE+"decide",headers=ADDON,json={**body,**changes}).json
    for changes in [dict(sender="member1@gmrit.edu.in"),dict(proof="wrong"),dict(id="0"*32)]:
        assert send(**changes)=={"processed":False}
    assert send()=={"processed":True}
    assert send()=={"processed":False}
    assert len(sent)==2 and sent[1][0]=="member1@gmrit.edu.in"
    record=client.get(URL,headers=ONE).json["items"][0]
    assert record["status"]==status and record["decidedBy"]=="mem-2"
    assert client.get(URL,headers=TWO).json["items"]==[]
    assert bool(client.get("/api/attendance?month=2099-04",headers=ONE).json["days"])==(status=="Approved")


def test_replacement_and_expiry(client,monkeypatch):
    sent=setup(client,monkeypatch)
    key=client.post(URL,headers=ONE,json=LEAVE).json["id"]
    ref=fs.db.collection("leave_requests").document(key)
    original=payload(sent[0])
    def process(body):
        return client.post(BASE+"decide",headers=ADDON,json=body).json["processed"]
    ref.update({"routedAt":time.time()-15*86400})
    assert not process(original)
    assert client.post(URL+"/"+key+"/retry",headers=ADMIN,json={"resend":True}).status_code==200
    assert not process(original)
    fresh=payload(sent[-1])
    fs.db.collection("users").document("mem-2").update({"isActive":False})
    assert not process(fresh)
    fs.db.collection("users").document("mem-2").update({"isActive":True})
    assert client.put("/api/teams/marketing",headers=ADMIN,json=dict(name="Marketing",
        memberIds=["mem-1","mem-2","mem-3"],version=1,leaderId="mem-3")).status_code==200
    assert not process(fresh)
    assert client.post(URL+"/"+key+"/decision",headers=TWO,json={"status":"Approved"}).status_code==403
    client.post(URL+"/"+key+"/retry",headers=ADMIN,json={"resend":True})
    assert sent[-1][0]=="member3@gmrit.edu.in"
    assert process(payload(sent[-1]))


def test_team_lead_and_browser_fallback(client,monkeypatch):
    project_fixture(client)
    sent=[]
    monkeypatch.setattr(c,"send_notification",lambda *args:sent.append(args) or "Submitted")
    key=client.post(URL,headers=TWO,json=LEAVE).json["id"]
    assert sent[0][0]==c.MANAGER and "[DF-" not in sent[0][1]
    assert client.get(URL,headers=ONE).json["items"]==[]
    for actor in [ONE,TWO]:
        assert client.post(URL+"/"+key+"/decision",headers=actor,json={"status":"Approved"}).status_code==403
    assert client.post(URL+"/"+key+"/decision",headers=ADMIN,json={"status":"Approved"}).status_code==200
    own=client.post(URL,headers=ONE,json=dict(LEAVE,kind="Outside permission",out="09:00",back="10:00")).json["id"]
    assert sent[-1][0]=="member2@gmrit.edu.in" and "[DF-" not in sent[-1][1]
    assert client.post(URL+"/"+own+"/decision",headers=TWO,json={"status":"Approved"}).status_code==200
    assert not client.get("/api/attendance?month=2099-04",headers=ONE).json["days"]
