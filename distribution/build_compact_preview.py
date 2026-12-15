"""Hosted-only build of actual 0.6.16 and acceptance from reviewed 0.6.13 source.
No production signature or publication. Reuses exact reviewed AF offline kit.
"""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import uuid

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tests"))
from distribution_evaluation import audit,hosted_gate,run,digest,git
KIT=ROOT/"af-reviewed-source"
NOTICE=ROOT/"af-license-record"
OLD=ROOT/"previous-owner-source"
OLD_PIN="46741922428abd0994905178a24df2cb3c9fa87a"
CURRENT=ROOT/"previous-public-source"
CURRENT_PIN="da2d9c962292d8e1ee9b8e541b2bbb470c4ff957"
APP_ID="timeestimatechecker-preview"
GUID="dd14f6d9-3499-44ca-aa25-3b4169d7d12d"

def main():
    hosted_gate()
    audit()
    assert git(OLD,"rev-parse","HEAD")==OLD_PIN
    assert git(CURRENT,"rev-parse","HEAD")==CURRENT_PIN
    sys.path.insert(0,str(KIT/"scripts"))
    import windows_dist as w
    import build_windows_package as pack
    import render_windows_installer as installer
    import winreg
    temp=Path(os.environ["RUNNER_TEMP"])
    local=Path(os.environ["LOCALAPPDATA"])
    p=dict(w.read_json(ROOT/"distribution/app-dist.candidate.json"),app_id=APP_ID,
           installer_guid=GUID,version="0.6.16",display_name="時間の見積もりの甘さチェッカー 評価版",rollback_policy="compatible")
    w.validate_profile(p)
    managed=local/APP_ID/"managed"
    install=local/"Programs"/"TEC custom evaluation install"
    data=local/"TimeEstimateChecker"/"data"
    assert not managed.parent.exists() and not install.exists() and not data.parent.exists()
    data.mkdir(parents=True)
    canary=data/"synthetic-canary.txt"
    canary.write_bytes(b"synthetic-canary")
    deliver=temp/"tec-compact-delivery"
    deliver.mkdir()
    csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    iscc=Path(os.environ["ProgramFiles(x86)"])/"Inno Setup 6/ISCC.exe"
    assert csc.is_file() and iscc.is_file()
    with tempfile.TemporaryDirectory(dir=temp,prefix="tec-compact-") as folder:
        work=Path(folder)
        notice=NOTICE/"LICENSES/AF-WINDOWS-MIT.txt"
        # Public online updates need only the application ZIP, not the Python
        # worker, launcher or Inno Setup. Include exact NuGet license notices
        # in the application payload; keep broader Setup review separate.
        review=temp/"tec-release-notice-review"
        inventory=json.loads((review/"inventory.json").read_text(encoding="utf-8"))
        app_notice_names=set()
        new_root=temp/"tec-compact-new"
        required={"microsoft.netcore.app.runtime.win-x64","microsoft.windowsdesktop.app.runtime.win-x64","microsoft.web.webview2"}
        seen=set()
        for item in inventory["files"]:
            name=item["name"]
            parts=name.split("/")
            if parts[0]!="nuget":continue
            assert len(parts)>=4 and parts[1] in required
            seen.add(parts[1])
            source=review/name
            assert digest(source)==item["sha256"] and source.stat().st_size==item["size"]
            dest="third-party-notices/"+name
            (new_root/dest).parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,new_root/dest)
            app_notice_names.add(dest)
        assert seen==required
        assert any(n.endswith("/THIRD-PARTY-NOTICES.TXT") for n in app_notice_names)
        assert any("/microsoft.web.webview2/" in n and n.endswith("/NOTICE.txt") for n in app_notice_names)
        af="third-party-notices/AF-WINDOWS-MIT.txt"
        shutil.copy2(notice,new_root/af)
        app_notice_names.add(af)
        def package(profile,src,html):
            names=sorted(x.relative_to(src).as_posix() for x in src.rglob("*") if x.is_file())
            assert (src/profile["exe"]).is_file()
            assert digest(src/"assets/index.html")==digest(html)
            sdk_docs={"Microsoft.Web.WebView2.Core.xml","Microsoft.Web.WebView2.WinForms.xml","Microsoft.Web.WebView2.Wpf.xml"}
            allowed={".exe",".dll",".json",".pdb",".html"}
            assert all(Path(n).suffix.lower() in allowed or n in sdk_docs or (src==new_root and n in app_notice_names) for n in names),names
            assert not any(Path(n).name.lower() in {"settings.json","secrets.json","token.json","credentials.json"} for n in names)
            dest=work/("package-"+profile["version"])
            pack.build(profile,src,names,dest)
            pf=work/(profile["version"]+".json")
            pf.write_text(json.dumps(profile),encoding="utf-8")
            return pf,dest/"manifest.json",dest/(APP_ID+"-update.zip")
        pa=dict(p,version="0.6.13")
        a=package(pa,temp/"tec-compact-old",OLD/"index.html")
        b=package(p,temp/"tec-compact-new",ROOT/"index.html")
        pc=dict(p,version="0.6.15")
        current=package(pc,temp/"tec-compact-current",CURRENT/"index.html")
        import zipfile
        with zipfile.ZipFile(b[2]) as z:
            import hashlib
            for name in app_notice_names:
                assert hashlib.sha256(z.read(name)).hexdigest()==digest(new_root/name)
            assert not any(Path(n).name in {"af-update-worker.exe","af-preview-feed.exe","AFLauncher.exe","Maintenance.exe"} for n in z.namelist())
        def setup_for(profile,bundle,source,upgrade):
            version=profile["version"]
            payload=work/("payload-"+version)
            payload.mkdir()
            (payload/"initial").mkdir()
            launcher=payload/"AFLauncher.exe"
            run([csc,"/nologo","/codepage:65001","/target:winexe","/reference:System.Windows.Forms.dll","/reference:System.Drawing.dll",
                 "/reference:System.Web.Extensions.dll",*(["/win32icon:"+str(ROOT/"desktop/app.ico")] if source == ROOT/"distribution/OwnerPreviewLauncher.cs" else []),"/out:"+str(launcher),source])
            shutil.copy2(launcher,payload/"Maintenance.exe")
            shutil.copy2(os.environ["TEC_FROZEN_WORKER"],payload/"af-update-worker.exe")
            shutil.copy2(notice,payload/"AF-WINDOWS-MIT.txt")
            shutil.copy2(bundle[0],payload/"app-dist.json")
            shutil.copy2(bundle[1],payload/"initial/manifest.json")
            shutil.copy2(bundle[2],payload/"initial"/bundle[2].name)
            names=["AFLauncher.exe","Maintenance.exe","af-update-worker.exe","AF-WINDOWS-MIT.txt","app-dist.json","initial/manifest.json","initial/"+bundle[2].name]
            if upgrade:
                shutil.copy2(os.environ["TEC_FROZEN_FEED"],payload/"af-preview-feed.exe")
                names.append("af-preview-feed.exe")
            iss=work/("owner-"+version+".iss")
            trusted=digest(bundle[1])
            installer.render(dict(profile,exe="AFLauncher.exe"),iss,build_root=payload,allowlist=names,bootstrap_sha256=trusted)
            if upgrade:
                # Adapt only the generated fixture, keep the reviewed AF core.
                # The user explicitly runs this exact unsigned evaluation Setup.
                # Bootstrap never resets the active version; apply only a newer
                # bundled version via the same verified AF worker and health check.
                text=iss.read_text(encoding="utf-8-sig")
                anchor="    if BootstrapExit<>0 then RaiseException('Bootstrap failed. Existing data retained; inspect recovery status.');"
                assert text.count(anchor)==1
                text=text.replace(anchor,anchor+"\n"
                    "    if not Exec(ExpandConstant('{app}\\AFLauncher.exe'), '--apply-bundled "+trusted+
                    "', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, BootstrapExit) then RaiseException('Update could not start; existing data retained.');\n"
                    "    if BootstrapExit<>0 then RaiseException('Update not applied; existing data retained. Open maintenance to inspect.');")
                # User can find human-readable records from the stable install
                # folder; do not put data into versioned payloads or installer-
                # owned directories, which breaks removal/reinstallation.
                icons="[Icons]\n"
                assert text.count(icons)==1
                text=text.replace(icons,icons+'Name: "{app}\\記録フォルダー"; Filename: "{localappdata}\\TimeEstimateChecker\\data"; Check: CreateRecordsShortcut\n')
                # Windows folder shortcuts can resolve differently via WScript.
                # Do not overwrite any existing shortcut or reject a legitimate
                # reinstall just because its target is represented differently.
                code="[Code]\n"
                assert text.count(code)==1
                text=text.replace(code,code+"function CreateRecordsShortcut: Boolean;\nbegin\n  Result := not FileExists(ExpandConstant('{app}\\記録フォルダー.lnk'));\nend;\n")
                if version in ("0.6.13","0.6.15","0.6.16"):
                    # The registry is the authoritative registered install path.
                    # No uninstall, no new directory and no forced process kill.
                    text=text.replace("DisableDirPage=no","DisableDirPage=auto\nUsePreviousAppDir=yes\nUsePreviousTasks=yes")
                    hook="function PrepareToInstall(var NeedsRestart: Boolean): String;"
                    assert text.count(hook)==1
                    text=text.replace(hook,"procedure InitializeWizard;\nvar Existing: String;\nbegin\n  if RegQueryStringValue(HKCU,'Software\\AppFactoryApps\\"+APP_ID+"','InstallDir',Existing) then\n    WizardForm.DirEdit.Text := Existing;\nend;\n"+hook)
                    # Keep old guard's path/version/shortcut checks intact.
                    text=text.replace("Choose a fresh dedicated local fixture folder under LocalAppData\\Programs.","既存の登録済みインストール先を使用してください。別のフォルダー、異なるショートカット、旧版への上書きは安全のため拒否します。")
                iss.write_text(text,encoding="utf-8-sig")
            out=work/("out-"+version)
            out.mkdir()
            run([iscc,"/DPublishDir="+str(payload),"/DOutputDirPath="+str(out),iss],timeout=180)
            setup=out/(APP_ID+"-Setup.exe")
            assert setup.is_file()
            return setup,launcher
        old=setup_for(pa,a,OLD/"distribution/OwnerPreviewLauncher.cs",True)
        new=setup_for(p,b,ROOT/"distribution/OwnerPreviewLauncher.cs",True)
        current_setup=setup_for(pc,current,CURRENT/"distribution/OwnerPreviewLauncher.cs",True)
        # Exercise the actual compiled launcher against deterministic stand-in
        # worker process. Never ship the stand-in, and never substitute it for
        # the separate real AF Setup/upgrade tests below.
        fixture_dir=work/"launcher-lifetime-fixture"
        fixture_dir.mkdir()
        shutil.copy2(new[1],fixture_dir/"AFLauncher.exe")
        shutil.copy2(b[0],fixture_dir/"app-dist.json")
        run([csc,"/nologo","/target:exe","/reference:System.Web.Extensions.dll","/out:"+str(fixture_dir/"af-update-worker.exe"),ROOT/"tests/inline_launcher_fixture.cs"])
        for kind,expected in [
            ("normal","launch:\n"),
            ("missing","launch:\nlaunch:not-applied\n"),
            ("success","launch:\napply\nlaunch:updated\n"),
            ("failure","launch:\napply\nlaunch:not-applied\n"),
            ("wrong-digest","launch:\nlaunch:not-applied\n")]:
            (fixture_dir/"fixture-mode.txt").write_text(kind,encoding="ascii")
            (fixture_dir/"fixture.log").unlink(missing_ok=True)
            run([fixture_dir/"AFLauncher.exe"],timeout=30)
            assert (fixture_dir/"fixture.log").read_text()==expected,kind
        def install_setup(item,first=False):
            setup,launcher=item
            log=work/("setup-"+uuid.uuid4().hex+".log")
            try:
                run([setup,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/LOG="+str(log)]+(["/DIR="+str(install),"/TASKS=desktopicon"] if first else []),timeout=240)
            except Exception:
                if log.exists():print(log.read_text(encoding="utf-8-sig",errors="replace")[-8000:])
                raise
            assert digest(install/"AFLauncher.exe")==digest(launcher)
            assert digest(install/"Maintenance.exe")==digest(launcher)
            assert digest(install/"AF-WINDOWS-MIT.txt")==digest(notice)
        def worker(profile,cmd,*args,expected=0):
            return run([install/"af-update-worker.exe","--profile",profile,"--managed-root",managed,cmd,*args],expected=expected,timeout=120)
        def state():
            return json.loads(worker(install/"app-dist.json","status"))
        def app(version):
            return managed/"versions"/version/p["exe"]
        def fixture():
            path=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex)
            path.mkdir()
            return path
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
        install_setup(old,first=True)
        assert state()["active"]=="0.6.13"
        assert (install/"AFLauncher.exe").exists()
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,"Software\\AppFactoryApps\\"+APP_ID) as key:
            assert Path(winreg.QueryValueEx(key,"InstallDir")[0])==install
        # A live previous launcher mutex must block Setup without overwriting.
        import ctypes
        kernel=ctypes.WinDLL("kernel32",use_last_error=True)
        kernel.CreateMutexW.restype=ctypes.c_void_p
        handle=kernel.CreateMutexW(None,True,"Local\\AppFactoryApps."+APP_ID)
        assert handle and ctypes.get_last_error()!=183
        try:
            import subprocess
            busy=subprocess.run([str(new[0]),"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese"],timeout=45)
            assert busy.returncode!=0
            assert digest(install/"AFLauncher.exe")==digest(old[1])
        finally:
            kernel.ReleaseMutex(ctypes.c_void_p(handle))
            kernel.CloseHandle(ctypes.c_void_p(handle))
        assert state()["active"]=="0.6.13"
        f1=fixture()
        run([app("0.6.13"),"--smoke-restart-start",f1],timeout=35)
        worker(b[0],"apply","--manifest",b[1],"--archive",b[2],"--trusted-manifest-sha256","0"*64,"--confirm",expected=2)
        assert state()["active"]=="0.6.13" and state()["pending"] is None
        # Exercise the app-only update first, with the same worker used by
        # the already-installed preview. Do not require a new Setup.
        worker(b[0],"apply","--manifest",b[1],"--archive",b[2],"--trusted-manifest-sha256",digest(b[1]),"--confirm")
        assert state()["active"]=="0.6.16" and state()["previous"]=="0.6.13"
        assert (install/"記録フォルダー.lnk").is_file()
        assert digest(install/"af-preview-feed.exe")==digest(os.environ["TEC_FROZEN_FEED"])
        run([install/"af-preview-feed.exe","--help"],timeout=30)
        run([app("0.6.16"),"--smoke-restart-finish",f1],timeout=35)
        run([app("0.6.16"),"--smoke-dual-desktop"],timeout=90)
        run([app("0.6.16"),"--af-update-request-smoke"],expected=44881,timeout=90)
        install_setup(new)
        assert state()["active"]=="0.6.16"
        f2=fixture()
        run([app("0.6.16"),"--smoke-restart-start",f2],timeout=35)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.13"
        run([app("0.6.13"),"--smoke-restart-finish",f2],timeout=35)
        # Exercise real AF worker version selection around a prepared work-set
        # journal, not just two standalone executable builds.
        # The reviewed kit swaps active/previous on rollback and retains the
        # high-water mark. Switch back to the retained verified version rather
        # than trying to apply the same version twice.
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.16" and state()["previous"]=="0.6.13" and state()["high_water"]=="0.6.16"
        f3=fixture()
        run([app("0.6.16"),"--smoke-worksets-start",f3],timeout=90)
        ws_backup=f3/"worksets.local.json"
        prepared_hash=digest(ws_backup)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.13"
        run([app("0.6.13"),"--smoke-restart-finish",f3],timeout=35)
        assert digest(ws_backup)==prepared_hash
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.16" and state()["high_water"]=="0.6.16"
        run([app("0.6.16"),"--smoke-worksets-verify",f3],timeout=90)
        recovered=json.loads(ws_backup.read_text(encoding="utf-8"))
        assert recovered["worksets"]["intent"] is None and len(recovered["worksets"]["links"])==1
        assert recovered["timer"]["records"][0]["id"]=="fixture-record"
        assert digest(ws_backup)!=prepared_hash
        assert canary.read_bytes()==b"synthetic-canary"
        uninstall()
        assert canary.read_bytes()==b"synthetic-canary" and app("0.6.16").is_file()
        # Fresh install is a separate disposable hosted case. Only the exact
        # test-created managed namespace is removed, never the app data root.
        assert managed.parent==local/APP_ID and managed.parent.is_dir()
        assert not any(x.is_symlink() for x in managed.parent.rglob("*"))
        shutil.rmtree(managed.parent)
        install_setup(new,first=True)
        assert state()["active"]=="0.6.16"
        uninstall()
        assert canary.read_bytes()==b"synthetic-canary"
        # Separate direct upgrade case from the exact current public source.
        # The current fixture is rebuilt, not the downloaded public ZIP.
        assert managed.parent==local/APP_ID and managed.parent.is_dir()
        assert not any(x.is_symlink() for x in managed.parent.rglob("*"))
        shutil.rmtree(managed.parent)
        install_setup(current_setup,first=True)
        assert state()["active"]=="0.6.15" and state()["high_water"]=="0.6.15"
        previous_launcher_hash=digest(install/"AFLauncher.exe")
        f4=fixture()
        run([app("0.6.15"),"--smoke-restart-start",f4],timeout=35)
        worker(b[0],"apply","--manifest",b[1],"--archive",b[2],"--trusted-manifest-sha256","0"*64,"--confirm",expected=2)
        assert state()["active"]=="0.6.15" and state()["pending"] is None
        worker(b[0],"apply","--manifest",b[1],"--archive",b[2],"--trusted-manifest-sha256",digest(b[1]),"--confirm")
        assert state()["active"]=="0.6.16" and state()["previous"]=="0.6.15" and state()["high_water"]=="0.6.16"
        assert digest(install/"AFLauncher.exe")==previous_launcher_hash
        run([app("0.6.16"),"--smoke-restart-finish",f4],timeout=35)
        run([app("0.6.16"),"--smoke-dual-desktop"],timeout=90)
        f5=fixture()
        run([app("0.6.16"),"--smoke-restart-start",f5],timeout=35)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.15" and state()["high_water"]=="0.6.16"
        run([app("0.6.15"),"--smoke-restart-finish",f5],timeout=35)
        worker(install/"app-dist.json","rollback","--confirm")
        assert state()["active"]=="0.6.16" and state()["high_water"]=="0.6.16"
        install_setup(new)
        assert state()["active"]=="0.6.16" and digest(install/"AFLauncher.exe")==digest(new[1])
        assert digest(new[1])!=previous_launcher_hash
        uninstall()
        assert canary.read_bytes()==b"synthetic-canary"
        shutil.copy2(new[0],deliver/"TimeEstimateChecker-Preview-Setup-0.6.16.exe")
        shutil.copy2(b[1],deliver/"manifest.json")
        shutil.copy2(b[2],deliver/b[2].name)
        shutil.copy2(notice,deliver/"AF-WINDOWS-MIT.txt")
        shutil.copy2(ROOT/"distribution/OWNER_PREVIEW_README.txt",deliver/"README.txt")
        evidence={"mode":"owner-only-unsigned-preview","app_commit":git(ROOT,"rev-parse","HEAD"),
                  "previous_owner_source":OLD_PIN,"previous_public_source":CURRENT_PIN,"kit_commit":git(KIT,"rev-parse","HEAD"),
                  "app_only_notice_files":sorted(app_notice_names),"setup_sha256":digest(new[0]),"manifest_sha256":digest(b[1]),"zip_sha256":digest(b[2]),"zip_size":b[2].stat().st_size,
                  "passed":["fresh Setup","0.6.13 rebuilt exact-source fixture to 0.6.16 app-only worker upgrade, custom path preserved","0.6.15 rebuilt exact-source fixture to 0.6.16 app-only upgrade, reverse paused-record compatibility, retained version switchback, stable launcher unchanged by app-only then replaced by new Setup","running launcher mutex blocks Setup without changing old files","wrong trusted digest refused",
                            "paused record compatibility both directions","two actual WebView2 windows, micro alpha/hide/restore and pause/resume icons, floating result, selection CSS, tray icon, RSA approval rejection, JSON mirror",
                            "update exit code","same-version Setup reinstall retains active","rollback","actual AF worker apply then verified retained-version rollback/switch-back around prepared work-set journal, matching record and missing-sidecar restore","uninstall data canary","AF preview CLI help","compiled launcher process exits, missing request, successful/failed apply and wrong digest (stand-in worker)"],
                  "not_tested":["physical owner Windows","published 0.6.15 ZIP bytes as input","actual online update click","signed channel and real online release","same-version damaged payload repair","forced power loss / filesystem durability"]}
        (deliver/"evidence.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
        print(json.dumps(evidence,indent=2))
if __name__=="__main__":
    main()
