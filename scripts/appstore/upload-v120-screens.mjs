// 1.2.0 截图批量上传驱动：8 语言 × 7 张（去倒数日版），每语言最多重试 4 次。
// upload-screenshots.mjs 幂等：先清集合内旧图再传，重跑安全。
// 用法：export ASC_KEY_PATH=... ASC_KEY_ID=... ASC_ISSUER_ID=... && node upload-v120-screens.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash, createSign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const VERSION_ID = 'c2b08823-841b-4fab-b174-7cb24b2fd3ea' // 1.2.0 PREPARE_FOR_SUBMISSION
const DIR = 'E:/TT_Calendar_Neo/artifacts/preview/v3-out/final-v120'
const FILES = ['01', '02', '03', '04', '05', '06', '07'].map((n) => join(DIR, `xx-${n}.png`))

const b64url = (b) => Buffer.from(b).toString('base64url')
function jwt() {
  const now = Math.floor(Date.now() / 1000)
  const h = Buffer.from(JSON.stringify({ alg: 'ES256', kid: process.env.ASC_KEY_ID }))
  const p = Buffer.from(JSON.stringify({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' }))
  const si = `${b64url(h)}.${b64url(p)}`
  const der = createSign('SHA256').update(si).sign(readFileSync(process.env.ASC_KEY_PATH))
  let off = 2
  const readInt = () => { const len = der[off + 1]; const v = der.subarray(off + 2, off + 2 + len); off += 2 + len; return v }
  const pad = (v) => { const t = v.length > 32 ? v.subarray(v.length - 32) : v; return Buffer.concat([Buffer.alloc(32 - t.length, 0), t]) }
  const r = readInt(), s = readInt()
  return `${si}.${Buffer.from(Buffer.concat([pad(r), pad(s)])).toString('base64url')}`
}
function api(method, path) {
  const args = ['-sS', '-g', '--max-time', '120', '-X', method, `https://api.appstoreconnect.apple.com${path}`,
    '-H', `Authorization: Bearer ${jwt()}`, '-H', 'Content-Type: application/json']
  const r = spawnSync('curl', args, { encoding: 'utf8' })
  if (r.status !== 0 || !r.stdout.trim()) throw new Error(`${method} ${path} → curl 失败: ${r.stderr || '空响应'}`)
  const out = JSON.parse(r.stdout)
  if (out.errors) throw new Error(`${method} ${path} → ${out.errors[0].title}: ${out.errors[0].detail}`)
  return out
}

// 1) 1.2.0 版本本地化 id 表
const locs = api('GET', `/v1/appStoreVersions/${VERSION_ID}/appStoreVersionLocalizations?limit=30`).data ?? []
const locIds = Object.fromEntries(locs.map((l) => [l.attributes.locale, l.id]))
console.log('1.2.0 version localizations:', Object.keys(locIds).join(', '))
if (Object.keys(locIds).length < 8) throw new Error(`本地化数量异常（${Object.keys(locIds).length}/8），中止`)

// 2) 逐语言上传 7 张
let fail = 0
for (const [lang, locId] of Object.entries(locIds)) {
  let ok = false
  for (let att = 1; att <= 4 && !ok; att++) {
    try {
      console.log(`=== ${lang}（第 ${att} 次）===`)
      const out = execFileSync(
        process.execPath,
        [join(HERE, 'upload-screenshots.mjs'), locId, 'APP_IPHONE_67', ...FILES.map((f) => f.replace('xx', lang))],
        { encoding: 'utf8', timeout: 420_000 },
      )
      for (const l of out.trim().split('\n').filter((l) => /已上传|已建|复用|全部完成/.test(l))) console.log(' ', l.trim())
      ok = out.includes('全部完成')
    } catch (e) {
      const msg = String(e.stdout ?? '') + String(e.stderr ?? e.message ?? '')
      console.error(`  失败: ${msg.split('\n').filter((l) => /Error|失败|curl/.test(l)).slice(0, 3).join(' | ').slice(0, 300)}`)
      if (att < 4) {
        console.log('  15s 后重试…')
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000)
      }
    }
  }
  if (!ok) { console.error(`❌ ${lang} 4 次未成功`); fail++ }
}
console.log(fail === 0 ? 'DRIVER DONE: 8 语言全部成功' : `DRIVER DONE: ${fail} 语言失败`)
process.exit(fail === 0 ? 0 : 1)
