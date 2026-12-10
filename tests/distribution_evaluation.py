"""Hosted Windows CI only. Uses real app A/B and reviewed AF source, no actual data.
No signing, publish, production profile, or user-device installation."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / "af-reviewed-source"
NOTICE = ROOT / "af-license-record"
PIN = json.loads((ROOT / "distribution/kit-evaluation-pin.json").read_text(encoding="utf-8"))

def hosted_gate():
    if not (os.name == "nt" and os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and os.environ.get("TEC_DISTRIBUTION_CI") == "1" and os.environ.get("RUNNER_TEMP")):
        raise SystemExit("Disposable hosted Windows CI required")

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True, timeout=20).strip()

def audit():
    assert git(KIT, "rev-parse", "HEAD") == PIN["source_commit"]
    assert git(NOTICE, "rev-parse", "HEAD") == PIN["license_commit"]
    assert git(KIT, "status", "--porcelain", "--untracked-files=no") == ""
    assert git(NOTICE, "status", "--porcelain", "--untracked-files=no") == ""
    scope = (NOTICE / "docs/WINDOWS_LICENSE_SCOPE.md").read_text(encoding="utf-8")
    for name, blob in PIN["files"].items():
        assert git(KIT, "rev-parse", "HEAD:" + name) == blob
        assert f"`{name}` | `{blob}`" in scope
    assert git(NOTICE, "rev-parse", "HEAD:LICENSES/AF-WINDOWS-MIT.txt") == PIN["license_blob"]
    print("Reviewed source blobs and license pin matched")

def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def run(args, expected=0, timeout=120):
    result = subprocess.run(list(map(str,args)), capture_output=True, text=True, timeout=timeout)
    if result.returncode != expected:
        raise RuntimeError(f"{Path(args[0]).name} exit {result.returncode}; expected {expected}\n{result.stdout[-2500:]}\n{result.stderr[-2500:]}")
    return result.stdout.strip()

def lifecycle():
    audit()
    sys.path.insert(0, str(KIT / "scripts"))
    import build_windows_package as pack
    import render_windows_installer as installer
    import render_windows_launcher as launcher
    import windows_dist as w
    import winreg

    temp = Path(os.environ["RUNNER_TEMP"])
    local = Path(os.environ["LOCALAPPDATA"])
    candidate = w.read_json(ROOT / "distribution/app-dist.candidate.json")
    w.validate_profile(candidate)
    # Different identity from the proposed production installer. Both actual
    # app versions preserve the same v1 record shape in this isolated test.
    p = dict(candidate, app_id="timeestimatechecker-ci", installer_guid="b9019bfa-6fde-4cc2-b290-0c62178e8c19",
             display_name="時間チェッカー CI評価専用", version="0.5.1", rollback_policy="compatible")
    managed_parent = local / p["app_id"]
    managed = managed_parent / "managed"
    install = local / "Programs" / p["app_id"]
    app_data = local / "TimeEstimateChecker" / "data"
    assert not managed_parent.exists() and not install.exists() and not app_data.parent.exists()
    managed_parent.mkdir()
    app_data.mkdir(parents=True)
    canary = app_data / "synthetic-canary.txt"
    canary.write_bytes(b"synthetic-data-retain")
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    iscc = Path(os.environ["ProgramFiles(x86)"]) / "Inno Setup 6/ISCC.exe"
    assert csc.is_file() and iscc.is_file()
    with tempfile.TemporaryDirectory(dir=temp, prefix="tec-dist-eval-") as folder:
        work = Path(folder)
        notice = NOTICE / "LICENSES/AF-WINDOWS-MIT.txt"
        def build(version, name):
            src = temp / name
            assert (src / p["exe"]).is_file()
            assert digest(src / "assets/index.html") == digest((ROOT / ("previous-evaluation-source/index.html" if version == "0.5.1" else "index.html")))
            # Explicit manifest from fresh dotnet publish directory, restrictive
            # file type allowlist; package builder also rejects private paths.
            names = sorted(x.relative_to(src).as_posix() for x in src.rglob("*") if x.is_file())
            allowed = {".exe",".dll",".json",".pdb",".html"}
            sdk_docs = {"Microsoft.Web.WebView2.Core.xml","Microsoft.Web.WebView2.WinForms.xml","Microsoft.Web.WebView2.Wpf.xml"}
            assert all(Path(n).suffix.lower() in allowed or n in sdk_docs for n in names), [n for n in names if Path(n).suffix.lower() not in allowed and n not in sdk_docs]
            assert not any(Path(n).name.lower() in {"settings.json","secrets.json","token.json","credentials.json"} for n in names)
            # No actual profiles, credentials or user documents are packaged.
            profile = dict(p, version=version)
            dest = work / ("package-" + version)
            pack.build(profile, src, names, dest)
            pf = work / (version + ".json")
            pf.write_text(json.dumps(profile), encoding="utf-8")
            return pf, dest/"manifest.json", dest/(p["app_id"]+"-update.zip")
        a = build("0.5.1","tec-dist-a")
        b = build("0.5.2","tec-dist-b")
        payload = work / "payload"
        payload.mkdir()
        (payload/"initial").mkdir()
        source = work / "Launcher.cs"
        launcher.render(p, source)
        run([csc,"/nologo","/target:exe","/out:"+str(payload/"AFLauncher.exe"),source])
        shutil.copy2(os.environ["TEC_FROZEN_WORKER"], payload/"af-update-worker.exe")
        shutil.copy2(notice, payload/"AF-WINDOWS-MIT.txt")
        shutil.copy2(a[0],payload/"app-dist.json")
        shutil.copy2(a[1],payload/"initial/manifest.json")
        shutil.copy2(a[2],payload/"initial"/a[2].name)
        iss = work/"evaluation.iss"
        names = ["AFLauncher.exe","af-update-worker.exe","AF-WINDOWS-MIT.txt","app-dist.json",
                 "initial/manifest.json","initial/"+a[2].name]
        installer.render(dict(p,exe="AFLauncher.exe"),iss,build_root=payload,allowlist=names,bootstrap_sha256=digest(a[1]))
        out = work/"out";out.mkdir()
        run([iscc,"/DPublishDir="+str(payload),"/DOutputDirPath="+str(out),iss],timeout=180)
        setup = out/(p["app_id"]+"-Setup.exe")
        assert setup.is_file()
        def install_setup():
            run([setup,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/DIR="+str(install),"/TASKS=desktopicon"],timeout=180)
            assert (install/"AFLauncher.exe").is_file()
            assert digest(install/"AF-WINDOWS-MIT.txt")==digest(notice)
        install_setup()
        def worker(profile, cmd, *args, expected=0):
            return run([install/"af-update-worker.exe","--profile",profile,"--managed-root",managed,cmd,*args],expected=expected,timeout=120)
        def state():
            return json.loads(worker(install/"app-dist.json","status"))
        def apply(bundle, expected=0, bad_digest=False):
            pf,m,z=bundle
            return worker(pf,"apply","--manifest",m,"--archive",z,"--trusted-manifest-sha256","0"*64 if bad_digest else digest(m),"--confirm",expected=expected)
        def app(version):
            return managed/"versions"/version/p["exe"]
        def fixture():
            root=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex)
            root.mkdir()
            return root
        assert state()["active"]=="0.5.1"
        # A writes a paused real WebView2 fixture. The actual B binary reads it.
        f1=fixture()
        run([app("0.5.1"),"--smoke-restart-start",f1],timeout=35)
        apply(b,expected=2,bad_digest=True)
        assert state()["active"]=="0.5.1" and state()["pending"] is None
        apply(b)
        assert state()["active"]=="0.5.2" and state()["previous"]=="0.5.1"
        run([app("0.5.2"),"--smoke-restart-finish",f1],timeout=35)
        # Reinstall the initial Setup while B is active; bootstrap must retain B.
        install_setup()
        assert state()["active"]=="0.5.2"
        f2=fixture()
        run([app("0.5.2"),"--smoke-restart-start",f2],timeout=35)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.5.1" and state()["previous"]=="0.5.2"
        run([app("0.5.1"),"--smoke-restart-finish",f2],timeout=35)
        assert canary.read_bytes()==b"synthetic-data-retain"
        def uninstall():
            run([next(install.glob("unins*.exe")),"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART"],timeout=180)
            for _ in range(60):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,"Software\\AppFactoryApps\\"+p["app_id"]):
                        registered=True
                except FileNotFoundError: registered=False
                if not registered and (not install.exists() or not any(install.iterdir())): return
                time.sleep(1)
            raise RuntimeError("Uninstall not complete")
        uninstall()
        assert canary.read_bytes()==b"synthetic-data-retain"
        assert app("0.5.2").is_file()
        install_setup()
        assert state()["active"]=="0.5.1"
        assert canary.read_bytes()==b"synthetic-data-retain"
        uninstall()
        evidence={"mode":"hosted-evaluation-only","app_A_commit":"181b8b6232fe39e78397b9c46f71a4557f560b2f",
                  "app_B_checkout":git(ROOT,"rev-parse","HEAD"),"kit":PIN["source_commit"],
                  "setup_sha256":digest(setup),"A_zip_sha256":digest(a[2]),"B_zip_sha256":digest(b[2]),
                  "A_manifest_sha256":digest(a[1]),"B_manifest_sha256":digest(b[1]),
                  "passed":["package","setup bootstrap","reject wrong manifest digest","A to B","paused record A to B",
                            "reinstall retains B","rollback","paused record B to A","uninstall/reinstall data canary"],
                  "production_release":False}
        (temp/"tec-distribution-evidence.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
        # Never publish the CI-only Setup; retain evidence only.
        print(json.dumps(evidence,indent=2))
if __name__=="__main__":
    hosted_gate()
    if sys.argv[1:]==["audit"]:audit()
    elif sys.argv[1:]==["lifecycle"]:lifecycle()
    else:raise SystemExit(2)
