// Separate prospective candidate schema. Never creates a timer or writes storage.
import {contract,readDraftJSON} from "./ai-bridge.mjs";
export const nextContract=Object.freeze({...contract,schema_id:"tec.prospective-draft"});
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function nextPreview(raw){
 const env=readDraftJSON(raw);
 if(!exact(env,[...Object.keys(nextContract),"payload"])||!Object.entries(nextContract).every(([k,v])=>env[k]===v))throw Error("contract");
 const p=env.payload;
 if(!exact(p,["kind","title","minutes","estimate_source"])||p.kind!=="prospective"||!(p.title===null||typeof p.title==="string"&&p.title.length<=200)||!(p.minutes===null||Number.isInteger(p.minutes)&&p.minutes>=1&&p.minutes<=10080)||!["user","ai_suggestion","unknown"].includes(p.estimate_source))throw Error("payload");
 if(p.minutes===null&&p.estimate_source!=="unknown"||p.minutes!==null&&p.estimate_source==="unknown")throw Error("source");
 return {title:p.title,minutes:p.minutes,estimate_source:p.estimate_source};
}
export function aggregateLabels(packet){
 if(packet.status!=="aggregate_preview")return [["集計","分析対象が5件未満です"]];
 const pct=x=>Number.isFinite(x)?Math.round(x*100)+"%":"不明";
 const minutes=x=>Number.isFinite(x)?new Intl.NumberFormat("ja-JP",{maximumFractionDigits:1}).format(x/60000)+"分":"不明";
 const m=packet.metrics;
 return [["期間",packet.period_days+"日間"],["完了記録",packet.completed_count+"件"],["分析対象",packet.eligible_count+"件"],["対象外",packet.excluded_count+"件"],["想定時間に対する実績（中央値）",pct(m.median_ratio)],["中央値付近の50%の範囲",pct(m.p25_ratio)+"〜"+pct(m.p75_ratio)],["過去80%点",pct(m.p80_ratio)],["時間加重比",pct(m.weighted_ratio)],["予定内完了率",pct(m.on_time_fraction)],["平均絶対誤差",minutes(m.mean_absolute_error_ms)],["平均誤差（実績−見積）",minutes(m.mean_error_ms)]];
}
