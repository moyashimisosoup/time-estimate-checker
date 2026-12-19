"""Publish the exact unified CI artifacts, never a rebuild or real record."""
import hashlib,json,os,sys,zipfile
from pathlib import Path,PurePosixPath
import publish_github_preview as p
from publish_bundle_0617 import absent,verify,download_verify
VERSION="0.6.18"
TAG="v"+VERSION+"-preview"
SETUP_TAG="setup-"+TAG
SOURCE=os.environ["GITHUB_SHA"]
def main():
    p.require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")==p.REPO and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_REF")=="refs/heads/release/"+TAG,"wrong release context")
    p.require(os.environ.get("TEC_UNIFIED_APPROVAL")=="owner-requested-preview-deployment-disabled-cloud","explicit preview approval")
    run=p.api("actions/runs/"+os.environ["GITHUB_RUN_ID"])
    p.require(run["head_sha"]==SOURCE and run["head_branch"]=="release/"+TAG and run["event"]=="push" and run["path"].split("@")[0]==".github/workflows/unified-preview-0618.yml","wrong build identity")
    jobs=p.api("actions/runs/"+os.environ["GITHUB_RUN_ID"]+"/jobs?per_page=100")["jobs"]
    for name in ("browser","windows","database","disposable","lock-and-audit"):
        p.require(any(j["name"]==name and j["conclusion"]=="success" for j in jobs),"missing successful job "+name)
    ar=p.api("actions/runs/"+os.environ["GITHUB_RUN_ID"]+"/artifacts?per_page=100")["artifacts"]
    for name in ("tec-unified-app-0618","tec-unified-setup-0618","tec-unified-notices-0618","tec-unified-web-0618"):
        p.require(sum(a["name"]==name and not a["expired"] and a["workflow_run"]["head_sha"]==SOURCE for a in ar)==1,"missing artifact "+name)
    root=Path(sys.argv[1]);app=root/"app";notice=root/"notice";setup=root/"setup";web=root/"web"
    manifest=app/"manifest.json";archive=app/p.NAME
    exe=setup/"TimeEstimateChecker-Preview-Setup-0.6.18.exe"
    a=json.loads((app/"evidence.json").read_bytes());s=json.loads((setup/"evidence.json").read_bytes());m=json.loads(manifest.read_bytes())
    p.require(a["app_commit"]==s["app_source"]==s["app_checkout"]==SOURCE and a["kit_commit"]==p.KIT and a["cloud_config"]=="disabled","artifact identity")
    sha=p.hashfile(archive);ms=p.hashfile(manifest)
    p.require(a["manifest_sha256"]==s["manifest_sha256"]==ms and a["zip_sha256"]==s["app_zip_sha256"]==sha and a["zip_size"]==archive.stat().st_size,"exact update integrity")
    p.require(m=={"schema_version":1,"app_id":"timeestimatechecker-preview","architecture":"x64","channel":"preview","version":VERSION,"filename":p.NAME,"size":archive.stat().st_size,"sha256":sha},"manifest identity")
    p.require(s["setup_sha256"]==p.hashfile(exe) and s["setup_size"]==exe.stat().st_size and s["runtime_sha256"]=="52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964","Setup identity")
    p.require(s["runtime_url"]=="https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip" and len(s["passed"])==10,"Setup validation")
    inv=json.loads((notice/"inventory.json").read_bytes())
    names=set(a["app_only_notice_files"]);required={"microsoft.netcore.app.runtime.win-x64","microsoft.windowsdesktop.app.runtime.win-x64","microsoft.web.webview2"};seen=set()
    with zipfile.ZipFile(archive) as z:
        entries=z.infolist();p.require(len(entries)<=4000 and sum(x.file_size for x in entries)<=1024*1024*1024,"package bounds")
        p.require(len({x.filename.casefold() for x in entries})==len(entries),"duplicate paths")
        for x in entries:
            path=PurePosixPath(x.filename)
            p.require(not path.is_absolute() and ".." not in path.parts and "\\" not in x.filename and ":" not in x.filename and (x.external_attr>>16)&0xf000!=0xa000,"unsafe path")
            p.require(path.name not in {"AFLauncher.exe","Maintenance.exe","af-update-worker.exe","af-preview-feed.exe","settings.json","secrets.json","credentials.json","token.json","records.json"} and path.suffix.lower() not in {".ps1",".bat",".cmd",".db",".sqlite",".xlsx",".csv"},"unexpected payload")
        p.require({"TimeEstimateChecker.exe","TimeEstimateChecker.dll","assets/index.html"}<=set(z.namelist()),"app identity")
        for item in inv["files"]:
            name=item["name"]
            if not name.startswith("nuget/"):continue
            path="third-party-notices/"+name
            p.require(path in names and name.split("/")[1] in required,"notice path")
            seen.add(name.split("/")[1]);data=(notice/name).read_bytes()
            p.require(len(data)==item["size"] and hashlib.sha256(data).hexdigest()==item["sha256"] and z.read(path)==data,"notice mismatch")
        p.require(seen==required and {x for x in z.namelist() if x.startswith("third-party-notices/")}==names,"notice coverage")
        p.require(z.read("third-party-notices/AF-WINDOWS-MIT.txt")== (app/"AF-WINDOWS-MIT.txt").read_bytes(),"AF notice mismatch")
        assets=json.loads(z.read("assets/MANIFEST.json"))
        p.require(assets["sdk"]=="2.120.0" and set(x for x in z.namelist() if x.startswith("assets/"))=={"assets/"+n for n in assets["files"]}|{"assets/MANIFEST.json"},"cloud asset inventory")
        p.require(z.read("assets/pilot-runtime.json").strip()==b"null" and z.read("assets/pilot-config.mjs").strip()==b"export default null;","cloud not disabled")
        p.require((web/"pilot-runtime.json").read_bytes().strip()==b"null" and (web/"pilot-config.mjs").read_bytes().strip()==b"export default null;","web cloud not disabled")
        for n,digest in assets["files"].items():
            p.require(hashlib.sha256(z.read("assets/"+n)).hexdigest()==digest,"cloud asset hash")
            p.require((web/n).read_bytes()==z.read("assets/"+n),"Web and Windows bytes differ")
    packages=[(TAG,[manifest,archive],"Time Estimate Checker 0.6.18 preview","Unsigned preview update. Slower animation and integrated disabled cloud-sync client. No live cloud connection or actual records transmitted. Existing 0.6.17 rollback retained."),(SETUP_TAG,[exe],"Time Estimate Checker 0.6.18 Windows Setup","Unsigned Windows x64 preview Setup. Internet initially needed for pinned official runtime. Uses the same app and existing records. SHA-256: "+s["setup_sha256"])]
    for tag,*_ in packages:absent(tag)
    for tag,files,title,notes in packages:
        p.gh("release","create",tag,*files,"-R",p.REPO,"--draft","--prerelease","--latest=false","--target",SOURCE,"--title",title,"--notes",notes)
        draft=p.matching_releases(tag);p.require(len(draft)==1,"draft readback");verify(draft[0],tag,SOURCE,files,True)
    for tag,files,_,_ in packages:
        p.gh("release","edit",tag,"-R",p.REPO,"--draft=false","--prerelease","--latest=false")
        rel=p.api("releases/tags/"+tag);verify(rel,tag,SOURCE,files,False)
        ref=p.api("git/ref/tags/"+tag);p.require(ref["object"]["type"]=="commit" and ref["object"]["sha"]==SOURCE,"wrong tag")
    for tag,files,_,_ in packages:
        for f in files:download_verify(tag,f)
if __name__=="__main__":main()
