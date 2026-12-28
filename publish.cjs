'use strict'
const {execFileSync} = require('node:child_process')
const {verify} = require('./retention.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')

function publish() {
  const tag = process.env.GITHUB_REF_NAME
  const metadata = execFileSync('git', ['for-each-ref', '--format=%(contents)', 'refs/tags/' + tag])
  const item = JSON.parse(metadata)
  verify(tag, item)
  const file = 'EZMACRO.exe'
  const url = 'https://gitlab.com/api/v4/projects/90822512/packages/generic/ezmacro/' + tag + '/' + file
  execFileSync('curl', ['--proto', '=https', '--fail', '--location', '--silent', '--show-error',
    '--retry', '3', '--max-time', '600', '--max-filesize', String(item.size), '--output', file, url])
  assert.equal(fs.statSync(file).size, item.size)
  assert.equal(execFileSync('sha256sum', [file], {encoding:'utf8'}).split(' ')[0], item.sha256)
  const gh = (...args) => execFileSync('gh', ['release', ...args], {encoding:'utf8'})
  const releases = JSON.parse(gh('list', '--limit', '100', '--json', 'tagName,isDraft'))
  if (!releases.some(r => r.tagName === tag)) {
    gh('create', tag, '--draft', '--verify-tag', '--title', 'EZMACRO ' + tag,
      '--notes', 'Windows · Portable\n\nSHA-256 `' + item.sha256 + '`\n\n[GitLab](' + url + ')')
  }
  const current = () => JSON.parse(gh('view', tag, '--json', 'isDraft,assets,databaseId'))
  let release = current()
  if (release.isDraft && !release.assets.length) {
    gh('upload', tag, file)
    release = current()
  }
  const api = JSON.parse(execFileSync('gh', ['api', 'repos/{owner}/{repo}/releases/' + release.databaseId]))
  const asset = api.assets.find(a => a.name === file)
  assert.equal(asset?.size, item.size)
  assert.equal(asset.digest, 'sha256:' + item.sha256)
  if (release.isDraft) gh('edit', tag, '--draft=false')
}

if (require.main === module) publish()
module.exports = {verify}
