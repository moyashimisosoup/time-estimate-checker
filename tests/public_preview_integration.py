"""Disposable hosted Windows test of the real anonymous public release.
Existing 0.6.13 is installed only as a CI fixture. The upgrade uses no Setup.
"""
import json,os,sys,tempfile,uuid
from pathlib import Path
from distribution_evaluation import hosted_gate,run,digest

def main():
    hosted_gate()
    local=Path(os.environ["LOCALAPPDATA"])
    tmp=Path(os.environ["RUNNER_TEMP"])
    old=tmp/"tec-public-old"/"TimeEstimateChecker-Preview-Setup-0.6.13.exe"
    assert digest(old)=="cd54f2338f4ce3b1edf3e1326ec50f77de520571954c3bb0acf18e7187df943a"
    appid="timeestimatechecker-preview"
    install=local/"Programs"/"TEC public update fixture"
    managed=local/appid/"managed"
    data=local/"TimeEstimateChecker"/"data"
    assert not install.exists() and not managed.parent.exists() and not data.parent.exists()
    data.mkdir(parents=True)
    canary=data/"synthetic-canary.txt";canary.write_text("synthetic",encoding="ascii")
    run([old,"/VERYSILENT","/SUPPRESSMSGBOXES","/NORESTART","/LANG=japanese","/DIR="+str(install)],timeout=240)
    profile=install/"app-dist.json"
    p=json.loads(profile.read_text(encoding="utf-8-sig"))
    assert p["version"]=="0.6.13" and p["app_id"]==appid
    feed=tmp/"tec-public-feed.json"
    feed.write_text(json.dumps({"schema_version":1,"owner":"moyashimisosoup","repo":"time-estimate-checker","channel":"preview"}),encoding="utf-8")
    def worker(pf,cmd,*args,expected=0):
        return run([install/"af-update-worker.exe","--profile",pf,"--managed-root",managed,cmd,*args],expected=expected,timeout=180)
    def state():
        return json.loads(worker(profile,"status"))
    def app(v):
        return managed/"versions"/v/"TimeEstimateChecker.exe"
    assert state()["active"]=="0.6.13"
    fixture=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex);fixture.mkdir()
    run([app("0.6.13"),"--smoke-restart-start",fixture],timeout=45)
    tool=install/"af-preview-feed.exe"
    # The exact frozen public feed performs real anonymous GitHub requests.
    assert not os.environ.get("GH_TOKEN") and not os.environ.get("GITHUB_TOKEN")
    offer=json.loads(run([tool,"--profile",profile,"--feed",feed,"check","--current-version","0.6.13","--confirm-network"],timeout=60))
    # Only the separately reviewed, explicitly authorized release receipt
    # supplies the expected manifest/archive digests. Never trust the offer
    # alone or calculate expectations from the downloaded bytes.
    receipt=json.loads((Path(__file__).resolve().parents[1]/"distribution/preview-release-request.json").read_text(encoding="utf-8"))
    assert receipt["version"]=="0.6.15" and receipt["approved_app_only"] is True
    assert receipt["source"]=="da2d9c962292d8e1ee9b8e541b2bbb470c4ff957"
    h=receipt["manifest_sha256"];z=receipt["zip_sha256"]
    import re
    assert re.fullmatch(r"[0-9a-f]{64}",h) and re.fullmatch(r"[0-9a-f]{64}",z)
    assert offer["status"]=="candidate" and offer["version"]=="0.6.15"
    assert offer["manifest"]["sha256"]==h and offer["archive"]["sha256"]==z
    target=tmp/"tec-public-target.json";p["version"]="0.6.15";target.write_text(json.dumps(p),encoding="utf-8")
    out=tmp/"tec-public-payload"
    result=json.loads(run([tool,"--profile",target,"--feed",feed,"download","--version","0.6.15","--trusted-manifest-sha256",offer["manifest"]["sha256"],"--output",out,"--confirm-network"],timeout=220))
    assert result["status"]=="downloaded-and-checked" and result["version"]=="0.6.15"
    assert digest(out/"manifest.json")==h and digest(out/(appid+"-update.zip"))==z
    assert (out/(appid+"-update.zip")).stat().st_size==receipt["zip_size"]
    assert state()["active"]=="0.6.13"
    worker(target,"apply","--manifest",out/"manifest.json","--archive",out/(appid+"-update.zip"),"--trusted-manifest-sha256","0"*64,"--confirm",expected=2)
    assert state()["active"]=="0.6.13"
    worker(target,"apply","--manifest",out/"manifest.json","--archive",out/(appid+"-update.zip"),"--trusted-manifest-sha256",h,"--confirm")
    assert state()["active"]=="0.6.15" and state()["previous"]=="0.6.13"
    run([app("0.6.15"),"--smoke-restart-finish",fixture],timeout=45)
    run([app("0.6.15"),"--smoke-dual-desktop"],timeout=100)
    assert canary.read_text(encoding="ascii")=="synthetic" and app("0.6.13").is_file()
    print("LIVE PUBLIC PREVIEW PASS: anonymous fixed GitHub feed, exact asset hashes, wrong digest refused, 0.6.13 to 0.6.15 app-only apply, record restored, new UI/policy smoke, old version retained")
    ws=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex);ws.mkdir()
    run([app("0.6.15"),"--smoke-worksets-start",ws],timeout=90)
    mirror=ws/"worksets.local.json"
    original=digest(mirror)
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.13" and state()["high_water"]=="0.6.15"
    run([app("0.6.13"),"--smoke-restart-finish",ws],timeout=45)
    assert digest(mirror)==original
    # Switch to retained verified new version; do not reapply accepted version.
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.15" and state()["high_water"]=="0.6.15"
    run([app("0.6.15"),"--smoke-worksets-verify",ws],timeout=90)
    restored=json.loads(mirror.read_text(encoding="utf-8"))
    assert restored["worksets"]["intent"] is None and len(restored["worksets"]["links"])==1
    assert restored["timer"]["records"][0]["id"]=="fixture-record"
    assert canary.read_text(encoding="ascii")=="synthetic"
    print("LIVE PUBLIC PREVIEW PASS: real worker rollback/switch-back, journal and missing-sidecar restore, data canary")
if __name__=="__main__":main()
