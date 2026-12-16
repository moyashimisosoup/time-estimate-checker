"""Build notice-complete Setup candidate from the frozen app-only and original CI Setup.
Hosted synthetic Windows only. No release or public upload.
"""
import json,os,shutil,sys,tempfile,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tests"))
from distribution_evaluation import hosted_gate,audit,run,digest
sys.path.insert(0,str(ROOT/"distribution"))
from publish_github_preview import valid_receipt
def main():
    hosted_gate();audit()
    temp=Path(os.environ["RUNNER_TEMP"]);local=Path(os.environ["LOCALAPPDATA"])
    old=temp/"tec-frozen-delivery";review=temp/"tec-frozen-notices"
    receipt=valid_receipt(json.loads((ROOT/"distribution/preview-release-request.json").read_bytes()))
    original=old/"TimeEstimateChecker-Preview-Setup-0.6.16.exe"
    assert digest(original)=="abc2bfb44099a2bad25770f0ee6731889f810e0ffe34afe4f3017baf9f8f829a"
    name="timeestimatechecker-preview-update.zip"
    assert digest(old/"manifest.json")==receipt["manifest_sha256"]
    assert digest(old/name)==receipt["zip_sha256"]
    e=json.loads((old/"evidence.json").read_bytes())
    assert e["app_commit"]==receipt["checkout"] and e["setup_sha256"]==digest(original)
    inv=json.loads((review/"inventory.json").read_bytes())
    assert set(inv["missing"])=={"pyinstaller"}
    assert any(x["name"]=="CPython" and x["version"]=="3.12.10" for x in inv["tools"])
    assert any(x["name"]=="pyinstaller" and x["version"]=="6.22.3" for x in inv["python"])
    sys.path.insert(0,str(ROOT/"af-reviewed-source/scripts"))
    import render_windows_installer as installer
    import windows_dist as w
    appid="timeestimatechecker-preview"
    install=local/"Programs"/"TEC setup notice evaluation"
    managed=local/appid/"managed";data=local/"TimeEstimateChecker"/"data"
    assert not install.exists() and not managed.parent.exists() and not data.parent.exists()
    data.mkdir(parents=True);canary=data/"synthetic-canary.txt";canary.write_bytes(b"setup-notice")
    work=temp/"tec-setup-notice-build";work.mkdir()
    payload=work/"payload";payload.mkdir()
    def install_setup(exe,first=False):
        log=work/("setup-"+uuid.uuid4().hex+".log")
        try:run([exe,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/LOG="+str(log)]+(["/DIR="+str(install),"/TASKS=desktopicon"] if first else []),timeout=240)
        except Exception:
            if log.exists():print(log.read_text(encoding="utf-8-sig",errors="replace")[-6000:])
            raise
    install_setup(original,True)
    p=w.read_json(install/"app-dist.json")
    assert p["version"]=="0.6.16" and p["app_id"]==appid
    fixed=["AFLauncher.exe","Maintenance.exe","af-update-worker.exe","af-preview-feed.exe","AF-WINDOWS-MIT.txt","app-dist.json","initial/manifest.json","initial/"+name]
    for n in fixed:
        src=install/n;dst=payload/n;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(src,dst)
    assert digest(payload/"initial/manifest.json")==receipt["manifest_sha256"] and digest(payload/"initial"/name)==receipt["zip_sha256"]
    for key,n in [("TEC_FROZEN_WORKER","af-update-worker.exe"),("TEC_FROZEN_FEED","af-preview-feed.exe")]:
        entry=next(x for x in inv["tools"] if x["name"]==key)
        assert digest(payload/n)==entry["sha256"]
        listing=(review/entry["archive_listing"]).read_text(encoding="utf-8")
        assert "python312.dll" in listing
        # Record the complete actual archive listing for human dependency review.
        print(key+" archive listing:\n"+listing)
    notices=payload/"third-party-notices"
    notices.mkdir()
    # Preserve notice bytes and exact source names in a numbered index.
    # The reviewed renderer's filename policy is not relaxed for metadata names.
    mapping=[]
    def add_notice(src,label):
        suffix=src.suffix.lower()
        if suffix not in (".txt",".rst",".md",".rtf",".html"):suffix=".txt"
        dst=notices/("notice-"+str(len(mapping)+1).zfill(3)+suffix)
        shutil.copy2(src,dst)
        assert digest(dst)==digest(src)
        mapping.append({"installed":dst.name,"original":label,"sha256":digest(dst)})
    for item in inv["files"]:
        n=item["name"];src=review/n
        assert src.is_relative_to(review) and ".." not in Path(n).parts
        assert digest(src)==item["sha256"] and src.stat().st_size==item["size"]
        add_notice(src,n)
    assert any(x["original"].startswith("python-runtime/") for x in mapping)
    assert any(x["original"].startswith("inno/") for x in mapping)
    for n in ["CPython-3.12.10-license.rst","PyInstaller-6.22.3-COPYING.txt"]:
        add_notice(ROOT/"distribution/notices"/n,"upstream/"+n)
    sources=json.loads((ROOT/"distribution/notices/setup-0616-sources.json").read_text(encoding="utf-8"))
    for item in sources:add_notice(ROOT/"distribution/notices"/item["name"],item["repo"]+"@"+item["ref"]+"/"+item["path"])
    assert "OpenSSL" in (ROOT/"distribution/notices/CPython-3.12.10-license.rst").read_text(encoding="utf-8")
    # Present downstream CRT restrictions for affirmative acceptance before installation.
    terms=ROOT/"distribution/notices/SETUP-PREVIEW-TERMS.txt"
    add_notice(terms,"SETUP-PREVIEW-TERMS.txt")
    add_notice(payload/"AF-WINDOWS-MIT.txt","AF-WINDOWS-MIT.txt")
    compiler=Path(os.environ["ProgramFiles(x86)"])/"Inno Setup 6"/"ISCC.exe"
    assert compiler.is_file()
    current_files=[x for x in compiler.parent.iterdir() if x.is_file() and "license" in x.name.lower() and x.suffix.lower() in (".txt",".rtf",".html")]
    assert current_files
    for x in sorted(current_files):add_notice(x,"inno-current/"+x.name)
    (notices/"INDEX.json").write_text(json.dumps(mapping,ensure_ascii=False,indent=2),encoding="utf-8")
    (notices/"README.txt").write_text("Unsigned preview. Original application and frozen worker/feed are unchanged. INDEX.json maps the numbered, byte-identical license files to the original component/version and filename. Inno Setup compiler is not distributed.\n"+"\n".join(x["installed"]+" : "+x["original"] for x in mapping)+"\n",encoding="utf-8")
    names=fixed+sorted(x.relative_to(payload).as_posix() for x in notices.rglob("*") if x.is_file())
    iss=work/"setup.iss"
    trusted=receipt["manifest_sha256"]
    installer.render(dict(p,exe="AFLauncher.exe"),iss,build_root=payload,allowlist=names,bootstrap_sha256=trusted)
    text=iss.read_text(encoding="utf-8-sig")
    assert text.count("[Setup]\n")==1
    text=text.replace("[Setup]\n","[Setup]\nLicenseFile="+str(terms)+"\n")
    anchor="    if BootstrapExit<>0 then RaiseException('Bootstrap failed. Existing data retained; inspect recovery status.');"
    assert text.count(anchor)==1
    text=text.replace(anchor,anchor+"\n"+
        "    if not Exec(ExpandConstant('{app}\\AFLauncher.exe'), '--apply-bundled "+trusted+"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, BootstrapExit) then RaiseException('Update could not start; existing data retained.');\n"+
        "    if BootstrapExit<>0 then RaiseException('Update not applied; existing data retained. Open maintenance to inspect.');")
    text=text.replace("[Icons]\n",'[Icons]\nName: "{app}\\記録フォルダー"; Filename: "{localappdata}\\TimeEstimateChecker\\data"; Check: CreateRecordsShortcut\nName: "{app}\\ライセンス通知"; Filename: "{app}\\third-party-notices"\n')
    text=text.replace("[Code]\n","[Code]\nfunction CreateRecordsShortcut: Boolean;\nbegin\n  Result := not FileExists(ExpandConstant('{app}\\記録フォルダー.lnk'));\nend;\n")
    assert text.count("DisableDirPage=no")==1
    text=text.replace("DisableDirPage=no","DisableDirPage=auto\nUsePreviousAppDir=yes\nUsePreviousTasks=yes")
    hook="function PrepareToInstall(var NeedsRestart: Boolean): String;"
    assert text.count(hook)==1
    text=text.replace(hook,"procedure InitializeWizard;\nvar Existing: String;\nbegin\n  if RegQueryStringValue(HKCU,'Software\\AppFactoryApps\\"+appid+"','InstallDir',Existing) then\n    WizardForm.DirEdit.Text := Existing;\nend;\n"+hook)
    iss.write_text(text,encoding="utf-8-sig")
    out=work/"out";out.mkdir()
    run([compiler,"/DPublishDir="+str(payload),"/DOutputDirPath="+str(out),iss],timeout=180)
    setup=out/(appid+"-Setup.exe");assert setup.is_file()
    def verify():
        for n in names:assert digest(install/n)==digest(payload/n),n
        state=json.loads(run([install/"af-update-worker.exe","--profile",install/"app-dist.json","--managed-root",managed,"status"]))
        assert state["active"]=="0.6.16" and state["high_water"]=="0.6.16"
        assert canary.read_bytes()==b"setup-notice"
    install_setup(setup);verify()
    run([managed/"versions/0.6.16/TimeEstimateChecker.exe","--smoke-dual-desktop"],timeout=100)
    def uninstall():
        run([next(install.glob("unins*.exe")),"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART"],timeout=180)
        import time
        for _ in range(60):
            if not install.exists() or not any(install.iterdir()):break
            time.sleep(1)
        assert not install.exists() or not any(install.iterdir())
        assert canary.read_bytes()==b"setup-notice"
    uninstall()
    assert managed.parent==local/appid and not any(x.is_symlink() for x in managed.parent.rglob("*"))
    shutil.rmtree(managed.parent)
    install_setup(setup,True);verify();uninstall()
    deliver=temp/"tec-setup-notice-candidate";deliver.mkdir()
    output=deliver/"TimeEstimateChecker-Preview-Setup-0.6.16.exe";shutil.copy2(setup,output)
    evidence={"status":"review-required-not-public","setup_sha256":digest(output),"setup_size":output.stat().st_size,"app_zip_sha256":receipt["zip_sha256"],"manifest_sha256":trusted,"original_setup_sha256":digest(original),"compiler_sha256":digest(compiler),"installed_notices":[{"name":n,"sha256":digest(payload/n)} for n in names if n.startswith("third-party-notices/")],"frozen_tools":{n:digest(payload/n) for n in fixed},"passed":["same-version Setup","fresh Setup","actual dual WebView2","notice installation and exact hashes","uninstall data retention"],"remaining":["human review of exact frozen archive components and applicable redistribution terms","public Setup authorization review","owner PC"]}
    (deliver/"evidence.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
    shutil.copytree(notices,deliver/"third-party-notices")
    print(json.dumps(evidence,ensure_ascii=True))
if __name__=="__main__":main()
