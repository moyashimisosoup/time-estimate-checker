"""Publish only fixed audited APP-038 v0.6.17 artifacts after explicit approval.
No rebuild, no overwrite, no frozen Setup, no vendor runtime redistribution."""
import hashlib,json,os,sys,tempfile,urllib.request,urllib.parse
from pathlib import Path
import publish_github_preview as p

APP={"version":"0.6.17","source":"05903d7aed4257c90a0cd39f13a76884d818ea26","checkout":"9a9f79a8f0875e03a6ba11f2d0d94644722aaa7a","tree":"3a20c2d6779ff201599a5fe795364a469eeaed76","run":49864272035,"artifact":17032450931,"artifact_digest":"ae3180f9242975f1675011d0bbe26ec68993066ad953024ccb30f54ac34e6593","manifest_sha256":"f29028081f16225f03942737dd47e8fe848413f51799a984b2840482147f5ff8","zip_sha256":"2008c7a14d589224df0ee30f655ad20f0125810e756936ff271c73d82c9d970f","zip_size":50532845,"notice_artifact":17030917309,"notice_digest":"9b8f8952a0cfd5d4ebddc5cddb9401e13f592b453a2b6e201d341820254356fd","approved_app_only":True}
SETUP_SOURCE="4c0ac6fbb1c0bc971293fba27d1d71e7baa463a2"
RUN=49932996609
ARTIFACT=17062285178
ARTIFACT_DIGEST="6c9e2eb1d5ad530f5d0c6dd0086b1a8cca4dcff2c23c08e1c1ff589bcdb1fdc6"
SETUP_SHA="a857f2bc9e3dc4daf29d2e3716cc59c1767fd7453a7b4a4e11b76f1f84d2883e"
SETUP_SIZE=51689885
SETUP_NAME="TimeEstimateChecker-Preview-Setup-0.6.17.exe"
APP_TAG="v0.6.17-preview"
SETUP_TAG="setup-v0.6.17-preview"
RUNTIME_URL="https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip"
RUNTIME_SHA="52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"
RECEIPT={"version":"0.6.17","approved_app_only":True,"approved_network_setup":True,"app_source":APP["source"],"app_run":APP["run"],"setup_source":SETUP_SOURCE,"setup_run":RUN,"setup_sha256":SETUP_SHA}
TESTS=["wrong runtime hash refused before extraction","official runtime download + preflight","previous 0.6.16 Setup upgrade","actual dual desktop","anonymous public feed check and download via bridge","rollback/switch-back","same-version reinstall","fresh install","uninstall retains data"]

def gate():
    p.require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")==p.REPO and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_REF")=="refs/heads/release/"+APP_TAG,"wrong release context")
    r=json.loads(Path(__file__).with_name("release-0617-approved.json").read_bytes())
    p.require(r==RECEIPT and r["approved_app_only"] is True and r["approved_network_setup"] is True,"specific approval required")

def setup_payload(work):
    run=p.api("actions/runs/"+str(RUN))
    p.require(run["head_sha"]==SETUP_SOURCE and run["head_branch"]=="ops/network-setup-v0.6.17" and run["event"]=="pull_request" and run["status"]=="completed" and run["conclusion"]=="success" and run["path"].split("@")[0]==".github/workflows/network-setup-0617.yml","wrong Setup run")
    a=p.api("actions/artifacts/"+str(ARTIFACT))
    p.require(a["id"]==ARTIFACT and a["name"]=="tec-network-setup-0617" and not a["expired"] and a["digest"]=="sha256:"+ARTIFACT_DIGEST and a["workflow_run"]["id"]==RUN and a["workflow_run"]["head_sha"]==SETUP_SOURCE,"Setup artifact identity")
    p.gh("run","download",RUN,"-R",p.REPO,"-n","tec-network-setup-0617","-D",work)
    f=work/SETUP_NAME
    p.require(f.stat().st_size==SETUP_SIZE and p.hashfile(f)==SETUP_SHA,"exact Setup bytes")
    e=json.loads((work/"evidence.json").read_bytes())
    expected={"version":"0.6.17","status":"network-setup-evaluated-not-public","app_source":APP["source"],"app_checkout":APP["checkout"],"app_tree":APP["tree"],"manifest_sha256":APP["manifest_sha256"],"app_zip_sha256":APP["zip_sha256"],"setup_sha256":SETUP_SHA,"setup_size":SETUP_SIZE,"runtime_url":RUNTIME_URL,"runtime_sha256":RUNTIME_SHA,"passed":TESTS}
    p.require(all(e.get(k)==v for k,v in expected.items()),"Setup evidence mismatch")
    names=e["source_only_payload"]
    p.require(set(names)=={"AF-WINDOWS-MIT.txt","AFLauncher.exe","Maintenance.exe","af-preview-feed.exe","af-runtime-prepare.exe","af-tools/windows_dist.py","af-tools/windows_public_feed.py","af-tools/windows_update_core.py","af-tools/windows_update_worker.py","af-update-worker.exe","app-dist.json","initial/manifest.json","initial/timeestimatechecker-preview-update.zip","third-party-notices/AF-WINDOWS-MIT.txt","third-party-notices/INDEX.json","third-party-notices/Inno-license-1.txt","third-party-notices/NETWORK_SETUP_NOTICE.txt"},"unexpected outer Setup payload")
    notices=work/"third-party-notices"
    idx=json.loads((notices/"INDEX.json").read_bytes())
    p.require(len(idx)==1 and idx[0]["file"]=="Inno-license-1.txt" and p.hashfile(notices/idx[0]["file"])==idx[0]["sha256"],"Inno notice integrity")
    p.require((notices/"AF-WINDOWS-MIT.txt").stat().st_size>100 and (notices/"NETWORK_SETUP_NOTICE.txt").stat().st_size>100,"missing notices")
    return f

def absent(tag):
    p.require(not p.matching_releases(tag),"release exists: "+tag)
    p.require(not any(x["ref"]=="refs/tags/"+tag for x in p.api("git/matching-refs/tags/"+tag)),"tag exists: "+tag)

def verify(rel,tag,target,files,draft):
    p.require(rel["tag_name"]==tag and rel["target_commitish"]==target and rel["draft"] is draft and rel["prerelease"] is True,"release identity")
    assets=rel["assets"]
    p.require(len(assets)==len(files) and {a["name"] for a in assets}=={f.name for f in files},"asset allowlist")
    for f in files:
        a=next(x for x in assets if x["name"]==f.name)
        p.require(a["state"]=="uploaded" and a["size"]==f.stat().st_size and a["digest"]=="sha256:"+p.hashfile(f),"remote asset mismatch")

def download_verify(tag,f):
    url="https://github.com/"+p.REPO+"/releases/download/"+tag+"/"+f.name
    req=urllib.request.Request(url,headers={"User-Agent":"TEC-public-asset-check/1"})
    with urllib.request.urlopen(req,timeout=90) as r:
        u=urllib.parse.urlparse(r.geturl())
        p.require(u.scheme=="https" and u.hostname in {"github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"} and r.status==200,"unexpected anonymous asset origin")
        h=hashlib.sha256(); size=0
        while True:
            b=r.read(1024*1024)
            if not b:break
            size+=len(b);p.require(size<=f.stat().st_size,"unexpected asset length");h.update(b)
    p.require(size==f.stat().st_size and h.hexdigest()==p.hashfile(f),"anonymous download digest")
    print("Anonymous download verified:",url,flush=True)

def main():
    gate()
    p.require(sys.argv[1:] in ([],["--publish"]),"usage")
    with tempfile.TemporaryDirectory(prefix="tec-0617-publish-") as tmp:
        work=Path(tmp)
        app=p.prepare(p.valid_receipt(APP),work)
        setup=setup_payload(work/"setup")
        packages=[
          (APP_TAG,APP["source"],app,"Time Estimate Checker 0.6.17 preview","Unsigned Windows app-only update. Existing installer can update; verified GitHub SHA-256 integrity, not independent code signing."),
          (SETUP_TAG,SETUP_SOURCE,[setup],"Time Estimate Checker 0.6.17 Windows Setup","Unsigned Windows x64 evaluation installer. Initial install/reinstall requires an internet connection to retrieve the pinned Python.org runtime. Normal timer use is offline-capable. In-app update remains available. Existing records retained in hosted tests; physical Windows acceptance pending. SHA-256: "+SETUP_SHA)]
        for tag,_,_,_,_ in packages:absent(tag)
        print("Both exact assets and notice inventories verified. No pre-existing release or tag.",flush=True)
        if not sys.argv[1:]:return
        for tag,target,files,title,notes in packages:
            p.gh("release","create",tag,*files,"-R",p.REPO,"--draft","--prerelease","--latest=false","--target",target,"--title",title,"--notes",notes)
            draft=p.matching_releases(tag);p.require(len(draft)==1,"draft readback");verify(draft[0],tag,target,files,True)
        # Only make releases public after both complete draft asset checks.
        for tag,target,files,_,_ in packages:
            p.gh("release","edit",tag,"-R",p.REPO,"--draft=false","--prerelease","--latest=false")
            rel=p.api("releases/tags/"+tag);verify(rel,tag,target,files,False)
            ref=p.api("git/ref/tags/"+tag)
            p.require(ref["object"]["type"]=="commit" and ref["object"]["sha"]==target,"wrong published tag")
        # Real HTTP GETs without a GitHub token or login.
        for tag,_,files,_,_ in packages:
            for f in files:download_verify(tag,f)
if __name__=="__main__":main()
