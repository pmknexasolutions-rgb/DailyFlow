"""Snapshot-based synthetic store with atomic precondition checks and per-call metering."""
from collections import Counter, defaultdict
from copy import deepcopy
from threading import RLock, local

from google.api_core.exceptions import AlreadyExists, FailedPrecondition, NotFound


class FakeAuth:
    def __init__(self, users):
        self.users = users
        self.lock = RLock()
        self.revoked = set()

    def verify_id_token(self, token, check_revoked):
        with self.lock:
            if not check_revoked or token in self.revoked:
                raise ValueError("Denied")
            user = self.users[token]
            return dict(uid=token, email=user["email"])

    def revoke_refresh_tokens(self, uid):
        with self.lock:
            self.revoked.add(uid)


class Snapshot:
    def __init__(self, key, record):
        self.id = key
        self.exists = record is not None
        self.update_time, self.data = record or (None, None)

    def to_dict(self):
        return deepcopy(self.data)

    def get(self, key):
        return deepcopy(self.data[key])


class Query:
    def __init__(self, db, name, filters=(), order=None, cap=None):
        self.db, self.name, self.filters, self.order, self.cap = db, name, filters, order, cap

    def document(self, key):
        return Reference(self.db, self.name, key)

    def where(self, field, op, value):
        if op == "in":
            assert 1 <= len(value) <= 30
        return Query(self.db, self.name, self.filters + ((field, op, value),), self.order, self.cap)

    def order_by(self, field, direction):
        return Query(self.db, self.name, self.filters, (field, direction), self.cap)

    def limit(self, cap):
        return Query(self.db, self.name, self.filters, self.order, cap)

    def stream(self):
        with self.db.lock:
            rows = list(self.db.records[self.name].items())
        for field, op, val in self.filters:
            compare = {"==": lambda x: x == val, ">=": lambda x: x >= val,
                       "<=": lambda x: x <= val, "in": lambda x: x in val}[op]
            rows = [(k, r) for k, r in rows if field in r[1] and compare(r[1][field])]
        if self.order:
            field, direction = self.order
            rows.sort(key=lambda item: item[1][1][field], reverse=direction == "DESCENDING")
        rows = rows[:self.cap]
        self.db.count("reads", max(1, len(rows)))
        return (Snapshot(k, record) for k, record in rows)


class Reference:
    def __init__(self, db, name, key):
        self.db, self.name, self.id = db, name, key

    def get(self):
        with self.db.lock:
            self.db.count("reads")
            return Snapshot(self.id, self.db.records[self.name].get(self.id))

    def apply(self, op, data=None, option=None):
        batch = Batch(self.db)
        batch.operations.append((self, op, data, option))
        batch.commit()

    def create(self, data):
        self.apply("create", data)

    def set(self, data, merge=False):
        self.apply("merge" if merge else "set", data)

    def update(self, data, option=None):
        self.apply("update", data, option)

    def delete(self, option=None):
        self.apply("delete", option=option)


class Batch:
    def __init__(self, db):
        self.db = db
        self.operations = []

    def create(self, ref, data):
        self.operations.append((ref, "create", data, None))

    def set(self, ref, data):
        self.operations.append((ref, "set", data, None))

    def update(self, ref, data, option=None):
        self.operations.append((ref, "update", data, option))

    def delete(self, ref, option=None):
        self.operations.append((ref, "delete", None, option))

    def commit(self):
        with self.db.lock:
            staged = {}
            for ref, op, data, expected in self.operations:
                key = ref.name, ref.id
                old = staged.get(key, self.db.records[ref.name].get(ref.id))
                if op == "create" and old:
                    raise AlreadyExists("Duplicate")
                if expected is not None and (not old or old[0] != expected):
                    raise FailedPrecondition("Stale version")
                if op == "update" and not old:
                    raise NotFound("Missing")
                self.db.clock += 1
                base = old[1] if old and op in ("update", "merge") else {}
                staged[key] = None if op == "delete" else (self.db.clock, {**base, **deepcopy(data)})
            for (name, key), record in staged.items():
                if record is None:
                    self.db.records[name].pop(key, None)
                else:
                    self.db.records[name][key] = record
            self.db.count("writes", len(self.operations))


class FakeFirestore:
    def __init__(self):
        self.lock = RLock()
        self.records = defaultdict(dict)
        self.clock = 0
        self.local = local()

    def count(self, key, n=1):
        if hasattr(self.local, "stats"):
            self.local.stats[key] += n

    def begin(self):
        self.local.stats = Counter()
        return self.local.stats

    def collection(self, name):
        return Query(self, name)

    def batch(self):
        return Batch(self)

    def write_option(self, last_update_time):
        return last_update_time

    def get_all(self, refs):
        with self.lock:
            return [ref.get() for ref in reversed(refs)]
