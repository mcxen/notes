import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createBlock, newPage, pageLine } from "../../core/block-tree";
import { emptyWorkspace } from "../../core/workspace-state";
import { composeTree, routeTransaction } from "./composite";
import { layout } from "./layout";
import { outsideLinks, referenceIndex } from "./mentions";
import { updateBlockContent } from "./editor-commands";
import { recordsOfPath, pageRecords, recordValue } from "../../platform/records";
import { committed, database } from "../../platform/storage";
import { browserStore } from "../../platform/store-browser";
import { Plane } from "../../platform/plane";
import { blockRecordId } from "../../platform/record-ids";

const run = import.meta.env.VITE_NOTES_LONG_BENCH ? it : it.skip;
run.each([100, 1000, 5000])("synthetic mixed document of %i rows", async (size) => {
  const stamp = {now: "2026-01-01T00:00:00Z", author:"test"};
  const state = emptyWorkspace();
  const page = newPage("doc", "document", null, stamp, "empty");
  page.title = "长页";
  const target = newPage("target", "document", null, stamp, "child");
  target.title = "引用";
  page.block_tree = {by_id:{}};
  const ids: string[] = [];
  for (let i=0;i<size;i++) {
    const id = "b" + i, order=i*1024;
    const b = i%4===1 ? pageLine(id,"target",{order}) : i%17===2 ? createBlock(id,"table",{order}) : i%17===3 ? createBlock(id,"code",{order,content:[{text:"const a = 1;"}]}) : createBlock(id,"text",{order, content:[{text:"本机缓存 ",marks:{bold:true}},{text:"line "+i}]});
    page.block_tree.by_id[id]=b;
    if (i%4===1) ids.push(id);
  }
  state.pages={doc:page,target}; state.roots=["doc","target"];
  const disallow = () => false;
  const timing = (fn:()=>void) => {
    const samples:number[]=[];
    for(let j=0;j<7;j++) { const at=performance.now(); fn(); if (j) samples.push(performance.now()-at); }
    return Number(samples.sort((a,b)=>a-b)[3].toFixed(3));
  };
  const comp=composeTree(state.pages,page,disallow);
  const route=timing(()=>{ const tx=updateBlockContent(comp.tree,"b0",[{text:"编辑"}])!; const out=routeTransaction(comp,state.pages,tx,{...stamp,newId(){throw Error("unexpected");}}); expect(out[0].path.at(-1)).toBe("b0"); });
  const geometry=timing(()=>{ expect(layout(comp.tree).rows).toHaveLength(size); });
  const metadata=timing(()=>{ for(let j=0;j<30;j++) recordsOfPath(state,["pages","doc","updated_at"]); });
  const index=referenceIndex(state.pages);
  const refs=timing(()=>{ for(const id of ids) { void id; if (outsideLinks(index,"target",null).length!==ids.length) throw Error("count"); } });
  const db=await database(), t=db.transaction("records","readwrite"), done=committed(t), store=t.objectStore("records");store.clear();
  for(const ref of pageRecords(state,"doc")) store.put({scope:"personal",...ref,value:recordValue(state,ref)});
  await done;
  const plane=await Plane.open(undefined,browserStore);
  const snap=vi.spyOn(browserStore,"snapshot");
  const start=performance.now();
  for(let i=0;i<5;i++) await plane.write({action:"patch",collection:"blocks",id:blockRecordId("doc","b0"),patch:{content:[{text:"edited "+i}]}});
  // Time through the fifth acknowledgement and its local visible value, not
  // the completion of any redundant full reads that may still be queued.
  await vi.waitFor(()=>expect((plane.get({collection:"blocks",id:blockRecordId("doc","b0")}) as {content?: unknown})?.content).toEqual([{text:"edited 4"}]));
  const writes=performance.now()-start;
  const fullReads=snap.mock.calls.length;
  snap.mockRestore(); await plane.close();
  console.log("LONGPAGE",JSON.stringify({size,routeMs:route,layoutMs:geometry,thirtyMetadataMs:metadata,drawLinkCountsMs:refs,write5Ms:Math.round(writes),fullReads}));
},60000);
