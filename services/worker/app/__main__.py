"""`python -m app`: warm the toolchains, and serve on $PORT with one worker process."""

import os

import uvicorn

from .main import create_app
from .warmup import Warmup

# Started before the server is up, so the two run side by side; `/health` says ready when it is done.
warmup = None if os.environ.get("WARMUP") == "off" else Warmup()
if warmup:
    warmup.start()
uvicorn.run(create_app(warmup=warmup), host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), access_log=False)  # noqa: S104
