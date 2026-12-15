"""Read-only fixed 0.6.16 candidate review. No release mutations or approval."""
import hashlib
import json
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from publish_github_preview import (valid_receipt, verify_run_identity, prepare,
                                    require, hashfile, matching_releases, api, NAME)

ROOT=Path(__file__).resolve().parent
SOURCE="2525b8b0cea18c5fe0e95ed319abb5335ff6098f"
SETUP_SHA256="abc2bfb44099a2bad25770f0ee6731889f810e0ffe34afe4f3017baf9f8f829a"
OLD_SOURCE="da2d9c962292d8e1ee9b8e541b2bbb470c4ff957"
OLD_MANIFEST="29b51d3e8424939c8c7961ae5c09f76ce26976b073544489f23abb4a3fb1fb78"
OLD_ZIP="daace7e4f302baceb4ef2a725d3f486888cb9e06c1833533606bf9b901bd4dcd"
OLD_SIZE=50528451
BASE="https://github.com/moyashimisosoup/time-estimate-checker/releases/download/v0.6.15-preview/"

def verify_candidate(r):
    require(r["version"]=="0.6.16" and r["source"]==SOURCE and r["run"]==49557666875,"fixed review candidate")
    verify_run_identity(r,"ops/preview-release-v0.6.16")

def fetch_old(name,path,size,digest):
    h=hashlib.sha256()
    count=0
    req=urllib.request.Request(BASE+name,headers={"User-Agent":"TEC-read-only-preview-review"})
    with urllib.request.urlopen(req,timeout=90) as response, path.open("wb") as out:
        require(response.status==200,"public GET")
        while chunk:=response.read(1024*1024):
            count+=len(chunk)
            require(count<=size,"public asset size exceeded")
            h.update(chunk)
            out.write(chunk)
    require(count==size and h.hexdigest()==digest,"public asset identity")

def main():
    r=valid_receipt(json.loads((ROOT/"preview-0616-review.json").read_bytes()),review_only=True)
    require(not matching_releases("v0.6.16-preview"),"candidate already has a release")
    require(not any(x["ref"]=="refs/tags/v0.6.16-preview" for x in api("git/matching-refs/tags/v0.6.16-preview")),"candidate already has tag")
    with tempfile.TemporaryDirectory(prefix="tec-readonly-review-") as tmp:
        work=Path(tmp)
        manifest,archive=prepare(r,work,verify=verify_candidate)
        setup=work/"delivery"/"TimeEstimateChecker-Preview-Setup-0.6.16.exe"
        evidence=json.loads((work/"delivery"/"evidence.json").read_bytes())
        require(hashfile(setup)==SETUP_SHA256==evidence["setup_sha256"],"Setup digest")
        require(evidence["previous_public_source"]==OLD_SOURCE,"previous source identity")
        with zipfile.ZipFile(archive) as z:
            require(z.testzip() is None,"new ZIP CRC")
            print("Verified candidate app-only entries:",len(z.infolist()))
        old_m=work/"old-manifest.json"
        old_z=work/"old-app.zip"
        fetch_old("manifest.json",old_m,307,OLD_MANIFEST)
        fetch_old(NAME,old_z,OLD_SIZE,OLD_ZIP)
        m=json.loads(old_m.read_bytes())
        require(m=={"schema_version":1,"app_id":"timeestimatechecker-preview","architecture":"x64","channel":"preview","version":"0.6.15","filename":NAME,"size":OLD_SIZE,"sha256":OLD_ZIP},"public old manifest identity")
        with zipfile.ZipFile(old_z) as z:
            require(z.testzip() is None,"old ZIP CRC")
        print("Anonymous 0.6.15 public bytes verified; no installation or update performed.")
        print("0.6.16 app-only notices and Setup hash verified; Setup legal review remains separate.")
    print("READ ONLY: no release approval, no tag or asset publication.")

if __name__=="__main__":
    main()
