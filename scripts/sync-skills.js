#!/usr/bin/env node
/**
 * sync-skills.js — pristine 真源 → 各安装位同步
 *
 * 真源：本仓库根（SKILL.md / README.md / scripts/）
 * 目标：每个装了 pristine 技能的 .claude/skills/pristine/ 目录
 *   项目位：仓库被嵌套使用时的 qingfeng/.claude/skills/pristine/
 *   全局位：~/.claude/skills/pristine/
 * 用法：node scripts/sync-skills.js [--verify]
 *   --verify 只校验不一致，不同步
 *
 * 路径按脚本位置与 homedir 推导，不写平台绝对路径 —— clone 到任何盘/目录都能跑
 *
 * 注：WorkBuddy 位（~/.workbuddy/skills/pristine）是指向真源的软链，天然一致，不走本脚本。
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const SOURCE_DIR = path.resolve(__dirname, '..')
const SKILL_REL = path.join('.claude', 'skills', 'pristine')

/**
 * 安装位需要的文件 —— 使用者跑这个技能真正会用到的东西。
 * SKILL.md 正文直接引用 scripts/pristine-scan.js 与 scripts/memory-scan.js，
 * 所以它们和主文件一样必须跟住真源，只同步 SKILL.md 会让安装位带着旧工具。
 *
 * scripts/sync-skills.js 不在此列：它的职责就是把真源同步到安装位，
 * 本身是维护者工具，进安装位会变成一个"指向真源的同步器"，对使用者无意义。
 */
const FILES = [
  'SKILL.md',
  'README.md',
  path.join('scripts', 'memory-scan.js'),
  path.join('scripts', 'pristine-scan.js'),
  path.join('scripts', 'session-watch.js'),
]

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')

/**
 * 项目安装位定位，覆盖两种 clone 方式：
 *   嵌套  qingfeng/pristine-skill/
 *   并排  qingfeng/ 与 pristine-skill/ 同级
 * 判据是「skill 目录存在」而非「SKILL.md 存在」—— 后者缺失要报 MISSING，不能静默跳过
 * 找不到返回 null（本仓库没被任何项目使用）
 */
function findProjectSkillDir() {
  const self = SOURCE_DIR
  let dir = self
  for (let i = 0; i < 4; i++) {
    const cand = path.join(dir, SKILL_REL)
    if (fs.existsSync(cand)) return cand
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  const parent = path.dirname(self)
  try {
    for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const cand = path.join(parent, e.name, SKILL_REL)
      if (fs.existsSync(cand)) return cand
    }
  } catch (_) {
    /* 父目录不可读，当没有并排项目 */
  }
  return null
}

const verifyOnly = process.argv.includes('--verify')
const targets = [
  ['项目', findProjectSkillDir()],
  ['全局', path.join(os.homedir(), SKILL_REL)],
]

let files = 0
let changed = 0

for (const [label, dir] of targets) {
  if (!dir) {
    console.log(`SKIP     ${label}位：未找到（本仓库不在任何项目内）`)
    continue
  }
  // 目标目录都不存在 = 该环境没装这个 skill，不算不同步
  if (!fs.existsSync(dir)) {
    console.log(`SKIP     ${label}位：未安装`)
    continue
  }

  const issues = []
  for (const rel of FILES) {
    const src = path.join(SOURCE_DIR, rel)
    const dst = path.join(dir, rel)
    files++
    if (!fs.existsSync(dst)) {
      issues.push(['MISSING', rel])
      if (!verifyOnly) {
        fs.mkdirSync(path.dirname(dst), { recursive: true })
        fs.copyFileSync(src, dst)
      }
    } else if (md5(dst) !== md5(src)) {
      issues.push(['DRIFT', rel])
      if (!verifyOnly) fs.copyFileSync(src, dst)
    }
  }
  changed += issues.length

  if (issues.length === 0) {
    console.log(`OK       ${label}位：${FILES.length} 个文件一致`)
  } else {
    console.log(`${verifyOnly ? 'DRIFT' : 'SYNC '}    ${label}位`)
    for (const [kind, rel] of issues) console.log(`           ${kind.padEnd(8)}${rel}`)
    if (!verifyOnly) console.log(`           -> 已同步 ${issues.length} 个文件`)
  }
}

if (verifyOnly && changed > 0) {
  console.log(`\n${changed} 个文件不同步 — 去掉 --verify 可同步`)
  process.exit(1)
}
if (files === 0) {
  console.log('\n没有可同步的目标 — 本机没找到已安装的 pristine skill')
} else if (verifyOnly) {
  console.log(`\n全部一致（检查 ${files} 个文件）`)
} else {
  console.log(`\n完成：检查 ${files} 个文件，改动 ${changed} 个`)
}
