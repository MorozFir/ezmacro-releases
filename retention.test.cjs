'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {clean,verify,pages} = require('./retention.cjs')
const row=(version,archived=false)=>({version,id:version,size:123,sha256:version,archived})
const live=row('v1.10.0')
const old=row('v1.9.4',true)
const records=[live,old,row('v1.9.8'),row('v1.9.6'),row('v1.10.1'),row('v1.9.7',true)]
const state={live,catalog:new Map(records.map(r=>[r.version,r]))}
function fixture(items=records) {
  const removed=[]
  return {removed, list:async()=>items, inspect:async id=>items.find(x=>x.id===id), remove:async id=>removed.push(id)}
}
test('dry run, then remove only archived versions below both rollback builds',async()=>{
  const mirror=fixture()
  assert.equal(await clean(mirror,false,async()=>state),1)
  assert.deepEqual(mirror.removed,[])
  await clean(mirror,true,async()=>state)
  assert.deepEqual(mirror.removed,[old.id])
})
test('no removal when the active file differs, a rollback is missing or a file is unrelated',async()=>{
  const mirror=fixture([live,{...old,size:1},row('v1.0.0')])
  assert.equal(await clean(mirror,true,async()=>state),0)
  const catalog=new Map(state.catalog)
  catalog.delete('v1.9.6')
  assert.equal(await clean(fixture(),true,async()=>({live,catalog})),0)
  await assert.rejects(clean(fixture([{...live,sha256:'other'},old]),true,async()=>state))
})
test('recheck selection, archive flag and both file identities before deletion',async()=>{
  for (const changed of [{...state,live:old},{live,catalog:new Map()}]) {
    const mirror=fixture()
    let n=0
    await assert.rejects(clean(mirror,true,async()=>n++?changed:state))
    assert.deepEqual(mirror.removed,[])
  }
  for(const id of [live.id,old.id]) {
    const mirror=fixture()
    const inspect=mirror.inspect
    mirror.inspect=async i=>i===id?null:inspect(i)
    await assert.rejects(clean(mirror,true,async()=>state))
    assert.deepEqual(mirror.removed,[])
  }
})
test('a forged publish record cannot authorize deletion',()=>{
  assert.throws(()=>verify(live.version,{...live,sha256:'a'.repeat(64),signature:Buffer.alloc(64).toString('base64')}),/Invalid release signature/)
})
test('read every page before mutation',async()=>{
  const all=[]
  for await (const item of pages(async path=>path.endsWith('page=1')?Array(100).fill(1):[2],'/releases')) all.push(item)
  assert.equal(all.length,101)
  assert.equal(all[100],2)
})

test('a complete catalog cannot substitute for rollback files on this mirror', async()=>{
  for (const items of [[live,old], [live,old,row('v1.9.8')], [live,old,row('v1.9.8'),{...row('v1.9.6'),size:1}]]) {
    const mirror=fixture(items)
    assert.equal(await clean(mirror,true,async()=>state),0)
    assert.deepEqual(mirror.removed,[])
  }
  const mirror=fixture()
  const inspect=mirror.inspect
  mirror.inspect=id=>id==='v1.9.6'?null:inspect(id)
  await assert.rejects(clean(mirror,true,async()=>state),/Required file/)
  assert.deepEqual(mirror.removed,[])
})
