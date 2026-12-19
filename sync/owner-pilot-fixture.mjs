// Test-only constants shared by the two-device pilot client/server. No real data.
import {canonical} from "./protocol.mjs";
const A={
  "id": "tec-owner-pilot-fixture-001",
  "title": "【架空】同期検収 A",
  "initialEstimateMs": 600000,
  "estimateBasis": "elapsed",
  "entryMode": "prospective",
  "startAt": 1767312000000,
  "plannedEndAt": 1767312600000,
  "zone": "Asia/Tokyo",
  "offset": -540,
  "status": "completed",
  "events": [
    {
      "type": "start",
      "at": 1767312000000
    },
    {
      "type": "complete",
      "at": 1767312720000
    }
  ],
  "qualityFlags": [],
  "endAt": 1767312720000,
  "wall": 720000,
  "active": 720000,
  "paused": 0
};
const B={...A,id:"tec-owner-pilot-fixture-002",title:"【架空】同期検収 B"};
const conflictA={...A,title:"【架空】同期検収 A（競合）"};
export const isOwnerFixtureId=id=>id===A.id||id===B.id;
export const fixtureRecord=(variant="A")=>structuredClone(variant==="B"?B:variant==="conflictA"?conflictA:A);
export const fixturePatch=(variant="A")=>({schema_version:1,active:null,records:[fixtureRecord(variant)],predictionTrials:[]});
const unit=record=>({archiveVersion:1,id:record.id,status:"completed",record,trial:null});
const allowed=new Set([canonical(unit(A)),canonical(unit(B)),canonical(unit(conflictA))]);
export const isOwnerFixture=raw=>{try{return allowed.has(canonical(raw));}catch{return false;}};
export const isOwnerFixtureRecord=raw=>isOwnerFixture(unit(raw));
