'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const version = /^v(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$/
const key = crypto.createPublicKey({type:'spki', format:'der', key:Buffer.from(
  '302a300506032b6570032100' + '6d3355948dec64e0e43231af556a1ce4881e1a8264134caf5a77f8129ba75ab1', 'hex')})

function verify(tag, item) {
  const {sha256, size, signature} = item
  assert.match(tag, version)
  assert.equal(tag, item.version)
  assert.match(sha256, /^[a-f0-9]{64}$/)
  assert.ok(Number.isSafeInteger(size) && size > 0 && size < 2 ** 31)
  const data = ['EZMACRO/windows/v1', 'publish', tag, sha256, size].join('\n')
  assert.ok(crypto.verify(null, Buffer.from(data), key, Buffer.from(signature, 'base64')), 'Invalid release signature')
}

function compare(a,b) {
  const x = a.slice(1).split('.').map(Number), y = b.slice(1).split('.').map(Number)
  return x[0]-y[0] || x[1]-y[1] || x[2]-y[2]
}

async function request(url, headers={}, method='GET') {
  const response = await fetch(url,{headers,method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)})
  if (!response.ok) throw Error(method+' '+url+' HTTP '+response.status)
  if (method==='GET') return response.json()
}

async function* pages(api, path) {
  for (let page=1;;page++) {
    const rows = await api(path+(path.includes('?')?'&':'?')+'per_page=100&page='+page)
    assert.ok(Array.isArray(rows))
    yield* rows
    if (rows.length<100) return
  }
}

// Only the origin knows whether both regions have confirmed the active build.
// The archive flag alone is insufficient: also require two live predecessors.
async function snapshot() {
  const [selected, records] = await Promise.all([
    request('https://ezmacro.fun/v2/download'), request('https://download.ezmacro.fun/catalog')
  ])
  const catalog = new Map()
  for (const item of records) {
    if (!item.signature) continue // pre-signing imports are never deletion candidates
    verify(item.version,item)
    assert.ok(!catalog.has(item.version),'Duplicate release in catalog')
    catalog.set(item.version,item)
  }
  const live = catalog.get(selected.version)
  assert.ok(live && !live.archived && live.sha256===selected.sha256 && live.size===selected.size,
    'Selection not confirmed in signed catalog')
  return {live,catalog}
}

function rollback({live,catalog}) {
  return [...catalog.values()].filter(r=>!r.archived && compare(r.version,live.version)<0)
    .sort((a,b)=>compare(b.version,a.version)).slice(0,2)
}

function candidates(state) {
  const kept = rollback(state)
  if (kept.length<2) return []
  return [...state.catalog.values()].filter(r=>r.archived===true && compare(r.version,kept[1].version)<0)
}

function matches(item, record) {
  return item && item.version===record.version && item.size===record.size && item.sha256===record.sha256
}

async function clean(mirror, apply=false, read=snapshot) {
  const state = await read()
  const items = await mirror.list()
  const checkLive = () => assert.ok(items.some(x=>matches(x,state.live)), 'Active file missing or changed on mirror')
  checkLive()
  // A complete origin catalog does not prove that the local mirror can roll back.
  const locate = record => items.find(x=>matches(x,record))
  if (!rollback(state).every(locate)) {
    console.warn('Cleanup skipped: incomplete rollback files on mirror')
    return 0
  }
  let count=0
  for (const record of candidates(state)) {
    for (const item of items.filter(x=>matches(x,record))) {
      if (apply) {
        const updated = await read()
        assert.ok(matches(updated.live,state.live), 'Selection changed')
        assert.ok(candidates(updated).some(x=>matches(x,record)), 'Release no longer retired')
        assert.ok(matches(await mirror.inspect(item.id),record), 'Retired file changed')
        for (const required of [updated.live,...rollback(updated)]) {
          const copy = locate(required)
          assert.ok(copy && matches(await mirror.inspect(copy.id),required), 'Required file missing or changed')
        }
        await mirror.remove(item.id)
      }
      console.log(apply?'Removed':'Would remove',item.version,item.id,item.size)
      count++
    }
  }
  console.log('Selected',state.live.version,'verified files',items.length,'eligible',count)
  return count
}
module.exports={clean,verify,request,pages,version,candidates}
