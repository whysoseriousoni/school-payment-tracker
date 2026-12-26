"""
Lint and format check for the whole project.

    python scripts/lint.py          report problems
    python scripts/lint.py --fix    fix what can be fixed, and format
"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUFF = [sys.executable, "-m", "ruff"]


def main() -> int:
    venv_python = ROOT / ".school" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    if venv_python.exists():
        RUFF[0] = str(venv_python)
    npm = shutil.which("npm")
    if not npm:
        sys.exit("npm was not found. Install Node.js: https://nodejs.org")
    fix = "--fix" in sys.argv
    steps = [
        ([*RUFF, "check", *(["--fix"] if fix else []), "."], ROOT),
        ([*RUFF, "format", *([] if fix else ["--check"]), "."], ROOT),
    ]
    if fix:
        steps.append(([npm, "run", "format"], ROOT / "frontend"))
    steps.append(([npm, "run", "lint"], ROOT / "frontend"))
    failed = [command for command, folder in steps if subprocess.run(command, cwd=folder).returncode]
    print("\nLint passed." if not failed else f"\nLint failed: {len(failed)} step(s).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
