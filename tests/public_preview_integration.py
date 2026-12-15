"""Disposable hosted Windows test of the real anonymous public release.
Existing 0.6.12 is installed only as a CI fixture. The upgrade uses no Setup.
"""
import json,os,sys,tempfile,uuid
from pathlib import Path
from distribution_evaluation import hosted_gate,run,digest

def main():
    hosted_gate()
    local=Path(os.environ["LOCALAPPDATA"])
    tmp=Path(os.environ["RUNNER_TEMP"])
    old=tmp/"tec-public-old"/"TimeEstimateChecker-Preview-Setup-0.6.12.exe"
    assert digest(old)=="15ddbfab6cdcc534d768de37a2b3fa189377841bd605d967f9e1a3cc24868482"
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
    assert p["version"]=="0.6.12" and p["app_id"]==appid
    feed=tmp/"tec-public-feed.json"
    feed.write_text(json.dumps({"schema_version":1,"owner":"moyashimisosoup","repo":"time-estimate-checker","channel":"preview"}),encoding="utf-8")
    def worker(pf,cmd,*args,expected=0):
        return run([install/"af-update-worker.exe","--profile",pf,"--managed-root",managed,cmd,*args],expected=expected,timeout=180)
    def state():
        return json.loads(worker(profile,"status"))
    def app(v):
        return managed/"versions"/v/"TimeEstimateChecker.exe"
    assert state()["active"]=="0.6.12"
    fixture=Path(tempfile.gettempdir())/("TimeEstimateChecker-restart-"+uuid.uuid4().hex);fixture.mkdir()
    run([app("0.6.12"),"--smoke-restart-start",fixture],timeout=45)
    tool=install/"af-preview-feed.exe"
    # The exact frozen public feed performs real anonymous GitHub requests.
    assert not os.environ.get("GH_TOKEN") and not os.environ.get("GITHUB_TOKEN")
    offer=json.loads(run([tool,"--profile",profile,"--feed",feed,"check","--current-version","0.6.12","--confirm-network"],timeout=60))
    h="86a54eb6842a6a10d93f34c4805b62bc8055ebb8d05cae89c84fe4b133d76272"
    z="4197d8da567fbd839c89f62b8a1177fb06ff33b4769a52246c8376cfa30fb517"
    assert offer["status"]=="candidate" and offer["version"]=="0.6.13"
    assert offer["manifest"]["sha256"]==h and offer["archive"]["sha256"]==z
    target=tmp/"tec-public-target.json";p["version"]="0.6.13";target.write_text(json.dumps(p),encoding="utf-8")
    out=tmp/"tec-public-payload"
    result=json.loads(run([tool,"--profile",target,"--feed",feed,"download","--version","0.6.13","--trusted-manifest-sha256",offer["manifest"]["sha256"],"--output",out,"--confirm-network"],timeout=220))
    assert result["status"]=="downloaded-and-checked" and result["version"]=="0.6.13"
    assert digest(out/"manifest.json")==h and digest(out/(appid+"-update.zip"))==z
    assert state()["active"]=="0.6.12"
    worker(target,"apply","--manifest",out/"manifest.json","--archive",out/(appid+"-update.zip"),"--trusted-manifest-sha256","0"*64,"--confirm",expected=2)
    assert state()["active"]=="0.6.12"
    worker(target,"apply","--manifest",out/"manifest.json","--archive",out/(appid+"-update.zip"),"--trusted-manifest-sha256",h,"--confirm")
    assert state()["active"]=="0.6.13" and state()["previous"]=="0.6.12"
    run([app("0.6.13"),"--smoke-restart-finish",fixture],timeout=45)
    run([app("0.6.13"),"--smoke-dual-desktop"],timeout=100)
    assert canary.read_text(encoding="ascii")=="synthetic" and app("0.6.12").is_file()
    print("LIVE PUBLIC PREVIEW PASS: anonymous fixed GitHub feed, exact asset hashes, wrong digest refused, 0.6.12 to 0.6.13 app-only apply, record restored, new UI/policy smoke, old version retained")
    worker(profile,"rollback","--confirm")
    assert state()["active"]=="0.6.12" and canary.read_text(encoding="ascii")=="synthetic"
    print("LIVE PUBLIC PREVIEW PASS: rollback and data canary")
if __name__=="__main__":main()
