"""
One-time (and safe to repeat) setup: virtual environment, packages, UI packages, HTTPS certificate.

    python scripts/setup.py            development
    python scripts/setup.py --build    also build the UI for production use
"""
import hashlib
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV = ROOT / ".school"
PYTHON = ENV / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def run(*command, cwd=ROOT):
    print(">", " ".join(map(str, command)), flush=True)
    subprocess.run([str(part) for part in command], cwd=cwd, check=True)


def changed(marker: Path, *sources: Path) -> bool:
    """True when `sources` differ from the last successful install recorded in `marker`."""
    digest = hashlib.sha256(b"".join(p.read_bytes() for p in sources if p.exists())).hexdigest()
    return not marker.exists() or marker.read_text() != digest


def record(marker: Path, *sources: Path) -> None:
    marker.write_text(hashlib.sha256(b"".join(p.read_bytes() for p in sources if p.exists())).hexdigest())


def node_version() -> str:
    """Stops early on an old Node.js: npm would install the UI tools without their native parts."""
    node = shutil.which("node")
    version = subprocess.run([node, "--version"], capture_output=True, text=True, check=True).stdout.strip() if node else ""
    parts = tuple(int(n) for n in version.lstrip("v").split(".")[:2]) if version else (0, 0)
    if not ((20, 19) <= parts < (21, 0) or parts >= (22, 12)):
        sys.exit(f"Node.js 22 LTS (or 20.19+) is required, found {version or 'none'}: https://nodejs.org")
    return version


def main() -> None:
    if sys.version_info < (3, 10):
        sys.exit("Python 3.10 or newer is required.")
    node = node_version()
    npm = shutil.which("npm")
    if not npm:
        sys.exit("npm was not found. Reinstall Node.js: https://nodejs.org")
    if not PYTHON.exists():
        venv.create(ENV, with_pip=True)

    requirements = [ROOT / "backend/requirements.txt", ROOT / "backend/requirements-dev.txt"]
    marker = ENV / ".requirements"
    if changed(marker, *requirements):
        run(PYTHON, "-m", "pip", "install", "-r", requirements[1])
        record(marker, *requirements)

    frontend = ROOT / "frontend"
    lock = [frontend / "package.json", frontend / "package-lock.json"]
    marker = ENV / f".npm-{node}"  # a different Node.js version means installing again
    if changed(marker, *lock) or not (frontend / "node_modules").is_dir():
        for old in ENV.glob(".npm*"):
            old.unlink()
        run(npm, "ci", "--no-audit", "--no-fund", cwd=frontend)
        record(marker, *lock)

    if "--build" in sys.argv and not (frontend / "dist/index.html").exists():
        run(npm, "run", "build", cwd=frontend)
    run(PYTHON, "certs.py", cwd=ROOT / "backend")


if __name__ == "__main__":
    main()
