from types import SimpleNamespace

from firebase_admin.auth import UserNotFoundError
from test_api import auth_header, client, firebase_service as fs
from app.routes import passwords


def test_member_only_recovery(client,monkeypatch):
    calls=[]
    passwords._windows.clear()
    monkeypatch.setenv("FIREBASE_WEB_API_KEY","test")
    def lookup(email):
        for account in fs.auth.users.values():
            if account.email == email:
                return account
        raise UserNotFoundError("Missing")
    def send(url,**kw):
        assert url.endswith("accounts:sendOobCode")
        calls.append(kw["json"])
        return SimpleNamespace(ok=True)
    monkeypatch.setattr(fs.auth,"get_user_by_email",lookup,raising=False)
    monkeypatch.setattr(passwords.http_session,"post",send)
    fs.db.collection("users").document("mem-2").update({"isActive":False})
    fs.db.collection("users").document("mem-3").update({"removedAt":"yesterday"})
    fs.auth.users["mem-5"].disabled=True
    def reset(email):
        return client.post("/api/auth/forgot-password",json={"email":email,"role":"member","uid":"mem-1"})
    assert reset("bad").status_code==400
    for email in ["pmknexasolutions@gmail.com","member4@gmrit.edu.in","member2@gmrit.edu.in",
                  "member3@gmrit.edu.in","member5@gmrit.edu.in","missing@example.invalid"]:
        assert reset(email).json == passwords.SENT
    assert not calls
    for _ in range(2):
        assert reset(" Member1@gmrit.edu.in ").json == passwords.SENT
    assert calls == [dict(requestType="PASSWORD_RESET",email="member1@gmrit.edu.in")]


def test_admin_password_protected(client,monkeypatch):
    for name in ["token-member-1","token-manager","token-admin-2"]:
        response=client.put("/api/members/mgr-1",headers=auth_header(name),json={"password":"ExampleOnly!"})
        assert response.status_code==403
    monkeypatch.delenv("FIREBASE_WEB_API_KEY",raising=False)
    assert client.post("/api/auth/forgot-password",json={"email":"member1@gmrit.edu.in","webKey":"wrong"}).status_code==503
