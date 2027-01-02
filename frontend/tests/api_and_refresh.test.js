import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import axios, { CanceledError } from "axios";
import { loadSession, temporaryFailure, wakeServer } from "../src/services/session.js";

// Stub only browser dependencies. Exercise real Axios interceptors with local adapters.
const account = uid => ({ uid, getIdToken: async () => "synthetic" });
const auth = { currentUser: account("one") };
let cleanup;
const react = {
  useEffect(fn) { cleanup = fn(); },
  useCallback: fn => fn, useRef: current => ({ current }),
  useState: value => [value, () => {}],
};
globalThis.fixtures = { auth, react };
const sources = {
  "./firebase": "export const auth = globalThis.fixtures.auth",
  react: "export const {useEffect,useCallback,useRef,useState} = globalThis.fixtures.react",
};
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (!Object.hasOwn(sources, name)) return next(name, ctx);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(sources[name]) };
  },
});
const { default: api, authApi, tasksApi, membersApi, dashboardApi } = await import("../src/services/api.js");
const { useAutoRefresh } = await import("../src/hooks/useAutoRefresh.js");
hooks.deregister();
delete globalThis.fixtures;

const ok = config => ({ config, status: 200, data: { user: { uid: "one" } } });
const fail = (config, status) => Promise.reject(status
  ? { config, response: { status } } : { config, code: "ERR_NETWORK" });

function recordRequests(t, client, respond = ok) {
  const calls = [];
  const original = client.defaults.adapter;
  t.after(() => { client.defaults.adapter = original; });
  client.defaults.adapter = async config => {
    calls.push(config);
    return respond(config, calls.length);
  };
  return calls;
}

test("API and session exports and default timeout", () => {
  assert.equal(api.defaults.timeout, 20000);
  for (const fn of [api.get, authApi.profile, tasksApi.list, membersApi.list, dashboardApi.manager,
    wakeServer, temporaryFailure, loadSession]) {
    assert.equal(typeof fn, "function");
  }
});

test("GET shares ordinary identical requests only and evicts on settlement", async t => {
  const calls = recordRequests(t, api);
  const first = authApi.profile();
  const second = api.get("/auth/profile");
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(calls.length, 1);
  await Promise.all([api.get("/auth/profile"), api.get("/auth/profile", { dedup: false }),
    api.get("/auth/profile", { params: { page: 2 } })]);
  assert.equal(calls.length, 4);
  assert.equal(calls[0].timeout, 20000);
});

for (const method of ["get", "head", "post", "put", "patch", "delete"]) {
  const read = method === "get" || method === "head";
  test(`${method.toUpperCase()} ${read ? "retries transient failures once" : "never retries"}`, async t => {
    let status;
    const calls = recordRequests(t, api, (config, n) => {
      assert.ok(n <= 2, "unexpected third attempt");
      return fail(config, status);
    });
    for (status of [undefined, 502, 503, 504, 403, 429]) {
      calls.length = 0;
      await assert.rejects(api[method]("/example"), error =>
        status ? error.response?.status === status : error.code === "ERR_NETWORK");
      assert.equal(calls.length, read && ![403, 429].includes(status) ? 2 : 1, String(status ?? "ERR_NETWORK"));
    }
  });
}

test("GET returns the successful retry", async t => {
  const calls = recordRequests(t, api, (c, n) => n === 1 ? fail(c, 503) : ok(c));
  await api.get("/example");
  assert.equal(calls.length, 2);
});

test("timeout overrides survive one GET retry and never replay a mutation", async t => {
  const calls = recordRequests(t, api, config => Promise.reject(
    Object.assign(new Error("Synthetic timeout"), { config, code: "ECONNABORTED" })
  ));
  await assert.rejects(api.get("/tasks", { timeout: 750 }), { code: "ECONNABORTED" });
  await assert.rejects(api.post("/tasks", {}), { code: "ECONNABORTED" });
  assert.deepEqual(calls.map(c => [c.method, c.timeout]), [
    ["get", 750], ["get", 750], ["post", 20000],
  ]);
});

test("a signal bypasses GET sharing and cancels only its own request", async t => {
  const calls = recordRequests(t, api, config => config.signal
    ? new Promise((_, reject) => config.signal.addEventListener("abort", () => reject(new CanceledError())))
    : ok(config));
  const controller = new AbortController();
  const normal = api.get("/teams");
  const canceled = api.get("/teams", { signal: controller.signal });
  await normal;
  assert.equal(calls.length, 2);
  controller.abort();
  await assert.rejects(canceled, CanceledError);
  assert.equal(calls.length, 2);
});

test("switching accounts cancels obsolete reads", async t => {
  recordRequests(t, api);
  const original = auth.currentUser;
  t.after(() => { auth.currentUser = original; });
  const stale = api.get("/teams");
  auth.currentUser = account("two");
  const fresh = api.get("/teams");
  assert.notEqual(stale, fresh);
  await assert.rejects(stale, CanceledError);
  await fresh;
});

test("session reads share only within the same account and path", async t => {
  const calls = recordRequests(t, axios);
  const user = account("one");
  const first = loadSession("profile", user);
  assert.equal(first, loadSession("profile", user));
  await Promise.all([first, loadSession("login", user), loadSession("profile", account("one"))]);
  assert.deepEqual(calls.map(c => c.url), ["/auth/profile", "/auth/login", "/auth/profile"]);
  await loadSession("profile", user);
  assert.equal(calls.length, 4);
});

test("invalid session paths reject before transport", async t => {
  const calls = recordRequests(t, axios);
  await assert.rejects(loadSession("register", account("one")), /Invalid session path/);
  assert.equal(calls.length, 0);
});

test("session login retains its cold-start retry", async t => {
  t.mock.method(globalThis, "setTimeout", fn => setImmediate(fn));
  const calls = recordRequests(t, axios, (c, n) => n === 1 ? fail(c, 503) : ok(c));
  const user = account("one");
  const first = loadSession("login", user);
  assert.equal(first, loadSession("login", user));
  assert.equal((await first).uid, "one");
  assert.deepEqual(calls.map(c => c.method), ["post", "post"]);
  assert.ok(calls.every(c => c.timeout <= 15000));
});

test("session retry delay can be canceled", async t => {
  const calls = recordRequests(t, axios, c => fail(c, 503));
  const controller = new AbortController();
  const session = loadSession("profile", account("one"), { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(session, CanceledError);
  assert.equal(calls.length, 1);
});

test("polling guards overlap, pauses hidden tabs, jitters and aborts on unmount", async t => {
  const document = globalThis.document = new EventTarget();
  const window = globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  let now = 0;
  t.mock.method(Date, "now", () => now);
  let random = 0.5;
  t.mock.method(Math, "random", () => random);
  const delays = [];
  t.mock.method(globalThis, "setTimeout", (_, ms) => { delays.push(ms); return 1; });
  const signals = [];
  let release;
  const view = useAutoRefresh(signal => {
    signals.push(signal);
    return new Promise(resolve => { release = resolve; });
  });
  assert.deepEqual(Object.keys(view), ["data","loading","refreshing","error","lastSyncedAt","refresh"]);
  const pending = view.refresh();
  assert.equal(view.refresh(), pending);
  await Promise.resolve();
  assert.equal(signals.length, 1);
  release();
  await pending;
  assert.equal(delays[0], 60000);
  const focus = () => window.dispatchEvent(new Event("focus"));
  const hide = value => {
    document.hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  now = 14999;
  focus();
  await Promise.resolve();
  assert.equal(signals.length, 1);
  now = 15000;
  focus();
  await Promise.resolve();
  assert.equal(signals.length, 2);
  const focused = view.refresh();
  random = 0;
  release();
  await focused;
  assert.equal(delays.at(-1), 54000);
  hide(true);
  now = 76000;
  focus();
  await Promise.resolve();
  assert.equal(signals.length, 2);
  hide(false);
  focus();
  await Promise.resolve();
  assert.equal(signals.length, 3);
  cleanup();
  assert.ok(signals[2].aborted);
  release();
  assert.equal(view.refresh(), undefined);
});
