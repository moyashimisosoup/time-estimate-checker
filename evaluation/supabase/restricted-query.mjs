// Staging-only Node pg-compatible adapter; injected driver, no credentials or network at import.
// The caller must use a reviewed pinned pg package and a dedicated NOADMIN login.
// No automatic fallback to the admin or service role, pooler, or plaintext TLS.
const ROLE="tec_archive_runtime";
const PUSH="select tec_archive.push($1::uuid,$2::jsonb) as result";
const PULL="select tec_archive.pull($1::uuid,$2::bigint,$3::integer) as result";
export const CHECK=`select current_user = 'tec_archive_runtime' and session_user = 'tec_archive_runtime'
 and not r.rolsuper and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication and not r.rolbypassrls
 and not pg_has_role(current_user,'tec_archive_owner','MEMBER')
 and pg_has_role(current_user,'tec_archive_gateway','USAGE')
 and has_schema_privilege(current_user,'tec_archive','USAGE')
 and not has_schema_privilege(current_user,'tec_archive','CREATE')
 and not has_database_privilege(current_user,current_database(),'CREATE')
 and not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='tec_archive' and c.relkind='r' and
 (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
 and has_function_privilege(current_user,'tec_archive.push(uuid,jsonb)','EXECUTE')
 and has_function_privilege(current_user,'tec_archive.pull(uuid,bigint,integer)','EXECUTE')
 and coalesce((select ssl from pg_stat_ssl where pid=pg_backend_pid()),false)
 as allowed from pg_roles r where r.rolname=current_user`;
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const require=(v)=>{if(!v)throw Error("restricted staging database unavailable");};
export function directPoolOptions({projectUrl,password,ca}){
 const u=new URL(projectUrl);
 require(u.protocol==="https:"&&u.href===u.origin+"/"&&/^[a-z0-9]+\\.supabase\\.co$/.test(u.hostname)&&!u.username&&!u.password&&!u.port);
 require(typeof password==="string"&&password.length>=32&&typeof ca==="string"&&ca.includes("-----BEGIN CERTIFICATE-----"));
 return {host:"db."+u.hostname,port:5432,database:"postgres",user:ROLE,password,ssl:{ca,rejectUnauthorized:true},max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:5000,application_name:"tec-staging-gateway"};
}
export function restrictedArchiveQuery(pool){
 require(typeof pool?.connect==="function");
 return async (sql,params)=>{
  require(Array.isArray(params)&&uuid(params[0])&&(
   sql===PUSH&&params.length===2&&typeof params[1]==="string"&&new TextEncoder().encode(params[1]).length<=900000||
   sql===PULL&&params.length===3&&Number.isSafeInteger(params[1])&&params[1]>=0&&Number.isInteger(params[2])&&params[2]>=1&&params[2]<=8));
  let client,failed=false;
  try {
   client=await pool.connect();
   const check=await client.query(CHECK);
   require(check?.rows?.length===1&&check.rows[0].allowed===true);
   const result=await client.query(sql,params);
   require(result?.rows?.length===1&&result.rows[0].result!==null&&typeof result.rows[0].result==="object"&&!Array.isArray(result.rows[0].result));
   return {rows:[{result:result.rows[0].result}]};
  }catch{failed=true;throw Error("restricted staging database unavailable");}
  finally{if(client)client.release(failed);}
 };
}
