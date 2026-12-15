"""Cloud-only unsigned-preview publisher. Explicit reviewed receipt required.
Never rebuild or replace a published version. No owner keys or real data.
"""
import hashlib,json,os,re,subprocess,sys,tempfile,zipfile
from pathlib import Path,PurePosixPath

REPO="moyashimisosoup/time-estimate-checker"
NAME="timeestimatechecker-preview-update.zip"
KIT="a3c305f207b3dd64a675352b46f4275344d65b3a"
FIELDS={"version","source","checkout","tree","run","artifact","artifact_digest","manifest_sha256","zip_sha256","zip_size","notice_artifact","notice_digest","approved_app_only"}
def require(ok,msg):
    if not ok: raise ValueError(msg)
def hashfile(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def valid_receipt(r, *, review_only=False):
    require(type(r)==dict and set(r)==FIELDS,"receipt fields")
    require(r["approved_app_only"] is (not review_only),"explicit app-only preview approval required" if not review_only else "review receipt must not authorize publication")
    require(re.fullmatch(r"0\.6\.(?:1[3-9]|[2-9][0-9]|[1-9][0-9]{2,4})",r["version"]) is not None,"preview version")
    for k in ("source","checkout","tree"):require(re.fullmatch("[0-9a-f]{40}",r[k]) is not None,k)
    for k in ("artifact_digest","manifest_sha256","zip_sha256","notice_digest"):require(re.fullmatch("[0-9a-f]{64}",r[k]) is not None,k)
    for k in ("run","artifact","notice_artifact","zip_size"):require(type(r[k]) is int and r[k]>0,k)
    require(r["zip_size"]<=512*1024*1024,"zip size")
    return r
def gh(*args):
    return subprocess.check_output(["gh",*map(str,args)],stderr=None)
def api(endpoint):
    return json.loads(gh("api","--hostname","github.com","repos/"+REPO+"/"+endpoint))
def verify_run(r):
    expected_branch={"0.6.13":"evaluation/github-preview-update","0.6.14":"fix/desktop-text-selection","0.6.15":"ops/preview-release-v0.6.15","0.6.16":"ops/preview-release-v0.6.16"}.get(r["version"])
    if r["version"]=="0.6.16":
        pinned=valid_receipt(json.loads(Path(__file__).with_name("preview-0616-review.json").read_bytes()),review_only=True)
        require(pinned["source"]=="2525b8b0cea18c5fe0e95ed319abb5335ff6098f" and pinned["run"]==49557666875,"fixed candidate")
        require(r==dict(pinned,approved_app_only=True),"receipt differs from reviewed candidate")
    require(expected_branch is not None,"version has no reviewed build lane")
    verify_run_identity(r,expected_branch)
def verify_run_identity(r,expected_branch):
    run=api("actions/runs/"+str(r["run"]))
    require(run["head_sha"]==r["source"] and run["head_branch"]==expected_branch and run["event"]=="pull_request" and run["status"]=="completed" and run["conclusion"]=="success" and run["path"].split("@")[0]==".github/workflows/windows-compact-preview.yml","unexpected run")
    for k in ("source","checkout"):
        c=api("git/commits/"+r[k])
        require(c["sha"]==r[k] and c["tree"]["sha"]==r["tree"],"CI source tree")
    for key,dig,name in [("artifact","artifact_digest","time-estimate-checker-compact-preview-"+r["version"]),("notice_artifact","notice_digest","time-estimate-checker-"+r["version"]+"-release-notice-review")]:
        a=api("actions/artifacts/"+str(r[key]))
        require(a["id"]==r[key] and a["name"]==name and not a["expired"] and a["digest"]=="sha256:"+r[dig] and a["workflow_run"]["id"]==r["run"] and a["workflow_run"]["head_sha"]==r["source"],"artifact identity")
def prepare(r,work, *, verify=verify_run):
    verify(r)
    app=work/"delivery";notice=work/"notices"
    gh("run","download",r["run"],"-R",REPO,"-n","time-estimate-checker-compact-preview-"+r["version"],"-D",app)
    gh("run","download",r["run"],"-R",REPO,"-n","time-estimate-checker-"+r["version"]+"-release-notice-review","-D",notice)
    manifest=app/"manifest.json";archive=app/NAME
    require(hashfile(manifest)==r["manifest_sha256"] and hashfile(archive)==r["zip_sha256"],"independent pinned payload hashes")
    require(manifest.stat().st_size<=65536 and archive.stat().st_size==r["zip_size"],"payload sizes")
    m=json.loads(manifest.read_bytes())
    require(m=={"schema_version":1,"app_id":"timeestimatechecker-preview","architecture":"x64","channel":"preview","version":r["version"],"filename":NAME,"size":r["zip_size"],"sha256":r["zip_sha256"]},"manifest identity")
    e=json.loads((app/"evidence.json").read_bytes())
    require(e["app_commit"]==r["checkout"] and e["kit_commit"]==KIT and e["manifest_sha256"]==r["manifest_sha256"] and e["zip_sha256"]==r["zip_sha256"],"evidence identity")
    inv=json.loads((notice/"inventory.json").read_bytes())
    names=set(e["app_only_notice_files"]);required={"microsoft.netcore.app.runtime.win-x64","microsoft.windowsdesktop.app.runtime.win-x64","microsoft.web.webview2"}
    require(names and "third-party-notices/AF-WINDOWS-MIT.txt" in names,"missing notices")
    seen=set()
    with zipfile.ZipFile(archive) as z:
        entries=z.infolist();require(len(entries)<=4000 and sum(x.file_size for x in entries)<=1024*1024*1024,"package limits")
        require(len({x.filename.casefold() for x in entries})==len(entries),"duplicate names")
        for x in entries:
            p=PurePosixPath(x.filename)
            require(not p.is_absolute() and ".." not in p.parts and "\\" not in x.filename and ":" not in x.filename and (x.external_attr>>16)&0xf000!=0xa000,"unsafe path")
            require(p.name not in {"AFLauncher.exe","Maintenance.exe","af-update-worker.exe","af-preview-feed.exe","settings.json","secrets.json","credentials.json","token.json","records.json"} and p.suffix.lower() not in {".ps1",".bat",".cmd",".db",".sqlite",".xlsx",".csv"},"unexpected payload")
        require({"TimeEstimateChecker.exe","TimeEstimateChecker.dll","assets/index.html"}<=set(z.namelist()),"app identity")
        for item in inv["files"]:
            name=item["name"]
            if not name.startswith("nuget/"):continue
            path="third-party-notices/"+name
            require(path in names and name.split("/")[1] in required,"unexpected notice")
            seen.add(name.split("/")[1])
            b=(notice/name).read_bytes()
            require(len(b)==item["size"] and hashlib.sha256(b).hexdigest()==item["sha256"] and z.read(path)==b,"notice mismatch")
        require(seen==required and {x for x in z.namelist() if x.startswith("third-party-notices/")}==names,"notice coverage")
        require(z.read("third-party-notices/AF-WINDOWS-MIT.txt")== (app/"AF-WINDOWS-MIT.txt").read_bytes(),"AF notice mismatch")
    print("Exact CI payload and app-only notices verified",flush=True)
    return manifest,archive
def matching_releases(tag):
    found=[]
    for page in range(1,101):
        batch=api(f"releases?per_page=100&page={page}")
        found.extend(x for x in batch if x["tag_name"]==tag)
        if len(batch)<100:return found
    raise ValueError("release list limit")
def verify_assets(rel,r,files,draft):
    tag="v"+r["version"]+"-preview"
    require(rel["tag_name"]==tag and rel["target_commitish"]==r["source"] and rel["draft"] is draft and rel["prerelease"] is True,"release identity")
    assets=rel["assets"]
    require(len(assets)==len(files) and {a["name"] for a in assets}=={f.name for f in files},"release assets")
    for f in files:
        a=next(x for x in assets if x["name"]==f.name)
        require(a["state"]=="uploaded" and a["size"]==f.stat().st_size and a["digest"]=="sha256:"+hashfile(f),"remote asset mismatch")
def publish(r,files):
    valid_receipt(r)
    tag="v"+r["version"]+"-preview"
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_REF")=="refs/heads/release/"+tag,"explicit release branch required")
    require(not matching_releases(tag),"release already exists; no overwrite")
    require(not any(x["ref"]=="refs/tags/"+tag for x in api("git/matching-refs/tags/"+tag)),"tag already exists")
    gh("release","create",tag,*files,"-R",REPO,"--draft","--prerelease","--latest=false","--target",r["source"],"--title","Time Estimate Checker "+r["version"]+" preview","--notes","Unsigned evaluation update. Fixed GitHub origin and SHA-256 integrity checks; not independent code signing. App-only package.")
    draft=matching_releases(tag);require(len(draft)==1,"draft readback")
    verify_assets(draft[0],r,files,True)
    gh("release","edit",tag,"-R",REPO,"--draft=false","--prerelease","--latest=false")
    rel=api("releases/tags/"+tag);verify_assets(rel,r,files,False)
    tagref=api("git/ref/tags/"+tag)
    require(tagref["object"]["type"]=="commit" and tagref["object"]["sha"]==r["source"],"published tag")
    print("Published exact app-only assets:",rel["html_url"],flush=True)
def main():
    require(len(sys.argv) in (2,3),"usage: receipt [--publish]")
    r=valid_receipt(json.loads(Path(sys.argv[1]).read_bytes()))
    with tempfile.TemporaryDirectory(prefix="tec-preview-publish-") as tmp:
        files=prepare(r,Path(tmp))
        if len(sys.argv)==3:
            require(sys.argv[2]=="--publish","unknown operation")
            publish(r,files)
        else:print("Read-only: no release changed.",flush=True)
if __name__=="__main__":main()
