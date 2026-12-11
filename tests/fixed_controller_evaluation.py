"""Hosted evaluation of the fixed controller's app-exit boundary.
No signature trust bypass in the real controller path, no network or publication.
A separate mock of the entire launch boundary exercises only the routing contract.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / "af-fixed-source"
NOTICE = ROOT / "af-fixed-license"
PIN = json.loads((ROOT / "distribution/fixed-controller-evaluation-pin.json").read_text(encoding="utf-8"))

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True, timeout=20).strip()

def audit():
    assert git(KIT, "rev-parse", "HEAD") == PIN["source_commit"]
    assert git(NOTICE, "rev-parse", "HEAD") == PIN["license_commit"]
    for root in (KIT, NOTICE):
        assert git(root, "status", "--porcelain", "--untracked-files=no") == ""
    scope = (NOTICE / "docs/WINDOWS_LICENSE_SCOPE.md").read_text(encoding="utf-8")
    for name, blob in PIN["files"].items():
        assert git(KIT, "rev-parse", "HEAD:" + name) == blob
        assert f"`{name}` | `{blob}`" in scope
    assert git(NOTICE, "rev-parse", "HEAD:LICENSES/AF-WINDOWS-MIT.txt") == PIN["license_blob"]
    print("Fixed controller scope and exact source verified")

def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def exercise():
    audit()
    sys.path.insert(0, str(KIT / "scripts"))
    import build_windows_package as pack
    import windows_dist as w
    import windows_update_core as core
    import windows_update_worker as worker
    import windows_fixed_setup as controller
    import render_windows_fixed_setup as fixed
    import windows_online_install as install

    temp = Path(os.environ["RUNNER_TEMP"])
    src = temp / "tec-dist-b"
    assert digest(src / "assets/index.html") == digest(ROOT / "index.html")
    profile = dict(w.read_json(ROOT / "distribution/app-dist.candidate.json"),
                   app_id="timeestimatechecker-ci-controller",
                   installer_guid="85bccaa6-0d82-45c6-af1b-cff242bba23e",
                   version="0.5.2", rollback_policy="compatible")
    # Not an enrolled signer. The real trust gate MUST refuse this unsigned build.
    pin = "a" * 64
    config = dict(schema_version=1, profile=profile, pe_signer_sha256=pin,
                  feed_policy=dict(schema_version=1, owner="example-owner", repo="example-app",
                                   app_id=profile["app_id"], architecture=profile["architecture"],
                                   channel=profile["channel"], manifest_signer_sha256=pin,
                                   minimum_version="0.5.1"))
    with tempfile.TemporaryDirectory(dir=temp, prefix="tec-controller-eval-") as folder:
        work = Path(folder)
        local = work / "local"
        local.mkdir()
        managed, downloads = fixed.check_owned(config, local, create=True)
        core.initialize(managed, profile)
        names = sorted(x.relative_to(src).as_posix() for x in src.rglob("*") if x.is_file())
        assert all(Path(n).suffix.lower() in {".exe",".dll",".json",".pdb",".html",".xml"} for n in names)
        assert not any(Path(n).name.lower() in {"settings.json","secrets.json","token.json","credentials.json"} for n in names)
        package = work / "package"
        pack.build(profile, src, names, package)
        manifest = package / "manifest.json"
        core.apply(managed, profile, manifest, package / (profile["app_id"]+"-update.zip"),
                   trusted_manifest_sha256=digest(manifest), confirm=True, health=worker.smoke)
        state_before = core.state_read(managed, profile)
        assert state_before["active"] == profile["version"]
        # Actual signed-path verification, unchanged. It cannot start the unsigned app.
        try:
            install.launch(profile, pin, managed, confirm_launch=True)
        except w.ValidationError as e:
            assert "Authenticode publisher/timestamp verification failed" in str(e), str(e)
        else:
            raise AssertionError("Unsigned app passed the real signature gate")

        # Isolate the routing test from the trust path. Replace the entire launch
        # boundary, never the signature verifier or installed controller source.
        # The test adapter launches only the known hosted fixture smoke command.
        # It uses the real managed lock and waits for the real app process.
        calls = []
        probe = """
import sys
sys.path.insert(0, sys.argv[1])
import windows_update_core as c
import windows_dist as w
try:
    with c.locked(c.path_root(sys.argv[2])):
        pass
except w.ValidationError:
    raise SystemExit(23)
"""
        def probe_lock():
            return subprocess.run([sys.executable, "-c", probe, str(KIT/"scripts"), str(managed)],
                                  timeout=15, check=False).returncode

        def fixture_launch(p, expected_pin, root, *, confirm_launch=False):
            assert p == profile and expected_pin == pin and root == managed and confirm_launch
            with core.launch_entry(root, p) as exe:
                assert digest(exe) == digest(src / p["exe"])
                child = subprocess.Popen([str(exe), "--af-update-request-smoke"], cwd=exe.parent)
                try:
                    assert probe_lock() == 23, "launch lock was not held"
                    code = child.wait(timeout=60)
                finally:
                    if child.poll() is None:
                        child.kill()
                        child.wait(timeout=10)
                calls.append(code)
                assert code == controller.UPDATE_REQUEST_EXIT
            assert probe_lock() == 0, "launch lock not released"
            return code

        with patch.object(controller, "local_appdata", return_value=local), \
             patch.object(controller.install, "launch", side_effect=fixture_launch), \
             patch.object(controller.tk, "Tk") as tk, \
             patch.object(controller.ui, "Setup") as setup, \
             patch.object(controller.install, "apply_prepared", side_effect=AssertionError("unexpected install")), \
             patch.object(controller.install.online, "download", create=True, side_effect=AssertionError("unexpected network")):
            assert controller.main(config, ["--launch"]) == 0
            assert calls == [44881]
            setup.assert_called_once()
            tk.return_value.mainloop.assert_called_once()

        # Normal exit must not route into Setup. Other errors remain errors.
        for code in (0, 1, 2, 44880, 44882):
            with patch.object(controller, "local_appdata", return_value=local), \
                 patch.object(controller.install, "launch", return_value=code), \
                 patch.object(controller.tk, "Tk") as tk, \
                 patch.object(controller.ui, "Setup") as setup:
                assert controller.main(config, ["--launch"]) == code
                tk.assert_not_called()
                setup.assert_not_called()
        assert core.state_read(managed, profile) == state_before
        assert not any(downloads.iterdir())
        evidence = dict(mode="hosted-evaluation-only", app_checkout=git(ROOT,"rev-parse","HEAD"),
                        kit=PIN["source_commit"], fixture_exe_sha256=digest(src/profile["exe"]),
                        actual_unsigned_gate_rejected=True, actual_child_exit=44881,
                        lock_held_and_released=True, mocked_setup_route=True,
                        ordinary_exits_not_routed=True, managed_state_unchanged=True,
                        production_release=False, signed_end_to_end=False)
        (temp / "tec-fixed-controller-evidence.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
        print(json.dumps(evidence,indent=2))

if __name__ == "__main__":
    if not (os.name == "nt" and os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and os.environ.get("TEC_DISTRIBUTION_CI") == "1" and os.environ.get("RUNNER_TEMP")):
        raise SystemExit("Disposable hosted Windows CI required")
    if sys.argv[1:] == ["audit"]: audit()
    elif sys.argv[1:] == ["exercise"]: exercise()
    else: raise SystemExit(2)
