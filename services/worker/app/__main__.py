"""`python -m app`: serve on $PORT with one worker process."""

import os

import uvicorn

from .main import app

uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), access_log=False)  # noqa: S104
