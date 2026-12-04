// 1.2.0 提审（复刻 1.1.0 submit 三步：reviewSubmissions → items → submitted）
// 前置：元数据已落库、build 102 已关联、8 语言截图已传。
// 用法：export ASC_KEY_PATH=... ASC_KEY_ID=... ASC_ISSUER_ID=... && node submit-v120.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { createSign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_ID = '6814356398'
const VERSION_ID = 'c2b08823-841b-4fab-b174-7cb24b2fd3ea'

function jwt() {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: process.env.ASC_KEY_ID })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    iss: process.env.ASC_ISSUER_ID, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 1200,
    aud: 'appstoreconnect-v1',
  })).toString('base64url')
  const si = `${header}.${payload}`
  const der = createSign('SHA256').update(si).sign(readFileSync(process.env.ASC_KEY_PATH))
  let off = 2
  const readInt = () => { if (der[off] !== 0x02) throw new Error('bad DER'); const len = der[off + 1]; const v = der.subarray(off + 2, off + 2 + len); off += 2 + len; return v }
  const pad = (v) => { const t = v.length > 32 ? v.subarray(v.length - 32) : v; return Buffer.concat([Buffer.alloc(32 - t.length, 0), t]) }
  return `${si}.${Buffer.from(Buffer.concat([pad(readInt()), pad(readInt())])).toString('base64url')}`
}
function api(method, path, body) {
  const args = ['-sS', '-g', '--max-time', '120', '-X', method, `https://api.appstoreconnect.apple.com${path}`,
    '-H', `Authorization: Bearer ${jwt()}`, '-H', 'Content-Type: application/json']
  if (body) {
    writeFileSync(join(HERE, 'v120', 'tmp-submit.json'), JSON.stringify(body))
    args.push('--data', `@${join(HERE, 'v120', 'tmp-submit.json')}`)
  }
  const r = spawnSync('curl', args, { encoding: 'utf8' })
  if (r.status !== 0 || !r.stdout.trim()) throw new Error(`${method} ${path} → curl 失败: ${r.stderr || '空响应'}`)
  const out = JSON.parse(r.stdout)
  if (out.errors) throw new Error(`${method} ${path} → ${out.errors[0].code} ${out.errors[0].title}: ${out.errors[0].detail}`)
  return out
}

const ver = (api('GET', `/v1/appStoreVersions/${VERSION_ID}?limit=1`).data)
  ?? (api('GET', `/v1/apps/${APP_ID}/appStoreVersions?limit=20`).data ?? []).find((v) => v.attributes.versionString === '1.2.0')
const state = ver.attributes.appStoreState
console.log('1.2.0 state:', state)
if (['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE', 'READY_FOR_SALE'].includes(state)) {
  console.log('版本已在审核流中/已就绪 — 无需重复提交')
  process.exit(0)
}

// 挂构建校验（readiness 双保险）
const rel = api('GET', `/v1/appStoreVersions/${VERSION_ID}/relationships/build`)
const buildId = rel.data?.id
if (!buildId) throw new Error('版本未挂构建（先跑关联脚本）')
const build = api('GET', `/v1/builds/${buildId}`).data
console.log(`挂载构建 #${build.attributes.version}: ${build.attributes.processingState}`)
if (build.attributes.processingState !== 'VALID') throw new Error('构建非 VALID')

const rs = api('POST', '/v1/reviewSubmissions', {
  data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' },
    relationships: { app: { data: { type: 'apps', id: APP_ID } } } },
}).data
console.log('reviewSubmission:', rs.id, rs.attributes.state)
api('POST', '/v1/reviewSubmissionItems', {
  data: { type: 'reviewSubmissionItems',
    relationships: {
      reviewSubmission: { data: { type: 'reviewSubmissions', id: rs.id } },
      appStoreVersion: { data: { type: 'appStoreVersions', id: VERSION_ID } },
    } },
})
api('PATCH', `/v1/reviewSubmissions/${rs.id}`, {
  data: { type: 'reviewSubmissions', id: rs.id, attributes: { submitted: true } },
})
console.log('1.2.0 已提交审核（submission', rs.id, '）')
