"""Hosted-only real public 0.6.15 -> public 0.6.16 via actual anonymous feed.
No public release changes, production install or bypass of update integrity.
"""
import json
import os
import sys
import tempfile
import uuid
from pathlib import Path
from distribution_evaluation import hosted_gate,run,digest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"distribution"))
from review_preview_0616 import fetch_old,OLD_MANIFEST,OLD_ZIP,OLD_SIZE,NAME
from publish_github_preview import valid_receipt

def main():
    hosted_gate()
    assert not os.environ.get("GH_TOKEN") and not os.environ.get("GITHUB_TOKEN")
    tmp=Path(os.environ["RUNNER_TEMP"])
    local=Path(os.environ["LOCALAPPDATA"])
    old_setup=tmp/"tec-public-old"/"TimeEstimateChecker-Preview-Setup-0.6.13.exe"
    assert digest(old_setup)=="cd54f2338f4ce3b1edf3e1326ec50f77de520571954c3bb0acf18e7187df943a"
    receipt=valid_receipt(json.loads((ROOT/"distribution/preview-release-request.json").read_bytes()))
    pinned=valid_receipt(json.loads((ROOT/"distribution/preview-0616-review.json").read_bytes()),review_only=True)
    assert receipt==dict(pinned,approved_app_only=True)
    assert receipt["version"]=="0.6.16" and receipt["source"]=="2525b8b0cea18c5fe0e95ed319abb5335ff6098f"
    candidate=tmp/"tec-public-0616"
    manifest=candidate/"manifest.json";archive=candidate/NAME
    public=tmp/"tec-public-0615";public.mkdir()
    fetch_old("manifest.json",public/"manifest.json",307,OLD_MANIFEST)
    fetch_old(NAME,public/NAME,OLD_SIZE,OLD_ZIP)
    appid="timeestimatechecker-preview"
    install=local/"Programs"/"TEC public predecessor fixture"
    managed=local/appid/"managed"
    data=local/"TimeEstimateChecker"/"data"
    assert not install.exists() and not managed.parent.exists() and not data.parent.exists()
    data.mkdir(parents=True)
    canary=data/"synthetic-canary.txt";canary.write_bytes(b"synthetic-0616")
    run([old_setup,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/DIR="+str(install)],timeout=240)
    profile=install/"app-dist.json"
    p=json.loads(profile.read_text(encoding="utf-8-sig"))
    assert p["version"]=="0.6.13" and p["app_id"]==appid
    def worker(pf,cmd,*args,expected=0):
        return run([install/"af-update-worker.exe","--profile",pf,"--managed-root",managed,cmd,*args],expected=expected,timeout=180)
    def state():return json.loads(worker(profile,"status"))
    def app(v):return managed/"versions"/v/"TimeEstimateChecker.exe"
    def fixture():
        path=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex);path.mkdir();return path
    def apply(version,folder,expected_hash):
        target=tmp/("tec-profile-"+version+".json")
        target.write_text(json.dumps(dict(p,version=version)),encoding="utf-8")
        worker(target,"apply","--manifest",folder/"manifest.json","--archive",folder/NAME,"--trusted-manifest-sha256",expected_hash,"--confirm")
        assert state()["active"]==version and state()["high_water"]==version
        return target
    assert state()["active"]=="0.6.13"
    apply("0.6.15",public,OLD_MANIFEST)
    # Actual public ZIP has been applied, not rebuilt from source.
    # Discover the new release from the real anonymous fixed GitHub feed.
    feed=tmp/"tec-public-feed.json"
    feed.write_text(json.dumps({"schema_version":1,"owner":"moyashimisosoup","repo":"time-estimate-checker","channel":"preview"}),encoding="utf-8")
    tool=install/"af-preview-feed.exe"
    offer=json.loads(run([tool,"--profile",profile,"--feed",feed,"check","--current-version","0.6.15","--confirm-network"],timeout=90))
    assert offer["status"]=="candidate" and offer["version"]=="0.6.16"
    assert offer["manifest"]["sha256"]==receipt["manifest_sha256"] and offer["archive"]["sha256"]==receipt["zip_sha256"]
    target=tmp/"tec-public-target.json";target.write_text(json.dumps(dict(p,version="0.6.16")),encoding="utf-8")
    result=json.loads(run([tool,"--profile",target,"--feed",feed,"download","--version","0.6.16","--trusted-manifest-sha256",receipt["manifest_sha256"],"--output",candidate,"--confirm-network"],timeout=220))
    assert result["status"]=="downloaded-and-checked" and result["version"]=="0.6.16"
    assert digest(manifest)==receipt["manifest_sha256"] and digest(archive)==receipt["zip_sha256"]
    assert archive.stat().st_size==receipt["zip_size"]
    launcher_hash=digest(install/"AFLauncher.exe")
    first=fixture()
    run([app("0.6.15"),"--smoke-restart-start",first],timeout=45)
    target=tmp/"tec-bad-target.json";target.write_text(json.dumps(dict(p,version="0.6.16")),encoding="utf-8")
    worker(target,"apply","--manifest",manifest,"--archive",archive,"--trusted-manifest-sha256","0"*64,"--confirm",expected=2)
    assert state()["active"]=="0.6.15" and state()["pending"] is None
    apply("0.6.16",candidate,receipt["manifest_sha256"])
    assert state()["previous"]=="0.6.15"
    run([app("0.6.16"),"--smoke-restart-finish",first],timeout=45)
    run([app("0.6.16"),"--smoke-dual-desktop"],timeout=100)
    second=fixture()
    run([app("0.6.16"),"--smoke-restart-start",second],timeout=45)
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.15" and state()["high_water"]=="0.6.16"
    run([app("0.6.15"),"--smoke-restart-finish",second],timeout=45)
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.16" and state()["high_water"]=="0.6.16"
    assert digest(install/"AFLauncher.exe")==launcher_hash and canary.read_bytes()==b"synthetic-0616"
    print("LIVE PUBLIC 0.6.16 PASS: anonymous feed discovery and download, actual public 0.6.15 -> 0.6.16 apply, wrong hash refusal, record compatibility both directions, high-water, launcher unchanged.")
    # Retain the prepared workset journal across rollback, verify on return.
    ws=fixture()
    run([app("0.6.16"),"--smoke-worksets-start",ws],timeout=90)
    mirror=ws/"worksets.local.json";original=digest(mirror)
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.15" and state()["high_water"]=="0.6.16"
    run([app("0.6.15"),"--smoke-restart-finish",ws],timeout=45)
    assert digest(mirror)==original
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.16" and state()["high_water"]=="0.6.16"
    run([app("0.6.16"),"--smoke-worksets-verify",ws],timeout=90)
    restored=json.loads(mirror.read_text(encoding="utf-8"))
    assert restored["worksets"]["intent"] is None and len(restored["worksets"]["links"])==1
    assert restored["timer"]["records"][0]["id"]=="fixture-record"
    assert canary.read_bytes()==b"synthetic-0616"
    print("LIVE PUBLIC 0.6.16 PASS: real rollback/switch-back, workset journal and missing-sidecar restoration, data canary.")
if __name__=="__main__":main()
