"""Build and exercise the personal offline evaluation installer in hosted CI.
No network update, signed-channel substitution, user data, or release publishing.
"""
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
sys.path.insert(0, str(ROOT/"tests"))
from distribution_evaluation import audit, hosted_gate, run, digest, git
KIT = ROOT/"af-reviewed-source"
NOTICE = ROOT/"af-license-record"
APP_ID = "timeestimatechecker-preview"
GUID = "dd14f6d9-3499-44ca-aa25-3b4169d7d12d"

def main():
    hosted_gate()
    audit()
    sys.path.insert(0,str(KIT/"scripts"))
    import windows_dist as w
    import build_windows_package as pack
    import render_windows_installer as installer
    import winreg
    temp=Path(os.environ["RUNNER_TEMP"])
    local=Path(os.environ["LOCALAPPDATA"])
    p=dict(w.read_json(ROOT/"distribution/app-dist.candidate.json"),
           app_id=APP_ID, installer_guid=GUID, version="0.6.4",
           display_name="時間の見積もりの甘さチェッカー 評価版",rollback_policy="compatible")
    w.validate_profile(p)
    managed=local/APP_ID/"managed"
    install=local/"Programs"/APP_ID
    data=local/"TimeEstimateChecker"/"data"
    assert not managed.parent.exists() and not install.exists() and not data.parent.exists()
    data.mkdir(parents=True)
    canary=data/"synthetic-canary.txt"
    canary.write_bytes(b"synthetic-canary")
    deliver=temp/"tec-owner-delivery"
    deliver.mkdir()
    csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    iscc=Path(os.environ["ProgramFiles(x86)"])/"Inno Setup 6/ISCC.exe"
    assert csc.is_file() and iscc.is_file()
    with tempfile.TemporaryDirectory(dir=temp,prefix="tec-owner-") as folder:
        work=Path(folder)
        notice=NOTICE/"LICENSES/AF-WINDOWS-MIT.txt"
        def package(profile,src):
            names=sorted(x.relative_to(src).as_posix() for x in src.rglob("*") if x.is_file())
            assert (src/profile["exe"]).is_file()
            assert digest(src/"assets/index.html")==digest(ROOT/"index.html")
            sdk_docs={"Microsoft.Web.WebView2.Core.xml","Microsoft.Web.WebView2.WinForms.xml","Microsoft.Web.WebView2.Wpf.xml"}
            allowed={".exe",".dll",".json",".pdb",".html"}
            assert all(Path(n).suffix.lower() in allowed or n in sdk_docs for n in names),names
            assert not any(Path(n).name.lower() in {"settings.json","secrets.json","token.json","credentials.json"} for n in names)
            dest=work/("package-"+profile["version"])
            pack.build(profile,src,names,dest)
            pf=work/(profile["version"]+".json")
            pf.write_text(json.dumps(profile),encoding="utf-8")
            return pf,dest/"manifest.json",dest/(APP_ID+"-update.zip")
        a=package(p,temp/"tec-owner-app")
        # Future version is an artificial PE-version change ONLY. It is never retained.
        b=package(dict(p,version="0.6.5"),temp/"tec-owner-fixture-next")
        payload=work/"payload"
        payload.mkdir()
        (payload/"initial").mkdir()
        launcher=payload/"AFLauncher.exe"
        run([csc,"/nologo","/codepage:65001","/target:winexe","/reference:System.Windows.Forms.dll","/reference:System.Drawing.dll",
             "/reference:System.Web.Extensions.dll","/win32icon:"+str(ROOT/"desktop/app.ico"),"/out:"+str(launcher),ROOT/"distribution/OwnerPreviewLauncher.cs"])
        shutil.copy2(launcher,payload/"Maintenance.exe")
        shutil.copy2(os.environ["TEC_FROZEN_WORKER"],payload/"af-update-worker.exe")
        shutil.copy2(notice,payload/"AF-WINDOWS-MIT.txt")
        shutil.copy2(a[0],payload/"app-dist.json")
        shutil.copy2(a[1],payload/"initial/manifest.json")
        shutil.copy2(a[2],payload/"initial"/a[2].name)
        names=["AFLauncher.exe","Maintenance.exe","af-update-worker.exe","AF-WINDOWS-MIT.txt","app-dist.json","initial/manifest.json","initial/"+a[2].name]
        iss=work/"owner.iss"
        installer.render(dict(p,exe="AFLauncher.exe"),iss,build_root=payload,allowlist=names,bootstrap_sha256=digest(a[1]))
        out=work/"out";out.mkdir()
        run([iscc,"/DPublishDir="+str(payload),"/DOutputDirPath="+str(out),iss],timeout=180)
        setup=out/(APP_ID+"-Setup.exe")
        def install_setup():
            run([setup,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/DIR="+str(install),"/TASKS=desktopicon"],timeout=180)
            assert digest(install/"AFLauncher.exe")==digest(launcher)
            assert digest(install/"Maintenance.exe")==digest(launcher)
            assert digest(install/"AF-WINDOWS-MIT.txt")==digest(notice)
        install_setup()
        def worker(profile,cmd,*args,expected=0):
            return run([install/"af-update-worker.exe","--profile",profile,"--managed-root",managed,cmd,*args],expected=expected,timeout=120)
        def state():
            return json.loads(worker(install/"app-dist.json","status"))
        def apply(bundle,wrong=False):
            _,m,_=bundle
            probe=install/"tec-ci-probe.exe"
            try:
                run([csc,"/nologo","/target:exe","/out:"+str(probe),ROOT/"tests/owner_preview_launcher_probe.cs"])
                return run([probe,m,"0"*64 if wrong else digest(m)],expected=2 if wrong else 0,timeout=120)
            finally:
                probe.unlink(missing_ok=True)
        def app(version):
            return managed/"versions"/version/p["exe"]
        def fixture():
            path=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex)
            path.mkdir()
            return path
        assert state()["active"]=="0.6.4"
        # Real WebView2 health and persisted paused record, wrong digest rejection,
        # A->synthetic B, reinstallation and rollback through the exact packaged worker.
        f1=fixture()
        run([app("0.6.4"),"--smoke-restart-start",f1],timeout=35)
        apply(b,wrong=True)
        assert state()["active"]=="0.6.4" and state()["pending"] is None
        apply(b)
        assert state()["active"]=="0.6.5" and state()["previous"]=="0.6.4"
        run([app("0.6.5"),"--smoke-restart-finish",f1],timeout=35)
        install_setup()
        assert state()["active"]=="0.6.5"
        f2=fixture()
        run([app("0.6.5"),"--smoke-restart-start",f2],timeout=35)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.4"
        run([app("0.6.4"),"--smoke-restart-finish",f2],timeout=35)
        assert canary.read_bytes()==b"synthetic-canary"
        # The actual app's update exit contract is tested by desktop CI too.
        run([app("0.6.4"),"--af-update-request-smoke"],expected=44881,timeout=90)
        def uninstall():
            run([next(install.glob("unins*.exe")),"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART"],timeout=180)
            for _ in range(60):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,"Software\\AppFactoryApps\\"+APP_ID):
                        registered=True
                except FileNotFoundError:registered=False
                if not registered and (not install.exists() or not any(install.iterdir())):return
                time.sleep(1)
            raise RuntimeError("Uninstall not complete")
        uninstall()
        assert canary.read_bytes()==b"synthetic-canary" and app("0.6.5").is_file()
        install_setup()
        assert state()["active"]=="0.6.4"
        uninstall()
        assert canary.read_bytes()==b"synthetic-canary"
        # Delivery only after exact Setup passes. Never include the synthetic next version.
        shutil.copy2(setup,deliver/"TimeEstimateChecker-Preview-Setup.exe")
        shutil.copy2(notice,deliver/"AF-WINDOWS-MIT.txt")
        shutil.copy2(ROOT/"distribution/OWNER_PREVIEW_README.txt",deliver/"README.txt")
        evidence={"mode":"owner-only-unsigned-offline-evaluation","app_commit":git(ROOT,"rev-parse","HEAD"),
                  "kit_commit":git(KIT,"rev-parse","HEAD"),"setup_sha256":digest(setup),
                  "initial_manifest_sha256":digest(a[1]),"initial_zip_sha256":digest(a[2]),
                  "passed":["real Setup bootstrap","incorrect trusted digest refused","compiled launcher apply A to synthetic B","paused record compatibility","reinstall retains B","rollback","update exit code","uninstall and reinstall preserve canary"],
                  "not_tested":["physical Windows","GUI launcher maintenance click path","signed production","online updates","same-version payload repair"]}
        (deliver/"evidence.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
        print(json.dumps(evidence,indent=2))
if __name__=="__main__":
    main()
