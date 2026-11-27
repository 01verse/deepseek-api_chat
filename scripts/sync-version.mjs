#!/usr/bin/env node
/**
 * 版本号同步：package.json 是唯一数据源。
 *
 * 背景：Web 侧（dist/index.html 的 application-version meta、设置里的「关于」页）
 * 由 rspack 直接从 package.json 读取，天然一致；但 Android 的
 * android/app/build.gradle 里 versionName / versionCode 是独立硬编码的，
 * 升级时容易漏改，导致应用内显示与安装包版本长期对不上。
 *
 * 本脚本在每次构建前运行，把 package.json 的版本写进 Gradle：
 * - versionName  = package.json version
 * - versionCode  = major*10000 + minor*100 + patch（只增不减，保证可覆盖安装）
 *
 * versionCode 取「计算值」与「文件现有值」的较大者，万一有人手工填过更大的号，
 * 不会因为同步被降下去导致无法覆盖安装。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkgPath = path.join(root, 'package.json')
const gradlePath = path.join(root, 'android', 'app', 'build.gradle')

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/

const fail = (message) => {
  console.error(`[sync-version] ${message}`)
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
    console.log(`[sync-version] 未找到 ${path.relative(root, gradlePath)}，跳过 Android 同步`)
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

if (next === gradle) {
  console.log(`[sync-version] 已是最新：versionName ${version} / versionCode ${versionCode}`)
  process.exit(0)
}

writeFileSync(gradlePath, next, 'utf8')
console.log(`[sync-version] 已同步：versionName ${version} / versionCode ${versionCode}`)
