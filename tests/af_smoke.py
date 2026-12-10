"""Independent evaluation of the pinned AF adapter's documented isolated environment."""
import os
import pathlib
import subprocess
import sys
import tempfile

exe = pathlib.Path(sys.argv[1]).resolve(strict=True)
with tempfile.TemporaryDirectory(prefix="af-smoke-") as root:
    env = {k: v for k, v in os.environ.items() if k.upper() in {
        "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "COMSPEC", "LANG", "PATH", "PATHEXT"}}
    for key in ("TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "HOME", "AF_WINDOWS_SMOKE_DATA_ROOT"):
        env[key] = root
    result = subprocess.run([str(exe), "--af-update-smoke"], cwd=root, env=env,
                            capture_output=True, timeout=30, check=False)
    if result.returncode or result.stdout.strip() != b"AF-WINDOWS-SMOKE-OK":
        raise SystemExit(f"AF health contract failed: exit={result.returncode}, stdout={result.stdout!r}, stderr={result.stderr!r}")
    print("AF adapter contract passed")
