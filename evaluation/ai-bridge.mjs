// Synthetic-only AI Bridge evaluation. Not imported by index.html.
// The caller injects the existing makeCore() implementation; no storage or network.
export const contract=Object.freeze({contract_version:"0.1",app_id:"time-estimate-checker",
 schema_id:"tec.retrospective-draft",schema_version:"0.1",operation:"create_draft"});
const require=(ok,code)=>{if(!ok)throw new Error(code)};
const reserved=new Set(["__proto__","prototype","constructor","owner","owner_id","id","record_id",
 "recorded_at","created_at","updated_at","confirmed_at","confirmed","approval","revision","permission",
 "operation_id","draft_id","events","trial","entryMode","estimateBasis","qualityFlags","initialEstimateMs",
 "active","paused","status","analysisExcluded","analysis_seen","displayAllowed"]);
const exact=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));

// Validate the lexical structure BEFORE using native JSON.parse. Native parsing
// alone would discard duplicate keys. This is a bounded evaluation scanner,
// not a production general-purpose parser.
export function readDraftJSON(raw){
 require(typeof raw==="string"&&new TextEncoder().encode(raw).length<=65536,"size");
 const lex=/[ \t\r\n]+|"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/y;
 let cursor=0,token;
 function next(){
  while(cursor<raw.length){
   lex.lastIndex=cursor;const m=lex.exec(raw);require(m,"invalid_json");cursor=lex.lastIndex;
   if(!/^[ \t\r\n]/.test(m[0]))return m[0];
  }
  return null;
 }
 const take=x=>{require(token===x,"invalid_json");token=next()};
 const decode=s=>{const v=JSON.parse(s);require(!/[\uD800-\uDFFF]/u.test(v),"unicode");return v};
 function value(depth){
  require(depth<=16,"depth");
  if(token==="{"){
   take("{");const keys=new Set();
   if(token!=="}")for(;;){
    require(token?.startsWith('"'),"invalid_json");const k=decode(token);
    require(!keys.has(k)&&!reserved.has(k),"duplicate_or_reserved");keys.add(k);token=next();take(":");value(depth+1);
    if(token!==",")break;take(",");
   }
   take("}");return;
  }
  if(token==="["){
   take("[");
   if(token!=="]")for(;;){value(depth+1);if(token!==",")break;take(",")}
   take("]");return;
  }
  require(token!==null,"invalid_json");
  if(token.startsWith('"'))decode(token);
  else if(!["true","false","null"].includes(token)){
   require(/^-?\d/.test(token),"invalid_json");const n=Number(token);
   require(Number.isFinite(n)&&(!Number.isInteger(n)||Number.isSafeInteger(n)),"number");
  }
  token=next();
 }
 token=next();value(0);require(token===null,"invalid_json");return JSON.parse(raw);
}

// Clipboard adapter only. The shared JSON contract remains strict.
// Repair paired typographic delimiters, never replace quotation marks inside
// an already-valid ASCII-delimited JSON string. Ambiguous strings fail closed.
export function normalizeDraftPaste(raw){
 require(typeof raw==="string"&&new TextEncoder().encode(raw).length<=65536,"size");
 let text=raw;
 const fence=/^[ \t\r\n]*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t\r\n]*$/i.exec(text);
 if(fence)text=fence[1];
 try{readDraftJSON(text);return {text,changed:text!==raw};}
 catch(e){if(e.message!=="invalid_json"||!/[“”]/.test(text))throw e;}
 let out="",i=0;
 while(i<text.length){
  const c=text[i++];
  if(c==="”")throw Error("paste_quotes");
  if(c!=='"'&&c!=="“"){out+=c;continue;}
  const smart=c==="“",end=smart?"”":'"';out+='"';
  let closed=false;
  while(i<text.length){
   const ch=text[i++];
   if(ch==="\\"){require(i<text.length,"paste_quotes");out+=ch+text[i++];continue;}
   if(ch===end){out+='"';closed=true;break;}
   if(smart&&(ch==="“"||ch==='"'))throw Error("paste_quotes");
   out+=ch;
  }
  require(closed,"paste_quotes");
 }
 readDraftJSON(out);
 return {text:out,changed:out!==raw};
}

// Validate real calendar date, explicit offset and IANA-zone wall time.
// Both endpoints checked independently for DST; the app records start offset.
export function checkedInstant(s,zone){
 const m=typeof s==="string"&&/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/.exec(s);
 require(m&&typeof zone==="string"&&zone.length<=64&&zone.includes("/")&&m[7]!=="-00:00","time");
 const [y,mo,d,h,mi,sec]=m.slice(1,7).map(v=>Number(v??0));
 require(y>=1970&&y<=2100&&mo>=1&&mo<=12&&d>=1&&d<=31&&h<24&&mi<60&&sec<60,"calendar");
 const wall=Date.UTC(y,mo-1,d,h,mi,sec),date=new Date(wall);
 require(date.getUTCFullYear()===y&&date.getUTCMonth()===mo-1&&date.getUTCDate()===d,"calendar");
 if(m[7]!=="Z"){const a=Number(m[7].slice(1,3)),b=Number(m[7].slice(4));require(a<=14&&b<60&&(a!==14||b===0),"offset")}
 const instant=Date.parse(s);require(Number.isSafeInteger(instant)&&instant>=0,"instant");
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(instant).map(p=>[p.type,p.value]));
 require([+parts.year,+parts.month,+parts.day,+parts.hour,+parts.minute,+parts.second].every((v,i)=>v===[y,mo,d,h,mi,sec][i]),"zone_offset");
 return {instant,offset:(instant-wall)/60000};
}

export function preparePreview(raw,core,now){
 require(Number.isSafeInteger(now)&&now>=0,"trusted_clock");
 const env=readDraftJSON(raw);require(exact(env,[...Object.keys(contract),"payload"])&&Object.entries(contract).every(([k,v])=>env[k]===v),"contract");
 const p=env.payload;
 require(exact(p,["kind","title","start","end","zone","time_precision"])&&p.kind==="retrospective","payload");
 require(p.title===null||typeof p.title==="string"&&p.title.length<=200,"title");
 require(["exact","approximate","unknown"].includes(p.time_precision),"precision");
 require([p.start,p.end,p.zone].every(v=>v===null||typeof v==="string"),"time_type");
 const issues=[];
 if(p.time_precision!=="exact"||p.start===null||p.end===null||p.zone===null)issues.push("observation_time");
 if(issues.length)return {status:"needs_review",issues,preview:{...p}};
 const start=checkedInstant(p.start,p.zone),end=checkedInstant(p.end,p.zone);
 // No estimate or actual-work duration inferred. Invoke real app core and
 // existing import validator on a synthetic candidate, never save it.
 const record=core.retrospective("synthetic-preview-only",p.title??"",start.instant,end.instant,p.zone,start.offset,now);
 core.importPlan({schema_version:1,active:null,records:[record]},[]);
 return {status:"ready_for_review",preview:{kind:"retrospective",title:p.title===null?null:record.title,
  start:p.start,end:p.end,zone:p.zone,time_precision:p.time_precision,elapsed_ms:record.wall,
  active_ms:record.active,paused_ms:record.paused,estimate_ms:record.initialEstimateMs}};
}

// Aggregate only. Caller selects a period explicitly, not an AI-supplied query.
// Same eligibility and calculations as the real stats engine. Suppress small
// groups rather than returning individual records or task names.
export function analysisPreview(core,records,{days,now}){
 require([7,30,90].includes(days)&&Number.isSafeInteger(now)&&now>=0,"selection");
 const selected=records.filter(r=>r.status==="completed"&&r.startAt>=now-days*86400000&&r.endAt<=now);
 const s=core.stats(selected),packet={packet_version:"0.1",app_id:contract.app_id,kind:"estimate_aggregate",
  period_days:days,completed_count:s.total,eligible_count:s.n,excluded_count:s.excluded};
 const small=s.n<5||s.total<5;
 if(small)return {packet_version:packet.packet_version,app_id:packet.app_id,kind:packet.kind,period_days:days,status:"insufficient_sample"};
 return {...packet,status:"aggregate_preview",metrics:{median_ratio:s.ratio,p25_ratio:s.p25,p75_ratio:s.p75,
  p80_ratio:s.p80,weighted_ratio:s.weighted,mean_absolute_error_ms:s.mae,mean_error_ms:s.bias,on_time_fraction:s.onTime},
  limitations:["descriptive_only","recorded_elapsed_not_actual_work","exclusions_follow_existing_engine","not_anonymous"]};
}
