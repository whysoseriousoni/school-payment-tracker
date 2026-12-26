"""
Starts the app over HTTPS: https://localhost:8443

    python run.py
"""

import os
from pathlib import Path

import uvicorn

from certs import ensure_certificates
from config import settings

if __name__ == "__main__":
    os.chdir(Path(__file__).resolve().parent)
    cert, key = ensure_certificates()
    print(f"School Fee Tracker: https://localhost:{settings.PORT}", flush=True)
    uvicorn.run("api.main:app", host=settings.HOST, port=settings.PORT, ssl_certfile=cert, ssl_keyfile=key)
