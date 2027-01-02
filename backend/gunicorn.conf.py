"""Gunicorn production configuration tuned for Render Free Plan (0.1 vCPU, 512 MB RAM).

Using 1 worker with threaded gthread pool prevents multiplying Python + gRPC + Firebase
Admin SDK memory footprints (~140-180 MB total vs >400 MB with 2-3 forked workers) while
handling concurrent I/O-bound Firestore/Firebase requests efficiently.
"""

import os

bind = f"0.0.0.0:{os.getenv('PORT', os.getenv('FLASK_PORT', '10000'))}"
workers = int(os.getenv("WEB_CONCURRENCY", "1"))
worker_class = "gthread"
threads = int(os.getenv("GUNICORN_THREADS", "8"))

timeout = int(os.getenv("GUNICORN_TIMEOUT", "60"))
graceful_timeout = 30
keepalive = 5

# Recycle worker periodically to guard against slow native/gRPC memory growth
max_requests = int(os.getenv("GUNICORN_MAX_REQUESTS", "1000"))
max_requests_jitter = 100

# Defer Firestore/gRPC initialization to the worker process
preload_app = False

# Log to stdout/stderr for Render log capture
accesslog = None  # Structured JSON access logs emitted by Flask middleware
errorlog = "-"
loglevel = os.getenv("LOG_LEVEL", "info")
capture_output = True
