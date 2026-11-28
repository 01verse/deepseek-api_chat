#!/usr/bin/env node
/**
 * 版本号同步：package.json 是唯一数据源。
 *
 * 背景：Web 侧（dist/index.html 的 application-version meta、设置里的「关于」页）
 * 由 rspack 直接从 package.json 读取，天然一致；但 Android 的
 * android/app/build.gradle 里 versionName / versionCode 是独立硬编码的，
 * 升级时容易漏改，导致应用内显示与安装包版本长期对不上。
 *
 * 用法：
 *   node scripts/sync-version.mjs          构建前同步，写入 Gradle
 *   node scripts/sync-version.mjs --check   只校验不写入；不一致则退出码 1
 *
 * 写入规则：
 * - versionName  = package.json version
 * - versionCode  = major*10000 + minor*100 + patch（只增不减，保证可覆盖安装）
 *
 * versionCode 取「计算值」与「文件现有值」的较大者，万一有人手工填过更大的号，
 * 不会因为同步被降下去导致无法覆盖安装。
 *
 * --check 复用同一套计算后比对，因此校验结论与真实同步行为必然一致。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const checkOnly = process.argv.includes('--check')
const tag = checkOnly ? '[check-version]' : '[sync-version]'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkgPath = path.join(root, 'package.json')
const gradlePath = path.join(root, 'android', 'app', 'build.gradle')

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/

const fail = (message) => {
  console.error(`${tag} ${message}`)
  process.exit(1)
}

let version
try {
  version = JSON.parse(readFileSync(pkgPath, 'utf8')).version
} catch (error) {
  fail(`无法读取 package.json：${error.message}`)
}

if (typeof version !== 'string') {
  fail('package.json 缺少 version 字段')
}

const match = SEMVER.exec(version)
if (!match) {
  fail(`package.json 的 version "${version}" 不是合法的 semver（需形如 1.2.3）`)
}

const [, major, minor, patch] = match.map(Number)
if (minor > 99 || patch > 99) {
  fail(`version "${version}" 的次版本号/修订号不能超过 99，否则 versionCode 会重叠`)
}

const computedCode = major * 10000 + minor * 100 + patch

let gradle
try {
  gradle = readFileSync(gradlePath, 'utf8')
} catch (error) {
  // 没有 android 目录（纯 Web 构建）时静默跳过，不阻断构建
  if (error.code === 'ENOENT') {
    console.log(`${tag} 未找到 ${path.relative(root, gradlePath)}，跳过 Android 校验`)
    process.exit(0)
  }
  fail(`无法读取 build.gradle：${error.message}`)
}

const existingCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1] ?? 0)
const versionCode = Math.max(computedCode, existingCode)

const versionCodePattern = /^(\s*versionCode\s+)\d+/m
const versionNamePattern = /^(\s*versionName\s+)"[^"]*"/m

if (!versionCodePattern.test(gradle) || !versionNamePattern.test(gradle)) {
  fail('build.gradle 中找不到 versionCode / versionName，请检查 defaultConfig 结构')
}

const next = gradle
  .replace(versionCodePattern, `$1${versionCode}`)
  .replace(versionNamePattern, `$1"${version}"`)

const currentName = /versionName\s+"([^"]*)"/.exec(gradle)?.[1] ?? '(未知)'
const inSync = next === gradle

if (checkOnly) {
  if (inSync) {
    console.log(`${tag} 版本一致：versionName ${version} / versionCode ${versionCode}`)
    process.exit(0)
  }
  console.error(
    [
      `${tag} 版本不一致，构建产物会与 package.json 不符。`,
      ``,
      `  package.json         : ${version}`,
      `  build.gradle 当前值  : versionName ${currentName} / versionCode ${existingCode}`,
      `  build.gradle 期望值  : versionName ${version} / versionCode ${versionCode}`,
      ``,
      `请执行 pnpm sync-version 同步后一并提交 build.gradle。`,
    ].join('\n')
  )
  process.exit(1)
}

if (inSync) {
  console.log(`${tag} 已是最新：versionName ${version} / versionCode ${versionCode}`)
  process.exit(0)
}

writeFileSync(gradlePath, next, 'utf8')
console.log(`${tag} 已同步：versionName ${version} / versionCode ${versionCode}`)