"""Offline runner for the project's fixture, monkeypatch and parametrize tests."""
import importlib
import inspect
import os
from pathlib import Path
import sys
from contextlib import ExitStack, contextmanager
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def isolate(*, fixture_listener=False):
    # Only the standalone test processes call this, before importing app.config.
    sys.path[:0] = [str(HERE), str(HERE.parent)]
    os.environ = {k: os.environ[k] for k in (
        "SystemRoot", "PATH", "TEMP", "TMP", "WINDIR", "MPLCONFIGDIR"
    ) if k in os.environ}
    import dotenv
    dotenv.load_dotenv = lambda *a, **kw: False

    def deny_network(event, args):
        if fixture_listener and event == "socket.bind" and args[1] == ("127.0.0.1", 8765):
            return
        if event in ("socket.connect", "socket.getaddrinfo", "socket.sendto", "socket.bind"):
            raise AssertionError("Network disabled in offline tests")
    sys.addaudithook(deny_network)
    try:
        import firebase_admin
    except ModuleNotFoundError as exc:
        if exc.name != "firebase_admin":
            raise
        sdk = sys.modules["firebase_admin"] = ModuleType("firebase_admin")
        for name in ("auth", "exceptions", "credentials", "firestore", "storage"):
            module = ModuleType("firebase_admin." + name)
            sys.modules[module.__name__] = module
            setattr(sdk, name, module)
        sdk.exceptions.FirebaseError = type("FirebaseError", (Exception,), {})
        sdk.auth.UserNotFoundError = type("UserNotFoundError", (sdk.exceptions.FirebaseError,), {})
        sdk.firestore.Query = SimpleNamespace(DESCENDING="DESCENDING", ASCENDING="ASCENDING")


class MonkeyPatch(ExitStack):
    def setattr(self, target, name, value=None, raising=True):
        if isinstance(target, str):
            self.enter_context(patch(target, name, create=not raising))
        else:
            self.enter_context(patch.object(target, name, value, create=not raising))

    def setenv(self, key, value):
        self.enter_context(patch.dict(os.environ, {key: value}))

    def delenv(self, key, raising=True):
        self.enter_context(patch.dict(os.environ, {}))
        if raising or key in os.environ:
            del os.environ[key]


def parametrize(names, cases):
    def mark(fn):
        fn.cases = [dict(zip(names.split(","), row, strict=True)) for row in cases]
        return fn
    return mark


def main():
    if not __debug__:
        raise RuntimeError("Assertions required")
    isolate()
    try:
        import pytest
    except ModuleNotFoundError as exc:
        if exc.name != "pytest":
            raise
        sys.modules["pytest"] = SimpleNamespace(
            fixture=lambda: lambda fn: fn, mark=SimpleNamespace(parametrize=parametrize))
    else:
        return pytest.main([str(HERE), "-q", "-p", "no:cacheprovider"])

    import test_api
    from app.services.cache import clear_all_caches
    passed = failed = 0
    for path in sorted(HERE.glob("test_*.py")):
        module = importlib.import_module(path.stem)
        for name, fn in inspect.getmembers(module, inspect.isfunction):
            if not name.startswith("test_") or fn.__module__ != module.__name__:
                continue
            for case in getattr(fn, "cases", [{}]):
                clear_all_caches()
                try:
                    with MonkeyPatch() as mp:
                        params = inspect.signature(fn).parameters
                        kwargs = case.copy()
                        if "client" in params:
                            kwargs["client"] = mp.enter_context(contextmanager(test_api.client)())
                        if "monkeypatch" in params:
                            kwargs["monkeypatch"] = mp
                        fn(**kwargs)
                except Exception as error:
                    import traceback
                    print("FAIL", path.name, name, type(error).__name__)
                    for line in traceback.extract_tb(error.__traceback__):
                        print(Path(line.filename).name, line.lineno, line.name)
                    failed += 1
                else:
                    passed += 1
    print(f"{passed} passed, {failed} failed")
    return int(bool(failed) or not passed)


if __name__ == "__main__":
    sys.exit(main())
