/**
 * 1.2.0 元数据上传：建版本 + 8 语言 name/subtitle（TT Calendar 清理版，商标投诉应对）
 * 幂等：重复运行安全（存在即 PATCH）。
 * 用法：export ASC_KEY_PATH=... ASC_KEY_ID=... ASC_ISSUER_ID=... && node release-v120-meta.mjs
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { createSign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const META = JSON.parse(readFileSync(join(__dirname, 'v120', 'metadata.json'), 'utf8'))
const APP_ID = META.appId
const TMP = join(__dirname, 'v120', 'tmp-body.json')
mkdirSync(dirname(TMP), { recursive: true })

function jwt() {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: process.env.ASC_KEY_ID })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    iss: process.env.ASC_ISSUER_ID,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 20 * 60,
    aud: 'appstoreconnect-v1',
  })).toString('base64url')
  const si = `${header}.${payload}`
  const der = createSign('SHA256').update(si).sign(readFileSync(process.env.ASC_KEY_PATH))
  const derToRaw = (d) => {
    let off = 2
    const readInt = () => { if (d[off] !== 0x02) throw new Error('bad DER'); const len = d[off + 1]; const v = d.subarray(off + 2, off + 2 + len); off += 2 + len; return v }
    const r = readInt(); const s = readInt()
    const pad = (v) => {
      const t = v.length > 32 ? v.subarray(v.length - 32) : v
      return Buffer.concat([Buffer.alloc(32 - t.length, 0), t])
    }
    return Buffer.concat([pad(r), pad(s)])
  }
  return `${si}.${Buffer.from(derToRaw(der)).toString('base64url')}`
}

function api(method, path, body) {
  const args = ['-sS', '-g', '--max-time', '120', '-X', method,
    `https://api.appstoreconnect.apple.com${path}`,
    '-H', `Authorization: Bearer ${jwt()}`, '-H', 'Content-Type: application/json']
  if (body) {
    writeFileSync(TMP, JSON.stringify(body))
    args.push('--data', `@${TMP}`)
  }
  const r = spawnSync('curl', args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('curl 失败: ' + r.stderr)
  if (!r.stdout.trim()) return {}
  const out = JSON.parse(r.stdout)
  if (out.errors) {
    const e = out.errors[0]
    throw new Error(`${method} ${path} → ${e.code} ${e.title}: ${e.detail}`)
  }
  return out
}

const LOCALES = ['zh-Hans', 'zh-Hant', 'en-US', 'ja', 'ko', 'fr-FR', 'es-ES', 'ru']

// ── 1) 建 1.2.0 版本 ──
const versions = api('GET', `/v1/apps/${APP_ID}/appStoreVersions?limit=20`).data ?? []
let ver = versions.find((v) => v.attributes.versionString === META.versionString)
if (ver) {
  console.log(`版本 ${META.versionString} 已存在 (${ver.attributes.appStoreState})，复用`)
} else {
  ver = api('POST', '/v1/appStoreVersions', {
    data: {
      type: 'appStoreVersions',
      attributes: { versionString: META.versionString, platform: 'IOS', releaseType: META.releaseType },
      relationships: { app: { data: { type: 'apps', id: APP_ID } } },
    },
  }).data
  console.log('1.2.0 版本已创建:', ver.id)
}
const VERSION_ID = ver.id

// ── 2) 草稿 appInfo localizations（name/subtitle）──
// 坑：1.2.0 创建后 ASC 自动生成第二份 appInfo（PREPARE_FOR_SUBMISSION）；
// 旧 appInfo（READY_FOR_SALE）的 name 锁死 409。必须定位草稿份。
// 遍历 appInfo 找 state=PREPARE_FOR_SUBMISSION 的
const infos = api('GET', `/v1/apps/${APP_ID}/appInfos?limit=10`).data ?? []
const draft = infos.find((a) => a.attributes.appStoreState === 'PREPARE_FOR_SUBMISSION')
const APPINFO_ID_DRAFT = draft?.id ?? META.appInfoId
if (draft) {
  console.log('草稿 appInfo:', APPINFO_ID_DRAFT)
} else {
  console.log('未找到草稿 appInfo，沿用', META.appInfoId)
}
const infoLocs = api('GET', `/v1/appInfos/${APPINFO_ID_DRAFT}/appInfoLocalizations?limit=30`).data ?? []
const infoBy = {}
for (const l of infoLocs) infoBy[l.attributes.locale] = l.id
for (const locale of LOCALES) {
  const attrs = { name: META.locales[locale].name, subtitle: META.locales[locale].subtitle }
  if (infoBy[locale]) {
    api('PATCH', `/v1/appInfoLocalizations/${infoBy[locale]}`, {
      data: { type: 'appInfoLocalizations', id: infoBy[locale], attributes: attrs },
    })
    console.log(`appInfo loc ${locale}: PATCH ok`)
  } else {
    api('POST', `/v1/appInfos/${APPINFO_ID_DRAFT}/appInfoLocalizations`, {
      data: { type: 'appInfoLocalizations', attributes: { locale, ...attrs } },
    })
    console.log(`appInfo loc ${locale}: POST ok`)
  }
}

// ── 3) appStoreVersion localizations（promo/description/whatsNew）──
const verLocs = api('GET', `/v1/appStoreVersions/${VERSION_ID}/appStoreVersionLocalizations?limit=30`).data ?? []
const verBy = {}
for (const l of verLocs) verBy[l.attributes.locale] = l.id
for (const locale of LOCALES) {
  const attrs = {
    promotionalText: META.locales[locale].promotionalText,
    description: META.locales[locale].description,
    whatsNew: META.locales[locale].whatsNew,
  }
  if (verBy[locale]) {
    api('PATCH', `/v1/appStoreVersionLocalizations/${verBy[locale]}`, {
      data: { type: 'appStoreVersionLocalizations', id: verBy[locale], attributes: attrs },
    })
    console.log(`version loc ${locale}: PATCH ok`)
  } else {
    api('POST', `/v1/appStoreVersions/${VERSION_ID}/appStoreVersionLocalizations`, {
      data: { type: 'appStoreVersionLocalizations', attributes: { locale, ...attrs } },
    })
    console.log(`version loc ${locale}: POST ok`)
  }
}

// ── 4) keywords（挂在 appStoreVersionLocalizations，v110 实证的正确挂点）──
for (const locale of LOCALES) {
  const locId = verBy[locale]
  if (!locId) continue
  api('PATCH', `/v1/appStoreVersionLocalizations/${locId}`, {
    data: { type: 'appStoreVersionLocalizations', id: locId, attributes: { keywords: META.locales[locale].keywords } },
  })
}
console.log('keywords 已写入 8 语言')

console.log('\n完成：1.2.0 元数据（TT Calendar 清理版）已全部落库。')
console.log('后续：等 CI 构建 VALID → 关联构建 → 截图 → 提审。')
