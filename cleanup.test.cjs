'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {releases}=require('./cleanup.cjs')
test('skip drafts, prereleases, unrelated assets and malformed metadata',async()=>{
  const asset={name:'EZMACRO.exe',state:'uploaded',digest:'sha256:'+'a'.repeat(64),size:50}
  const item={id:123,tag_name:'v1.5.16',assets:[asset]}
  const repo=releases(async path=>{
    if (path.startsWith('/releases?')) return [item,{...item,draft:true},{...item,prerelease:true},
      {...item,tag_name:'v1.0.0-rc'},{...item,assets:[asset,asset]},
      {...item,assets:[{...asset,name:'something-else'}]},{...item,assets:[{...asset,digest:null}]}]
    if (path==='/releases/123') return item
    assert.fail(path)
  })
  const live=await repo.inspect(123)
  assert.equal(live.sha256,'a'.repeat(64))
  assert.deepEqual(await repo.list(),[live])
})
