// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { UiProvider } from "../../app/ui-context";
import { WorkspaceProvider, useWorkspace, type WorkspaceContextValue } from "../../app/workspace-context";
import { createBlock, newPage, pageLine } from "../../core/block-tree";
import { emptyWorkspace } from "../../core/workspace-state";
import { pageRecords, recordValue, PERSONAL } from "../../platform/records";
import { committed, database } from "../../platform/storage";
import { setLanguage } from "../../i18n";
import { browserStore } from "../../platform/store-browser";
import { blockRecordId } from "../../platform/record-ids";

it("edits a mixed-format long page through contenteditable and reloads its saved text", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLanguage("en");
  const state=emptyWorkspace(), stamp={now:"2026-01-01T00:00:00Z",author:"test"};
  const doc=newPage("doc","document",null,stamp,"start"), target=newPage("target","document",null,stamp,"child");
  doc.title="Long document";target.title="Link target";
  const n=Number(import.meta.env.VITE_NOTES_LONG_UI_SIZE) || 100;
  doc.block_tree={by_id:{}};
  for(let i=0;i<n;i++){
    const id="b"+i, order=i*1024;
    doc.block_tree.by_id[id]=i%4===1?pageLine(id,target.id,{order}):i%25===3?createBlock(id,"table",{order}):createBlock(id,"text",{order,content:[{text:"中文",marks:{bold:true}},{text:" note "+i}]});
  }
  state.pages={doc,target}; state.roots=[doc.id,target.id];
  const db=await database(), tx=db.transaction("records","readwrite"), done=committed(tx), records=tx.objectStore("records");
  records.clear();
  for(const id of state.roots) for(const ref of pageRecords(state,id)) records.put({scope:PERSONAL,...ref,value:recordValue(state,ref)});
  const roots={collection:"workspace_settings",id:"roots"} as const;
  records.put({scope:PERSONAL,...roots,value:recordValue(state,roots)});await done;
  const mount=document.createElement("div"); document.body.append(mount);
  const root=createRoot(mount); let workspace:WorkspaceContextValue|undefined;
  function ReadWorkspace(){workspace=useWorkspace();return <App/>;}
  const start=performance.now();
  try {
    await act(async()=>{root.render(<WorkspaceProvider><UiProvider><ReadWorkspace/></UiProvider></WorkspaceProvider>)});
    const row=()=>mount.querySelector<HTMLElement>('[data-block-id="b0"] .block__editable');
    await vi.waitFor(async()=>{await act(async()=>{});expect(row()).toBeTruthy()},{timeout:30000});
    const opened=performance.now()-start;
    const field=row()!, text="Edited 长页面";
    const t=performance.now();
    await act(async()=>{field.focus();field.textContent=text;field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:text}));});
    await act(async()=>{await workspace?.document?.flush()});
    const editMs=performance.now()-t;
    expect(row()).toBe(field);
    const saved=await browserStore.snapshot(PERSONAL);
    expect(saved.find(r=>r.id===blockRecordId("doc","b0"))?.value.content).toEqual([{text}]);
    expect(saved.find(r=>r.id===blockRecordId("doc","b3"))?.value.table).toBeTruthy();
    console.log("LONG_UI",{n,openMs:Math.round(opened),editAndFlushMs:Math.round(editMs)});
  } finally {await act(async()=>root.unmount()); mount.remove();vi.unstubAllGlobals();}
},90000);
