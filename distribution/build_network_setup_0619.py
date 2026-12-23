"""Evaluate a Setup that fetches vendor runtime directly; never embeds Python or CRT.
Hosted Windows CI only. Exact v0.6.19 app ZIP from the same reviewed source and build.
"""
import tempfile
import json,os,shutil,sys,uuid,time,subprocess,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tests"))
from distribution_evaluation import hosted_gate,audit,run,digest,git
APP_ID="timeestimatechecker-preview"
NAME=APP_ID+"-update.zip"
VERSION="0.6.19"
PREVIOUS="0.6.18"
SOURCE=os.environ["GITHUB_SHA"]
URL="https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip"
PIN="52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"
RUNTIME="af-runtime-31411"
OLD_SHA="8f3f28a1c3d7c7e1bf20c420a0169663207a454bfb724b79f8014d68048b402d"
OLD_MANIFEST="1628513d165868a1dd837fc05ae43b55c39369f1fea1df9518771740883a657f"
OLD_ZIP="b71151b96ee4c1db038b7387a499568ba1733109aa5e924e115505fdc7e7f109"
# The latest public release is the predecessor; the 0.6.19 candidate itself is not published.
PUBLIC_MANIFEST=OLD_MANIFEST
PUBLIC_ZIP=OLD_ZIP
def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    hosted_gate();audit()
    assert not os.environ.get("GH_TOKEN") and not os.environ.get("GITHUB_TOKEN")
    tmp=Path(os.environ["RUNNER_TEMP"]);local=Path(os.environ["LOCALAPPDATA"])
    delivery=tmp/"tec-compact-delivery";old=tmp/"tec-old-0618"
    receipt=json.loads((tmp/"tec-candidate-receipt.json").read_bytes())
    evidence=json.loads((delivery/"evidence.json").read_bytes())
    assert receipt["head"]==SOURCE==git(ROOT,"rev-parse","HEAD") and receipt["conclusion"]=="locally-verified-ci"
    assert evidence["app_commit"]==receipt["checkout"]
    assert receipt["tree"]==receipt["source_tree"]==git(ROOT,"rev-parse","HEAD^{tree}")
    manifest=delivery/"manifest.json";archive=delivery/NAME
    trusted=digest(manifest);assert trusted==evidence["manifest_sha256"]
    assert digest(archive)==evidence["zip_sha256"] and archive.stat().st_size==evidence["zip_size"]
    sys.path.insert(0,str(ROOT/"af-reviewed-source/scripts"))
    import windows_dist as w
    import render_windows_installer as installer
    p=dict(w.read_json(ROOT/"distribution/app-dist.candidate.json"),app_id=APP_ID,installer_guid="dd14f6d9-3499-44ca-aa25-3b4169d7d12d",version=VERSION,display_name="時間の見積もりの甘さチェッカー 評価版",rollback_policy="compatible")
    w.validate_profile(p)
    m=w.read_json(manifest);w.inspect_package(p,m,archive,"0.0.0")
    # The existing .NET application payload is unchanged; no separate native CRT files added.
    with zipfile.ZipFile(archive) as z:
        assert not any(Path(n).name.lower().startswith(("vcruntime","msvcp","api-ms-win-crt","ucrtbase","python3")) for n in z.namelist()),"Unexpected separately bundled runtime"
    work=tmp/"tec-network-setup-work";work.mkdir()
    payload=work/"payload";payload.mkdir()
    (payload/"initial").mkdir();(payload/"af-tools").mkdir()
    csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    compiler=Path(os.environ["ProgramFiles(x86)"])/"Inno Setup 6/ISCC.exe"
    assert csc.is_file() and compiler.is_file()
    launcher=payload/"AFLauncher.exe"
    run([csc,"/nologo","/codepage:65001","/target:winexe","/reference:System.Windows.Forms.dll","/reference:System.Drawing.dll","/reference:System.Web.Extensions.dll","/win32icon:"+str(ROOT/"desktop/app.ico"),"/out:"+str(launcher),ROOT/"distribution/OwnerPreviewLauncher.cs"])
    shutil.copy2(launcher,payload/"Maintenance.exe")
    helper=payload/"af-runtime-prepare.exe"
    run([csc,"/nologo","/target:exe","/reference:System.IO.Compression.dll","/reference:System.IO.Compression.FileSystem.dll","/out:"+str(helper),ROOT/"distribution/RuntimeBridge.cs"])
    for name in ["af-update-worker.exe","af-preview-feed.exe"]:shutil.copy2(helper,payload/name)
    af=ROOT/"af-reviewed-source/scripts"
    scripts=["windows_dist.py","windows_update_core.py","windows_update_worker.py","windows_public_feed.py"]
    for name in scripts:shutil.copy2(af/name,payload/"af-tools"/name)
    shutil.copy2(ROOT/"af-license-record/LICENSES/AF-WINDOWS-MIT.txt",payload/"AF-WINDOWS-MIT.txt")
    (payload/"app-dist.json").write_text(json.dumps(p),encoding="utf-8")
    shutil.copy2(manifest,payload/"initial/manifest.json");shutil.copy2(archive,payload/"initial"/NAME)
    notices=payload/"third-party-notices";notices.mkdir()
    shutil.copy2(ROOT/"distribution/NETWORK_SETUP_NOTICE.txt",notices/"NETWORK_SETUP_NOTICE.txt")
    shutil.copy2(payload/"AF-WINDOWS-MIT.txt",notices/"AF-WINDOWS-MIT.txt")
    index=[]
    for x in sorted(compiler.parent.iterdir()):
        if x.is_file() and "license" in x.name.lower() and x.suffix.lower() in (".txt",".rtf",".html"):
            dst=notices/("Inno-license-"+str(len(index)+1)+x.suffix.lower());shutil.copy2(x,dst);index.append({"file":dst.name,"origin":x.name,"sha256":digest(dst)})
    assert index
    (notices/"INDEX.json").write_text(json.dumps(index,indent=2),encoding="utf-8")
    names=sorted(x.relative_to(payload).as_posix() for x in payload.rglob("*") if x.is_file())
    assert not any(n.startswith(RUNTIME+"/") or n.lower().endswith(".dll") for n in names)
    iss=work/"network.iss"
    installer.render(dict(p,exe="AFLauncher.exe"),iss,build_root=payload,allowlist=names,bootstrap_sha256=trusted)
    text=iss.read_text(encoding="utf-8-sig")
    def replace(a,b):
        nonlocal text
        assert text.count(a)==1,a
        text=text.replace(a,b)
    replace("[Setup]\n","[Setup]\nSetupIconFile="+str(ROOT/"desktop/app.ico")+"\nLicenseFile="+str(ROOT/"distribution/NETWORK_SETUP_NOTICE.txt")+"\n")
    replace('Source: "{#PublishDir}\\af-runtime-prepare.exe"; DestDir: "{app}"; Flags: ignoreversion',
        'Source: "{#PublishDir}\\af-runtime-prepare.exe"; Flags: dontcopy')
    replace("[Icons]\n",'Source: "{tmp}\\tec-python-runtime\\*"; DestDir: "{app}\\'+RUNTIME+'"; Flags: external ignoreversion; ExternalSize: 35000000\n[Icons]\nName: "{app}\\記録フォルダー"; Filename: "{localappdata}\\TimeEstimateChecker\\data"; Check: CreateRecordsShortcut\n')
    replace("[Code]\n","[Code]\nfunction CreateRecordsShortcut: Boolean;\nbegin\n  Result := not FileExists(ExpandConstant('{app}\\記録フォルダー.lnk'));\nend;\n")
    replace("DisableDirPage=no","DisableDirPage=auto\nUsePreviousAppDir=yes\nUsePreviousTasks=yes")
    hook="function PrepareToInstall(var NeedsRestart: Boolean): String;"
    replace(hook,"procedure InitializeWizard;\nvar Existing: String;\nbegin\n  if RegQueryStringValue(HKCU,'Software\\AppFactoryApps\\"+APP_ID+"','InstallDir',Existing) then\n    WizardForm.DirEdit.Text := Existing;\nend;\nfunction CheckInstallTarget(var NeedsRestart: Boolean): String;")
    step="procedure CurStepChanged(CurStep: TSetupStep);"
    replace(step,"""function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer;
begin
  Result := CheckInstallTarget(NeedsRestart);
  if Result<>'' then begin Log('Install target rejected: '+Result); Exit; end;
  Log('Downloading pinned official Python archive');
  Result := '公式Pythonランタイムの取得・検証に失敗しました。インストール先の変更前に停止しました。';
  try
    ExtractTemporaryFile('af-runtime-prepare.exe');
    DownloadTemporaryFile('"""+URL+"""','tec-python.zip','"""+PIN+"""',nil);
    if not Exec(ExpandConstant('{tmp}\\af-runtime-prepare.exe'),
      '"'+ExpandConstant('{tmp}\\tec-python.zip')+'" "'+ExpandConstant('{tmp}\\tec-python-runtime')+'"',
      ExpandConstant('{tmp}'),SW_HIDE,ewWaitUntilTerminated,Code) then begin Log('Runtime helper launch failed'); Exit; end;
    Log('Runtime helper exit: '+IntToStr(Code));
    if Code<>0 then Exit;
    Result := '';
  except
    Log('Runtime preparation exception: '+GetExceptionMessage);
    Result := '公式Pythonランタイムの取得・検証に失敗しました。接続を確認してください。';
  end;
end;
"""+step)
    anchor="    if BootstrapExit<>0 then RaiseException('Bootstrap failed. Existing data retained; inspect recovery status.');"
    replace(anchor,anchor+"\n"+
        "    if not Exec(ExpandConstant('{app}\\AFLauncher.exe'), '--apply-bundled "+trusted+"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, BootstrapExit) then RaiseException('Update could not start; existing data retained.');\n"+
        "    if BootstrapExit<>0 then RaiseException('Update not applied; existing data retained. Open maintenance to inspect.');")
    iss.write_text(text,encoding="utf-8-sig")
    out=work/"out";out.mkdir()
    run([compiler,"/DPublishDir="+str(payload),"/DOutputDirPath="+str(out),iss],timeout=180)
    setup=out/(APP_ID+"-Setup.exe");assert setup.is_file()
    # Negative runtime preparation test: wrong hash must not even create an output directory.
    bad=work/"wrong-runtime.zip";bad.write_bytes(b"not a runtime")
    reject=work/"reject";run([helper,bad,reject],expected=2);assert not reject.exists()
    install=local/"Programs"/"TEC network runtime fixture"
    managed=local/APP_ID/"managed";data=local/"TimeEstimateChecker"/"data"
    assert not install.exists() and not managed.parent.exists() and not data.parent.exists()
    data.mkdir(parents=True);canary=data/"synthetic-canary.txt";canary.write_bytes(b"network-runtime")
    old_setup=old/"TimeEstimateChecker-Preview-Setup-0.6.18.exe"
    for path,expected in ((old_setup,OLD_SHA),(old/"manifest.json",OLD_MANIFEST),(old/NAME,OLD_ZIP)):
        actual=digest(path)
        assert len(expected)==64 and actual==expected, f"{path.name}: expected {expected}, actual {actual}"
    def setup_run(exe,first=False):
        log=work/("setup-"+uuid.uuid4().hex+".log")
        try:run([exe,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/LOG="+str(log)]+(["/DIR="+str(install),"/TASKS=desktopicon"] if first else []),timeout=360)
        except Exception:
            if log.exists():print(log.read_text(encoding="utf-8-sig",errors="replace")[-16000:])
            raise
    profile=install/"app-dist.json"
    target_profile=work/"new-target-profile.json";target_profile.write_text(json.dumps(p),encoding="utf-8")
    def worker(cmd,*args,expected=0,target=None):
        return run([install/"af-update-worker.exe","--profile",target or profile,"--managed-root",managed,cmd,*args],expected=expected,timeout=150)
    def state():return json.loads(worker("status"))
    def app(v):return managed/"versions"/v/"TimeEstimateChecker.exe"
    def verify():
        assert state()["active"]==VERSION and state()["high_water"]==VERSION
        for n in names:
            if n!="af-runtime-prepare.exe":assert digest(install/n)==digest(payload/n),n
        assert not (install/"af-runtime-prepare.exe").exists()
        rt=install/RUNTIME
        assert (rt/"LICENSE.txt").is_file()
        run([rt/"python.exe","-I","-B","-c","import sys; assert sys.version_info[:3]==(3,14,11)"])
        assert canary.read_bytes()==b"network-runtime"
        run([install/"af-preview-feed.exe","--help"])
    def fixture():
        path=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex);path.mkdir();return path
    def uninstall():
        run([next(install.glob("unins*.exe")),"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART"],timeout=180)
        for _ in range(60):
            if not install.exists() or not any(install.iterdir()):break
            time.sleep(1)
        assert not install.exists() or not any(install.iterdir())
        assert canary.read_bytes()==b"network-runtime"
    setup_run(old_setup,True);assert state()["active"]==PREVIOUS
    prior=fixture();run([app(PREVIOUS),"--smoke-restart-start",prior],timeout=45)
    worker("apply","--manifest",manifest,"--archive",archive,"--trusted-manifest-sha256","0"*64,"--confirm",expected=2,target=target_profile)
    assert state()["active"]==PREVIOUS
    worker("apply","--manifest",manifest,"--archive",archive,"--trusted-manifest-sha256",trusted,"--confirm",target=target_profile)
    assert state()["active"]==VERSION and state()["previous"]==PREVIOUS
    run([app(VERSION),"--smoke-restart-finish",prior],timeout=45)
    run([app(VERSION),"--af-update-request-smoke"],expected=44881,timeout=90)
    worker("rollback","--confirm");assert state()["active"]==PREVIOUS
    uninstall();assert managed.parent==local/APP_ID and not any(x.is_symlink() for x in managed.parent.rglob("*"));shutil.rmtree(managed.parent)
    setup_run(old_setup,True);assert state()["active"]==PREVIOUS
    prior=fixture();run([app(PREVIOUS),"--smoke-restart-start",prior],timeout=45)
    setup_run(setup);verify();assert state()["previous"]==PREVIOUS
    run([app(VERSION),"--smoke-restart-finish",prior],timeout=45)
    run([app(VERSION),"--smoke-dual-desktop"],timeout=100)
    # Real public feed through the source-only bridge; published predecessor bytes are fixed (candidate is not published).
    feed=work/"feed.json";feed.write_text(json.dumps({"schema_version":1,"owner":"moyashimisosoup","repo":"time-estimate-checker","channel":"preview"}))
    old_profile=work/"old-profile.json";old_profile.write_text(json.dumps(dict(p,version="0.6.17")))
    cmd=[install/"af-preview-feed.exe","--profile",old_profile,"--feed",feed]
    run(cmd+["check","--current-version","0.6.16"],expected=2)
    offer=json.loads(run(cmd+["check","--current-version","0.6.16","--confirm-network"],timeout=90))
    assert offer["version"]=="0.6.18" and offer["manifest"]["sha256"]==PUBLIC_MANIFEST
    public_profile=work/"public-profile.json";public_profile.write_text(json.dumps(dict(p,version=PREVIOUS)))
    downloaded=work/"public-0618"
    run(cmd+["download","--version","0.6.18","--trusted-manifest-sha256",PUBLIC_MANIFEST,"--output",downloaded,"--confirm-network"],timeout=90,expected=2)
    assert not downloaded.exists()
    public_cmd=[install/"af-preview-feed.exe","--profile",public_profile,"--feed",feed]
    run(public_cmd+["download","--version","0.6.18","--trusted-manifest-sha256",PUBLIC_MANIFEST,"--output",downloaded,"--confirm-network"],timeout=220)
    assert digest(downloaded/NAME)==PUBLIC_ZIP and digest(downloaded/"manifest.json")==PUBLIC_MANIFEST
    worker("rollback","--confirm");assert state()["active"]==PREVIOUS and state()["high_water"]==VERSION
    worker("rollback","--confirm");verify()
    setup_run(setup);verify();uninstall()
    assert managed.parent==local/APP_ID and not any(x.is_symlink() for x in managed.parent.rglob("*"))
    shutil.rmtree(managed.parent)
    setup_run(setup,True);verify();run([app(VERSION),"--smoke-dual-desktop"],timeout=100);uninstall()
    deliver=tmp/"tec-network-setup-delivery";deliver.mkdir()
    final=deliver/"TimeEstimateChecker-Preview-Setup-0.6.19.exe";shutil.copy2(setup,final)
    shutil.copytree(notices,deliver/"third-party-notices")
    data={"version":VERSION,"status":"network-setup-evaluated-not-public","app_source":SOURCE,"app_checkout":receipt["checkout"],"app_tree":receipt["tree"],"manifest_sha256":trusted,"app_zip_sha256":digest(archive),"setup_sha256":digest(final),"setup_size":final.stat().st_size,"runtime_url":URL,"runtime_sha256":PIN,"source_only_payload":names,"compiler_sha256":digest(compiler),"passed":["wrong runtime hash refused before extraction","official runtime download + preflight","previous "+PREVIOUS+" app-only apply and wrong digest refusal, rollback, update request","previous "+PREVIOUS+" Setup upgrade","actual dual desktop","anonymous public feed check and download via bridge","rollback/switch-back","same-version reinstall","fresh install","uninstall retains data"],"remaining":["public exact asset verification","physical Windows"]}
    (deliver/"evidence.json").write_text(json.dumps(data,indent=2),encoding="utf-8")
    print(json.dumps(data,ensure_ascii=True))
if __name__=="__main__":main()
