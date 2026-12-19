"""Collect exact installed tool/package notices for review; no release approval.
Read only the versions resolved by the current app build, never latest online text.
"""
import hashlib
import importlib.metadata as metadata
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import sysconfig

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tests"))
from distribution_evaluation import hosted_gate,digest

def main():
    hosted_gate()
    temp=Path(os.environ["RUNNER_TEMP"])
    out=temp/"tec-release-notice-review"
    out.mkdir()
    runtime=json.loads((temp/"tec-compact-new/TimeEstimateChecker.runtimeconfig.json").read_text(encoding="utf-8"))
    assets=json.loads((ROOT/"desktop/obj/project.assets.json").read_text(encoding="utf-8"))
    resolved={}
    for k in assets["libraries"]:
        name,version=k.rsplit("/",1)
        resolved[name.lower()]=version
    for info in runtime["runtimeOptions"]["includedFrameworks"]:
        resolved[info["name"].lower()+".runtime.win-x64"]=info["version"]
    inventory={"schema_version":1,"status":"notice-review-required","not_release_authorization":True,
               "nuget":[],"python":[],"tools":[],"missing":[],"files":[]}
    def keep(path,group,base):
        if not path.is_file() or path.stat().st_size>8*1024*1024:return False
        relative=path.relative_to(base)
        if any(x in (".","..") for x in relative.parts):return False
        dest=out/group/relative
        dest.parent.mkdir(parents=True,exist_ok=True)
        if not dest.exists():
            shutil.copyfile(path,dest)
            inventory["files"].append({"name":dest.relative_to(out).as_posix(),"sha256":digest(dest),"size":dest.stat().st_size})
        return True
    def is_notice(p):
        n=p.name.lower()
        return ("license" in n or "notice" in n or "copyright" in n or n=="copying") and p.suffix.lower() in ("",".txt",".md",".html",".rtf")
    for name in ["microsoft.netcore.app.runtime.win-x64","microsoft.windowsdesktop.app.runtime.win-x64","microsoft.web.webview2"]:
        v=resolved.get(name)
        entry={"name":name,"version":v}
        inventory["nuget"].append(entry)
        roots=[Path(x)/name/v for x in assets["packageFolders"]] if v else []
        p=next((x for x in roots if x.is_dir()),None)
        if p is None:inventory["missing"].append(name);continue
        files=[x for x in p.rglob("*") if x.is_file() and is_notice(x)]
        entry["notices"]=[x.relative_to(p).as_posix() for x in files if keep(x,"nuget/"+name+"/"+v,p)]
        if not entry["notices"]:inventory["missing"].append(name)
    base=Path(sys.base_prefix)
    python_version=sys.version.split()[0]
    inventory["tools"].append({"name":"CPython","version":python_version})
    if not any([keep(x,"python-runtime",base) for x in base.iterdir() if is_notice(x)]):
        inventory["missing"].append("CPython runtime license")
    for name in ["pyinstaller","pyinstaller-hooks-contrib","altgraph","pefile","pywin32-ctypes","setuptools","packaging"]:
        try:d=metadata.distribution(name)
        except metadata.PackageNotFoundError:continue
        entry={"name":name,"version":d.version,"notices":[]}
        inventory["python"].append(entry)
        for f in d.files or []:
            p=Path(d.locate_file(f))
            if is_notice(p) and ".dist-info" in str(f):
                if keep(p,"python-packages/"+name+"/"+d.version,Path(d.locate_file(""))):
                    entry["notices"].append(str(f))
        if not entry["notices"]:inventory["missing"].append(name)
    inno=Path(os.environ["ProgramFiles(x86)"])/"Inno Setup 6"
    inventory["tools"].append({"name":"Inno Setup","compiler_sha256":digest(inno/"ISCC.exe")})
    if not any([keep(x,"inno",inno) for x in inno.iterdir() if is_notice(x)]):
        inventory["missing"].append("Inno license")
    # Inventory exact frozen modules to support dependency-by-dependency review.
    for var in ["TEC_FROZEN_WORKER","TEC_FROZEN_FEED"]:
        if var not in os.environ:continue # source-only network Setup: no frozen Python
        exe=Path(os.environ[var])
        tool=Path(sys.executable).parent/"Scripts"/"pyi-archive_viewer.exe"
        if not tool.is_file():tool=Path(sysconfig.get_path("scripts"))/"pyi-archive_viewer.exe"
        result=subprocess.run([str(tool),"-l","-r",str(exe)],capture_output=True,text=True,timeout=45)
        if result.returncode!=0:inventory["missing"].append(var+" inventory");continue
        (out/(var+".txt")).write_text(result.stdout,encoding="utf-8")
        inventory["tools"].append({"name":var,"sha256":digest(exe),"archive_listing":var+".txt"})
    payload=temp/"tec-compact-new"
    inventory["payload"]=[{"name":x.relative_to(payload).as_posix(),"sha256":digest(x)} for x in sorted(payload.rglob("*")) if x.is_file()]
    (out/"inventory.json").write_text(json.dumps(inventory,indent=2),encoding="utf-8")
    print(json.dumps({"notice_files":len(inventory["files"]),"missing":inventory["missing"],"status":inventory["status"]},ensure_ascii=True))
if __name__=="__main__":main()
