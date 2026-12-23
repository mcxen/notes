"""Offline production-UI benchmark. Serve built Notes folders named base and fixed
inside a directory passed as argv[1]. argv[2] is a local Chromium executable;
optional remaining arguments are block counts. Uses Python Playwright.
Use --builds base candidate fixed for a three-way comparison. --checks-only
uses a build named fixed. The profile, IndexedDB records, images and HTTP server
are temporary and local. Chromium, Python and Playwright are optional test tools.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path
import statistics
from threading import Thread
from playwright.sync_api import sync_playwright

SEED = """async (n) => {
 const db=await new Promise((res,rej)=>{const r=indexedDB.open('open-notes-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('records',{keyPath:['scope','collection','id']});r.result.createObjectStore('files');};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
 const tx=db.transaction(['records','files'],'readwrite'), records=tx.objectStore('records');
 const put=(collection,id,value)=>records.put({scope:'personal',collection,id,value});
 const stamp='2026-01-01T00:00:00Z';
 for(const [id,name] of [['doc','Long document'],['target','Link target']]) put('pages',id,{id,title_content:[{text:name}],kind:'document',icon:'',created_at:stamp,updated_at:stamp,created_by:'test',updated_by:'test'});
 put('workspace_settings','roots',{roots:['doc','target']});
 const file={name:'one.png',owner:'bench',path:'files/one.png',type:'image/png',size:68,width:1,height:1};
 const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
 tx.objectStore('files').put(new Blob([bytes],{type:'image/png'}),'personal\\nfiles/one.png');
 for(let i=0;i<n;i++) {
   const id='b'+i, block={id,page:'doc',order:(i+1)*1024,kind:'text',content:[{text:'中文',marks:{bold:true}},{text:' note '+i}]};
   if(i%4===1) block.content=[{embed:{mention:{kind:'page',page_id:'target'}}}];
   else if(i%40===3) {block.kind='table';block.table={columns:[{id:'c'}],rows:{r:{order:1024,cells:{c:[{text:'单元格'}]}}}};}
   else if(i%40===6) block.content=[{embed:{mention:{kind:'image',file}}}];
   put('blocks','3_doc_'+id,block);
 }
 await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error);});db.close();
}"""

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def check_peer(ctx, first, url):
    peer = ctx.new_page()
    peer.goto(url)
    row = lambda tab, block: tab.locator('[data-block-id="' + block + '"] .block__editable').first
    row(peer, 'b0').wait_for()
    assert 'ABCDEF' in row(peer, 'b0').inner_text()
    row(peer, 'b2').click()
    peer.keyboard.press('End')
    peer.keyboard.insert_text('Peer edit')
    first.wait_for_function("document.querySelector('[data-block-id=b2] .block__editable')?.textContent.includes('Peer edit')")
    first.reload()
    assert 'ABCDEF' in row(first, 'b0').inner_text() and 'Peer edit' in row(first, 'b2').inner_text()
    print('PEER committed edits visible in both tabs and after cold reload', flush=True)
    peer.close()

def check_editor(browser, origin):
    """The actual production entry and store. Only generated records go in it."""
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US')
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
    page = ctx.new_page()
    page.set_default_timeout(45000)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto(origin + '/')
    page.evaluate(SEED, 1000)
    page.evaluate("""async () => {
      const db = await new Promise(res => { const r = indexedDB.open('open-notes-v1'); r.onsuccess=()=>res(r.result); });
      const tx=db.transaction('records','readwrite'), store=tx.objectStore('records');
      for(const [id, fields] of [['b996',{kind:'toggle', collapsed:true}], ['b998',{parent_id:'b996',content:[{text:'折叠叶子远端查找'}]}]]) {
        const r=store.get(['personal','blocks','3_doc_'+id]);
        r.onsuccess=()=>{const rec=r.result;store.put({...rec,value:{...rec.value,...fields}});};
      }
      await new Promise((r,j)=>{tx.oncomplete=r; tx.onabort=()=>j(tx.error);});db.close();
    }""")
    page.goto(origin + '/fixed/#doc', wait_until='domcontentloaded')
    row = lambda i: page.locator('[data-block-id=b%d]' % i).first
    field = lambda i: row(i).locator('.block__editable').first
    field(0).wait_for()
    row(999).wait_for(state='attached')
    assert row(998).count() == 0
    # Both shortcuts and pointer margins address the same real, named buttons.
    add = row(10).get_by_role('button',name='Add below')
    assert add.count() == 1
    row(10).hover()
    add.hover()
    page.get_by_role('tooltip').filter(has_text='Click to add below').wait_for()
    handle = row(10).get_by_role('button',name='Line options')
    handle.click()
    page.locator('[role=menu]').first.wait_for()
    page.keyboard.press('Escape')
    picture = row(6).locator('.mention[data-mention=image]')
    page.wait_for_function("document.querySelector('[data-block-id=b6] .mention')?.style.backgroundImage.includes('blob:')")
    assert picture.get_attribute('data-alone') is not None
    # Distant text hosts remain real and addressable in Chromium's AX tree.
    cdp = ctx.new_cdp_session(page)
    root = cdp.send('DOM.getDocument', {'depth':0})['root']['nodeId']
    remote_field = cdp.send('DOM.querySelector', {'nodeId':root, 'selector':'[data-block-id=b994] .block__editable'})['nodeId']
    ax = cdp.send('Accessibility.getPartialAXTree', {'nodeId':remote_field,'fetchRelatives':False})['nodes']
    assert any(not n.get('ignored') and n.get('role',{}).get('value') == 'textbox'
               and 'note 994' in n.get('value',{}).get('value','') for n in ax), ax
    # A real CDP composition updates the existing editing host, then commits.
    target=field(8)
    target.click()
    page.keyboard.press('End')
    target.evaluate('(e)=>{window.compositionField=e;window.steps=[];for(const t of ["compositionstart","compositionupdate","compositionend"])e.addEventListener(t,()=>steps.push(t));}')
    for value in ['ni', '你']:
        cdp.send('Input.imeSetComposition', {'text':value, 'selectionStart':len(value), 'selectionEnd':len(value)})
    cdp.send('Input.insertText', {'text':'你好'})
    assert page.evaluate('document.activeElement === compositionField && steps.includes("compositionstart") && steps.includes("compositionend")')
    saved = """async ([id,needle]) => {
      const db = await new Promise(res=>{const r=indexedDB.open('open-notes-v1');r.onsuccess=()=>res(r.result)});
      const value=await new Promise(res=>{const r=db.transaction('records').objectStore('records').get(['personal','blocks','3_doc_'+id]);r.onsuccess=()=>res(r.result?.value)});db.close();
      return value && JSON.stringify(value).includes(needle);
    }"""
    page.wait_for_function(saved,arg=['b8','你好'])
    # A cross-host browser selection, the same range the editor's drag handler
    # creates. Verify Notes' clipboard payload, then cut and undo/redo it.
    def clip(kind, start=10, end=11):
        return page.evaluate("""([kind,start,end]) => {
          const host=id=>document.querySelector('[data-block-id=b'+id+'] .block__editable');
          const first=host(start), last=host(end);
          const range=document.createRange();range.setStart(first.firstChild.firstChild,0);range.setEnd(last.lastChild,last.lastChild.length);
          first.focus();const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
          const clip=new DataTransfer(),event=new ClipboardEvent(kind,{bubbles:true,cancelable:true,clipboardData:clip});
          first.dispatchEvent(event);return [clip.getData('text/plain'),clip.getData('text/html'),event.defaultPrevented];
        }""",[kind,start,end])
    distant = clip('copy',32,992)
    assert distant[2] and 'note 32' in distant[0] and 'note 440' in distant[0] and 'note 992' in distant[0]
    page.evaluate('getSelection().removeAllRanges()')
    first, last = field(10), field(11)
    first.scroll_into_view_if_needed()
    a, b = first.bounding_box(), last.bounding_box()
    page.mouse.move(a['x']+3,a['y']+a['height']/2)
    page.mouse.down()
    page.mouse.move(b['x']+75,b['y']+b['height']/2,steps=7)
    page.mouse.up()
    assert page.evaluate("""()=>{const s=getSelection();const row=n=>n?.parentElement?.closest('[data-block-id]')?.dataset.blockId;
      return row(s.anchorNode)==='b10' && row(s.focusNode)==='b11' && !s.isCollapsed;}""")
    original10=field(10).inner_text()
    copied=clip('copy')
    assert copied[2] and 'note 10' in copied[0] and 'note 11' in copied[0] and '<strong>' in copied[1]
    cut=clip('cut')
    assert cut[2] and copied[0] == cut[0]
    row(11).wait_for(state='detached')
    page.keyboard.press('Control+z')
    assert field(10).inner_text() == original10 and 'note 11' in field(11).inner_text()
    page.keyboard.press('Control+Shift+z')
    row(11).wait_for(state='detached')
    page.keyboard.press('Control+z')
    assert field(11).inner_text().endswith('note 11')
    # Find paints many matches; a separate unique hit has to open its folded
    # parent and scroll to its distant, still-editable field.
    field(2).click()
    page.keyboard.press('Control+f')
    search=page.locator('.findbar input').first
    search.fill('note ')
    page.wait_for_function("(CSS.highlights.get('find-match')?.size ?? 0) > 100")
    search.fill('折叠叶子远端查找')
    page.wait_for_function("document.querySelector('[data-block-id=b998] .block__editable')?.textContent==='折叠叶子远端查找'")
    page.wait_for_function("""()=>{const r=document.querySelector('[data-block-id=b998]').getBoundingClientRect();return r.y >=0 && r.y < innerHeight;}""")
    page.keyboard.press('Escape')
    assert page.evaluate("getSelection().toString()") == '折叠叶子远端查找'
    # Select a table row with the keyboard, then use the lazily measured
    # hover grip. Resize the viewport; the table must still fit its container.
    table=row(3)
    cell=table.locator('.stbl__text').first
    assert cell.inner_text()=='单元格'
    cell.click()
    page.keyboard.press('Escape')
    table.locator('.stbl__range').wait_for()
    assert table.locator('.stbl__range').bounding_box()['height'] > 0
    cell.hover()
    grip=table.get_by_role('button',name='Row 1 options')
    grip.click()
    page.locator('[role=menu]').first.wait_for()
    page.keyboard.press('Escape')
    page.set_viewport_size({'width':820,'height':700})
    page.wait_for_function("""()=>{const t=document.querySelector('[data-block-id=b3] .stbl');
      return t && Math.abs(t.clientWidth-t.querySelector('.stbl__table').getBoundingClientRect().width)<3;}""")
    assert cell.inner_text()=='单元格'
    assert not errors, errors
    print('EDITOR: labelled margin, tooltip, menu, local image, CDP Chinese composition + saved text, pointer selection, rich copy/cut across hosts and copy across distant rows, offscreen textbox AX role, undo/redo, bulk highlights, folded distant find, table selection/grip after resize passed',flush=True)
    ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("chromium")
    parser.add_argument("counts", type=int, nargs="*")
    parser.add_argument("--builds", nargs="+", default=["base", "fixed"])
    parser.add_argument("--check-editor", action="store_true", help="Exercise mixed editor interactions in an additional fixed-build context.")
    parser.add_argument("--checks-only", action="store_true", help="Skip timing and run the editor checks instead.")
    args = parser.parse_args()
    root=args.root.resolve()
    port=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
    Thread(target=port.serve_forever,daemon=True).start()
    url='http://127.0.0.1:'+str(port.server_address[1])
    try:
        with sync_playwright() as pl:
            browser=pl.chromium.launch(executable_path=args.chromium,headless=True,args=['--disable-dev-shm-usage','--disable-background-networking'])
            for n in ([] if args.checks_only else args.counts or [100,1000,5000]):
                for build in args.builds:
                    ctx=browser.new_context(viewport={'width':1280,'height':800})
                    # Do not contact any remote host from the synthetic app.
                    ctx.route('**/*',lambda r: r.continue_() if r.request.url.startswith(url+'/') else r.abort())
                    tab=ctx.new_page()
                    tab.set_default_timeout(120000)
                    tab.goto(url+'/')
                    tab.evaluate(SEED,n)
                    tab.add_init_script("""window.testTasks=[];new PerformanceObserver(list=>window.testTasks.push(...list.getEntries().map(x=>({at:x.startTime,ms:x.duration})))).observe({type:'longtask',buffered:true});""")
                    tab.goto(url+'/'+build+'/#doc',wait_until='domcontentloaded')
                    tab.locator('[data-block-id="b'+str(n-1)+'"]').first.wait_for(state='attached')
                    tab.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
                    opened=tab.evaluate("performance.now()")
                    field=tab.locator('[data-block-id="b0"] .block__editable').first
                    field.click()
                    tab.keyboard.press('End')
                    tab.evaluate("window.originalField=document.activeElement")
                    samples=[]
                    for letter in 'ABCDEF':
                        at=tab.evaluate('performance.now()')
                        tab.keyboard.insert_text(letter)
                        tab.wait_for_function("""async (letter)=>{
                            const db=await new Promise(res=>{const r=indexedDB.open('open-notes-v1');r.onsuccess=()=>res(r.result)});
                            const text=await new Promise(res=>{const r=db.transaction('records').objectStore('records').get(['personal','blocks','3_doc_b0']);r.onsuccess=()=>res(JSON.stringify(r.result?.value?.content));}); db.close();
                            return text?.includes(letter);
                        }""",arg=letter,polling='raf')
                        tab.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
                        samples.append(round(tab.evaluate('performance.now()')-at,1))
                    assert tab.evaluate('originalField===document.activeElement') and 'ABCDEF' in field.inner_text()
                    assert tab.locator('.stbl__text').first.inner_text()=='单元格'
                    tasks=tab.evaluate('window.testTasks')
                    print(json.dumps(dict(build=build,n=n,openMs=round(opened),editMs=samples,medianEditMs=statistics.median(samples),maxOpenTaskMs=max([t['ms'] for t in tasks if t['at']<opened] or [0]),maxTypingTaskMs=max([t['ms'] for t in tasks if t['at']>=opened] or [0]),domNodes=tab.locator('*').count())),flush=True)
                    if n == 100 and build == 'fixed':
                        check_peer(ctx,tab,url+'/'+build+'/#doc')
                    ctx.close()
            if args.check_editor or args.checks_only:
                check_editor(browser, url)
            browser.close()
    finally:
        port.shutdown();port.server_close()
if __name__=='__main__':main()
