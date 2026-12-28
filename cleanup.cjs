'use strict'
const assert = require('node:assert/strict')
const {clean,request,version,pages} = require('./retention.cjs')
const repository = 'MorozFir/ezmacro-releases'
const api = (path,method) => request('https://api.github.com/repos/'+repository+path,
  process.env.GH_TOKEN ? {Authorization:'Bearer '+process.env.GH_TOKEN} : {},method)

function release(item) {
  if (!Number.isSafeInteger(item.id) || item.id<=0 || item.draft || item.prerelease ||
      !version.test(item.tag_name) || item.assets.length!==1) return
  const asset=item.assets[0]
  if (asset.name!=='EZMACRO.exe' || asset.state!=='uploaded' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) return
  return {id:item.id,version:item.tag_name,sha256:asset.digest.slice(7),size:asset.size}
}

function releases(call=api) {
  return {
    async list() {
      const result=[]
      for await (const item of pages(call,'/releases')) {
        const row=release(item)
        if (row) result.push(row)
      }
      return result
    },
    async inspect(id) {
      const item=await call('/releases/'+id)
      assert.equal(item.id,id)
      return release(item)
    },
    remove:id=>call('/releases/'+id,'DELETE')
  }
}
if (require.main===module) {
  const apply=process.argv[2]==='--apply'
  if (apply) {
    assert.equal(process.env.GITHUB_REPOSITORY,repository)
    assert.equal(process.env.GITHUB_REF,'refs/heads/main')
    assert.ok(['schedule','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))
    assert.ok(process.env.GH_TOKEN)
  }
  clean(releases(),apply).catch(err=>{console.error(err.message);process.exitCode=1})
}
module.exports={releases}
