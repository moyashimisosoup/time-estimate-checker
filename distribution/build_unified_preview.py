"""Build the ordinary unified update with disabled sync assets; hosted CI only."""
import json, os, re, shutil, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tests"))
from distribution_evaluation import audit,hosted_gate,digest,git
KIT=ROOT/"af-reviewed-source"
VERSION=re.search(r"<Version>(\d+\.\d+\.\d+)</Version>",(ROOT/"desktop/TimeEstimateChecker.csproj").read_text(encoding="utf-8"))[1]
def main():
    hosted_gate();audit()
    sys.path.insert(0,str(KIT/"scripts"))
    import windows_dist as w
    import build_windows_package as pack
    temp=Path(os.environ["RUNNER_TEMP"])
    src=temp/"tec-compact-new";review=temp/"tec-release-notice-review"
    af=ROOT/"af-license-record/LICENSES/AF-WINDOWS-MIT.txt"
    p=dict(w.read_json(ROOT/"distribution/app-dist.candidate.json"),app_id="timeestimatechecker-preview",installer_guid="dd14f6d9-3499-44ca-aa25-3b4169d7d12d",version=VERSION,display_name="時間の見積もりの甘さチェッカー 評価版",rollback_policy="compatible")
    inventory=json.loads((review/"inventory.json").read_bytes())
    required={"microsoft.netcore.app.runtime.win-x64","microsoft.windowsdesktop.app.runtime.win-x64","microsoft.web.webview2"}
    names=set()
    seen=set()
    for item in inventory["files"]:
        name=item["name"]
        if not name.startswith("nuget/"):continue
        part=name.split("/")[1]
        assert part in required
        seen.add(part)
        f=review/name
        assert f.stat().st_size==item["size"] and digest(f)==item["sha256"]
        d="third-party-notices/"+name
        (src/d).parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(f,src/d);names.add(d)
    assert seen==required and any(n.endswith("/THIRD-PARTY-NOTICES.TXT") for n in names)
    afname="third-party-notices/AF-WINDOWS-MIT.txt"
    shutil.copy2(af,src/afname);names.add(afname)
    assets=src/"assets"
    m=json.loads((assets/"MANIFEST.json").read_bytes())
    assert m["sdk"]=="2.120.0"
    declared={"assets/"+name for name in m["files"]}|{"assets/MANIFEST.json"}
    actual={x.relative_to(src).as_posix() for x in assets.rglob("*") if x.is_file()}
    assert declared==actual
    for name,sha in m["files"].items():
        assert digest(assets/name)==sha
    assert (assets/"pilot-runtime.json").read_text().strip()=="null"
    assert (assets/"pilot-config.mjs").read_text().strip()=="export default null;"
    sdk_docs={"Microsoft.Web.WebView2.Core.xml","Microsoft.Web.WebView2.WinForms.xml","Microsoft.Web.WebView2.Wpf.xml"}
    files=sorted(x.relative_to(src).as_posix() for x in src.rglob("*") if x.is_file())
    assert all(n in declared or n in names or n in sdk_docs or (not n.startswith("assets/") and Path(n).suffix.lower() in {".exe",".dll",".json",".pdb"}) for n in files)
    out=temp/"tec-compact-delivery"
    pack.build(p,src,files,out)
    shutil.copy2(af,out/"AF-WINDOWS-MIT.txt")
    archive=out/"timeestimatechecker-preview-update.zip"
    manifest=out/"manifest.json"
    e={"mode":"unified-unsigned-preview","app_commit":git(ROOT,"rev-parse","HEAD"),"kit_commit":git(KIT,"rev-parse","HEAD"),"app_only_notice_files":sorted(names),"manifest_sha256":digest(manifest),"zip_sha256":digest(archive),"zip_size":archive.stat().st_size,"cloud_config":"disabled"}
    assert e["app_commit"]==os.environ["GITHUB_SHA"]
    (out/"evidence.json").write_text(json.dumps(e,indent=2))
    tree=git(ROOT,"rev-parse","HEAD^{tree}")
    (temp/"tec-candidate-receipt.json").write_text(json.dumps({"head":e["app_commit"],"checkout":e["app_commit"],"conclusion":"locally-verified-ci","tree":tree,"source_tree":tree}))
    print(json.dumps(e))
if __name__=="__main__":main()
