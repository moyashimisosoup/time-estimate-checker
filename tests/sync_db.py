"""Actual PostgreSQL integration evaluation, with synthetic data only.
Requires disposable DB, psql, and an admin connection via PG* env vars.
Never run against a production DB.
"""
import concurrent.futures
import hashlib
import json
import subprocess
import uuid

def sql(query, role="tec_sync_gateway", check=True):
    return subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-c",f"SET ROLE {role}; {query}"],capture_output=True,text=True,check=check,timeout=30)

def literal(value):
    return "'" + value.replace("'","''") + "'"

a,b=str(uuid.uuid4()),str(uuid.uuid4())

def op(record_id,operation_id,rev,title,device="A"):
    record={"id":record_id,"status":"completed","title":title,"initialEstimateMs":60000,"wall":60000}
    # Minimal synthetic record; full domain validation belongs to the trusted gateway.
    h=hashlib.sha256(json.dumps(record,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
    return {"protocol":2,"deviceId":device,"opId":operation_id,"baseRevision":rev,"recordId":record_id,"hash":h,"record":record}

def push_query(owner,operation):
    return f"select tec_sync.push('{owner}',{literal(json.dumps(operation))}::jsonb)"

def push(owner,operation):
    return json.loads(sql(push_query(owner,operation)).stdout)

def pull(owner,cursor=0,limit=100):
    return json.loads(sql(f"select tec_sync.pull('{owner}',{cursor},{limit})").stdout)

p=op("r","one",0,"initial")
first=push(a,p)
assert first["status"]=="applied" and first["entry"]["revision"]==1
assert push(a,p)==first
assert push(a,op("r","other",0,"initial","B"))["status"]=="identical"
assert len(pull(a)["changes"])==1
assert not pull(b)["changes"]
assert push(b,p)["entry"]["cursor"]==1
assert sql(push_query(a,op("r","one",1,"changed")),check=False).returncode!=0
# Actual separate concurrent connections, same base revision.
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    results=list(pool.map(lambda p:push(a,p),[op("r","editA",1,"A"),op("r","editB",1,"B","B")]))
assert sorted(x["status"] for x in results)==["applied","conflict"]
assert len(pull(a)["changes"])==2
assert pull(b)["changes"][0]["record"]["title"]=="initial"
page=pull(a,0,1)
assert page["cursor"]==1 and page["hasMore"]
assert pull(a,1,1)["cursor"]==2 and not pull(a,1,1)["hasMore"]
# An aborted transaction must not leak the record, receipt or cursor.
rollback=op("rollback","rollback",0,"temporary")
sql("begin; "+push_query(a,rollback)+"; rollback;")
assert pull(a)["cursor"]==2
assert push(a,rollback)["entry"]["cursor"]==3
# Untrusted role cannot execute functions or read tables; gateway can only use functions.
assert sql(f"select tec_sync.pull('{a}',0,100)",role="tec_sync_outsider",check=False).returncode!=0
assert sql(push_query(a,p),role="tec_sync_outsider",check=False).returncode!=0
assert sql("select * from tec_sync.records",check=False).returncode!=0
assert sql("delete from tec_sync.records",check=False).returncode!=0
assert sql(f"select tec_sync.pull('{a}',999,100)",check=False).returncode!=0
bad=op("bad","bad",0,"synthetic");bad["record"]["status"]="running"
assert sql(push_query(a,bad),check=False).returncode!=0
assert pull(a)["cursor"]==3
print("PostgreSQL evaluation passed: retries, two-session CAS, scope partition, rollback, cursor and grants")
