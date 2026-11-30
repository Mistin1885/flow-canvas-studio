import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'
const bundle = await build({ stdin: { contents: `export * from './src/editor/saveQueue'; export * from './src/editor/autosaveSchedule'; export * from './src/editor/draftMerge'`, resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, write: false, platform: 'node', format: 'esm' })
const { SaveQueue, autosaveSchedule, SAVE_IDLE_MS, SAVE_MAX_WAIT_MS, draftPlan } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const base = () => ({ canvas: { id:'qa',name:'QA',workspace:'ws',rev:1 }, graph: {nodes:{A:{id:'A',title:'A',group:'QA',layoutPosition:{x:0,y:0}},B:{id:'B',title:'B',group:'QA'}},edges:[]}, versions:{nodes:{A:1,B:1},edges:{},meta:{}} })
const move = (q,x) => q.enqueue({...q.graph,nodes:{...q.graph.nodes,A:{...q.graph.nodes.A,layoutPosition:{x,y:0}}}})

test('repeated drags coalesce, and reverting an unsent drag needs no write',()=>{
 const q=new SaveQueue(base());move(q,10);move(q,20)
 assert.equal(q.take().ops.length,1);assert.equal(q.flight.ops[0].value.layoutPosition.x,20)
 const other=new SaveQueue(base());move(other,10);move(other,0);assert.equal(other.take(),null)
})
test('slow receipt never replaces later edits, including undo during flight',()=>{
 const q=new SaveQueue(base());move(q,10);const sent=q.take();move(q,20)
 assert.equal(q.take(),sent);q.acknowledge(2)
 assert.equal(q.graph.nodes.A.layoutPosition.x,20);assert.equal(q.base.graph.nodes.A.layoutPosition.x,10)
 const next=q.take();assert.equal(next.ops[0].version,2);assert.notEqual(next.operation_id,sent.operation_id)
 move(q,0);q.acknowledge(3);assert.equal(q.take().ops[0].value.layoutPosition.x,0)
})
test('lost response and reload retain the original operation and the complete tail',()=>{
 const q=new SaveQueue(base());move(q,10);const sent=q.take();move(q,20)
 const restored=SaveQueue.restore(JSON.parse(JSON.stringify(q.journal())))
 assert.deepEqual(restored.take(),JSON.parse(JSON.stringify(sent)));assert.equal(restored.graph.nodes.A.layoutPosition.x,20)
 restored.acknowledge(2);assert.equal(restored.take().ops[0].version,2)
 assert.equal(restored.flight.ops[0].value.layoutPosition.x,20)
})
test('peer revisions are not treated as received, and untouched record versions stay unchanged',()=>{
 const q=new SaveQueue(base());move(q,10);q.take();q.acknowledge(4)
 assert.equal(q.base.canvas.rev,1);assert.deepEqual(q.base.versions.nodes,{A:4,B:1})
 q.enqueue({...q.graph,nodes:{...q.graph.nodes,B:{...q.graph.nodes.B,title:'Mine'}}})
 assert.equal(q.take().ops[0].version,1)
})
test('conflict review includes the tail and keeps unrelated team fields',()=>{
 const q=new SaveQueue(base());move(q,10);q.take();move(q,30)
 const team=base();team.graph.nodes.A.layoutPosition.x=40;team.graph.nodes.B.title='Team';team.canvas.rev=2;team.versions.nodes.A=2;team.versions.nodes.B=2
 const draft=q.recovery();draft.confirmedConflict=true
 const plan=draftPlan(draft,team,{})
 assert.equal(plan.questions.length,1);assert.deepEqual(plan.questions[0].mine,{x:30,y:0})
 assert.deepEqual(plan.questions[0].original,{x:0,y:0})
 assert.equal(plan.graph.nodes.B.title,'Team')
 const resolved=draftPlan(draft,team,{[plan.questions[0].token]:'file'})
 assert.equal(resolved.graph.nodes.A.layoutPosition.x,30);assert.equal(resolved.ops[0].version,2)
})
test('strict shared edits and creation metadata survive an in-flight checkpoint',()=>{
 const q=new SaveQueue(base());move(q,10);q.take()
 q.enqueue({...q.graph,nodes:{...q.graph.nodes,C:{id:'C',title:'New',group:'QA'}}},{createdNode:'C',strict:true,optionEdits:[{kind:'group',from:'Old',to:'QA'}]})
 const restored=SaveQueue.restore(JSON.parse(JSON.stringify(q.journal())))
 restored.acknowledge(2);const next=restored.take()
 assert.equal(next.strict,true);assert.equal(next.createdNode,'C');assert.equal(next.optionEdits.length,1)
 assert.equal(next.ops[0].version,null)
})
test('deleting a node keeps edge removal in the same restored batch',()=>{
 const snap=base();snap.graph.edges=[{from:'A',to:'B',kind:'next',label:''}]
 const q=new SaveQueue(snap)
 q.enqueue({...q.graph,nodes:{B:q.graph.nodes.B},edges:[]})
 const restored=SaveQueue.restore(JSON.parse(JSON.stringify(q.journal())))
 const sent=restored.take()
 assert.deepEqual(sent.ops.map(op=>[op.table,op.remove]),[['nodes',true],['edges',true]])
 restored.acknowledge(2);assert.equal(restored.dirty,false)
 assert.equal(restored.base.versions.nodes.A,undefined)
})
test('an undo of an unconfirmed save survives a checkpoint and sends after its receipt',()=>{
 const q=new SaveQueue(base());move(q,10);const sent=q.take();move(q,0)
 const restored=SaveQueue.restore(JSON.parse(JSON.stringify(q.journal())))
 assert.equal(restored.dirty,true);assert.equal(restored.take().operation_id,sent.operation_id)
 restored.acknowledge(2)
 const undo=restored.take();assert.equal(undo.ops[0].version,2)
 assert.equal(undo.ops[0].value.layoutPosition.x,0)
 restored.acknowledge(3);assert.equal(restored.dirty,false)
})
test('idle sends after two seconds; uninterrupted edits cannot postpone the five-second deadline',()=>{
 let now=0,seq=0;const jobs=new Map(),sent=[]
 const timer=autosaveSchedule(()=>sent.push(now),{set:(f,ms)=>{jobs.set(++seq,{f,at:now+ms});return seq},clear:id=>jobs.delete(id)})
 const advance=ms=>{const end=now+ms;while(true){const pair=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];if(!pair||pair[1].at>end)break;now=pair[1].at;jobs.delete(pair[0]);pair[1].f()}now=end}
 assert.equal(SAVE_IDLE_MS,2000);assert.equal(SAVE_MAX_WAIT_MS,5000)
 timer.schedule();advance(1999);assert.deepEqual(sent,[]);advance(1);assert.deepEqual(sent,[2000])
 timer.schedule();for(let i=0;i<4;i++){advance(1000);timer.schedule()}advance(1000)
 assert.deepEqual(sent,[2000,7000]);timer.schedule();timer.cancel();advance(10000);assert.equal(sent.length,2)
})
