#!/usr/bin/env node
/**
 * sync-skills.js — pristine SKILL.md 多处同步
 *
 * 真源：本仓库 SKILL.md
 * 目标：项目 skill 与全局 skill 的 SKILL.md
 * 用法：node scripts/sync-skills.js [--verify]
 *   --verify 只校验不一致，不同步
 *
 * 路径按脚本位置与 homedir 推导，不写平台绝对路径 —— clone 到任何盘/目录都能跑
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const SOURCE = path.join(__dirname, '..', 'SKILL.md')
const SKILL_REL = path.join('.claude', 'skills', 'pristine', 'SKILL.md')

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')

/**
 * 项目 skill 定位，覆盖两种 clone 方式：
 *   嵌套  qingfeng/pristine-skill/
 *   并排  qingfeng/ 与 pristine-skill/ 同级
 * 判据是「skill 目录存在」而非「SKILL.md 存在」—— 后者缺失要报 MISSING，不能静默跳过
 * 找不到返回 null（本仓库没被任何项目使用）
 */
function findProjectSkill() {
  const self = path.resolve(__dirname, '..')
  let dir = self
  for (let i = 0; i < 4; i++) {
    const cand = path.join(dir, SKILL_REL)
    if (fs.existsSync(path.dirname(cand))) return cand
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  const parent = path.dirname(self)
  try {
    for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const cand = path.join(parent, e.name, SKILL_REL)
      if (fs.existsSync(path.dirname(cand))) return cand
    }
  } catch (_) {
    /* 父目录不可读，当没有并排项目 */
  }
  return null
}

const verifyOnly = process.argv.includes('--verify')
const srcHash = md5(SOURCE)
const targets = [
  ['项目', findProjectSkill()],
  ['全局', path.join(os.homedir(), SKILL_REL)],
]

let checked = 0
let changed = 0

for (const [label, file] of targets) {
  if (!file) {
    console.log(`SKIP     ${label}: 未找到（本仓库不在任何项目内）`)
    continue
  }
  // 目标目录都不存在 = 该环境没装这个 skill，不算不同步
  if (!fs.existsSync(path.dirname(file))) {
    console.log(`SKIP     ${label}: 未安装`)
    continue
  }
  checked++

  if (!fs.existsSync(file)) {
    console.log(`MISSING  ${label}: ${file}`)
    changed++
    if (!verifyOnly) fs.copyFileSync(SOURCE, file)
    continue
  }

  if (md5(file) !== srcHash) {
    console.log(`DRIFT    ${label}: ${file}`)
    changed++
    if (!verifyOnly) {
      fs.copyFileSync(SOURCE, file)
      console.log('         -> synced')
    }
  } else {
    console.log(`OK       ${label}: ${file}`)
  }
}

if (verifyOnly && changed > 0) {
  console.log(`\n${changed} 处不同步 — 去掉 --verify 可同步`)
  process.exit(1)
}
if (checked === 0) {
  console.log('\n没有可同步的目标 — 本机没找到已安装的 pristine skill')
} else if (verifyOnly) {
  console.log(`\n全部一致（检查 ${checked} 处）`)
} else {
  console.log(`\n完成：检查 ${checked} 处，改动 ${changed} 处`)
}
