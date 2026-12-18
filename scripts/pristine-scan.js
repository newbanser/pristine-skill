#!/usr/bin/env node
/**
 * pristine-scan — adversarial residue scanner for the pristine skill.
 *
 * Findings are advisory. An invalid or empty scan exits with status 2.
 *
 * Usage:
 *   node pristine-scan.js --plan <dir> | --fix <dir> <plan-id>
 *   node pristine-scan.js [--scan] [dir...]     scan targets (default: current dir)
 *   node pristine-scan.js --impact <file#name> [dir...] | --impact --staged | --impact --delta <base> [head]
 *   node pristine-scan.js --contracts /api <server> <client>  compare methods and paths
 *   node pristine-scan.js --map[=path] also write a source map (markdown)
 *   node pristine-scan.js --audit <trusted-dir>  run project audit:consistency only
 *   node pristine-scan.js --staged   compare HEAD against the index
 *   node pristine-scan.js --delta <base> [head]  compare Git snapshots
 *   node pristine-scan.js --selftest   verify the rule table against probes
 */
const fs = require('fs')
const path = require('path')

const RULES = [
  {
    law: 'law 6',
    title: 'migration / old-shape machinery',
    why: '核对存量数据、旧客户端和迁移期限。',
    patterns: [
      /\bmigrat(?:e|ion|ed|ing|es)\b/i,
      /\bALTER TABLE\b/i,
      /\blegacy\b/i,
      /\bbackward[-\s]?compat/i,
      /\bcompat(?:ibility)?\s+(?:layer|shim|adapter)\b/i,
      /(?:^|_)(?:old|new)(?:_|$)|\.(?:old|orig|bak)\b/,
      /old[-\s]?(?:version|logic|code|shape|schema|table|field|column)s?\b/i,
      /迁移|兼容|历史遗留/,
      /旧(?:版|结构|表|字段|代码|逻辑|数据|规则|方法|接口|方案)|老(?:版|结构|代码|逻辑|数据|方法)/,
    ],
  },
  {
    law: 'law 1',
    title: 'patch-pile signals',
    // Keep mixed and conditional statements visible.
    weak(line) {
      const rest = line.replace(/不(?:再)?兜底(?=[，。；、（)）*\s]|$)/g, '')
      return rest !== line && !this.patterns.some(re => re.test(rest))
    },
    why: '核对例外是否有独立业务约束。',
    patterns: [
      /\b(?:workaround|hotfix|kludge)\b/i,
      /\bspecial[- ]case\b/i,
      /补丁|打补丁|特殊处理|特别处理|临时(?:方案|解决|处理|修复)|兜底|规避/,
    ],
  },
  {
    law: 'law 3',
    title: 'residue / leftovers',
    why: '确认引用、回滚和备份需求后再清理。',
    patterns: [
      /\b(?:backup|unused|dead|obsolete|deprecated|orphan|leftover)s?\b/i,
      /备份|副本|死代码|废弃|弃用|不再使用|不再需要/,
    ],
  },
  {
    law: 'law 2',
    title: 'comment tells',
    why: '核对注释是否解释了必要约束。',
    patterns: [
      /\bnote\s*:/i,
    ],
  },
]

const COMMENTED_CODE_RE = /^\s*(?:\/\/|#|\/\*|\*)\s*(?:(?:const|let|var|function|async\s+function|class)\b|def\s+|if\s*\(|for\s*\(|while\s*\(|return\s+|import\s+|export\s+|require\s*\(|=>)/
const DEF_RE = /^(?:export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Z_][A-Z0-9_]*)\s*=)|^module\.exports\.([A-Za-z_$][\w$]*)\s*=/
const SOURCE_RE = /\/\/\s*SOURCE:\s*([A-Za-z_$][\w$.-]*)/
const CODE_EXTS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'php', 'swift', 'kt', 'sh', 'bash', 'zsh', 'sql', 'vue', 'svelte'])
const TEXT_EXTS = new Set([...CODE_EXTS, 'md', 'markdown', 'txt', 'json', 'yaml', 'yml', 'toml', 'ini', 'css', 'scss', 'less', 'html', 'htm'])
const SKIP_DIR_RE = /(^|\/)(node_modules|dist|build|coverage|\.git|\.next|\.nuxt|\.output|\.cache|\.venv|venv|__pycache__|vendor|target)(\/|$)/
const SKIP_FILE_RE = /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|composer\.lock|\.DS_Store)$|\.min\.(?:js|css)$/
const MAX_FILE_SIZE = 2 * 1024 * 1024

function strongSignal(line, rule) {
  // Quoted examples can contain comment delimiters.
  const bare = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
    token => /^.\s*ALTER\s+TABLE\b/i.test(token) ? ' ALTER TABLE ' : ' ')
  const comment = bare.match(/(?:\/\/|\/\*|^\s*\*).*/)?.[0]
  if (comment && rule.patterns.some(re => re.test(comment))) return true
  if (rule.law === 'law 6' && /(?:[=(]|\bsql)\s*ALTER\s+TABLE\b/i.test(bare)) return true
  return (bare.match(/[\w$]+(?=\s*\()/g) || []).some(name => rule.patterns.some(re => re.test(name)))
}

function scanFile(file, hits, defs, fileLines, explicit = false) {
  const ext = path.extname(file).slice(1).toLowerCase()
  const rel = path.relative(process.cwd(), file).split(path.sep).join('/')
  if (coverage.read.has(rel)) return
  if (!TEXT_EXTS.has(ext) || SKIP_FILE_RE.test(file)) {
    if (explicit) throw Error('文件类型不支持或已排除')
    coverage.excluded++
    return
  }
  if (fs.statSync(file).size > MAX_FILE_SIZE) {
    if (explicit) throw Error('文件超过 2 MiB')
    coverage.large++
    console.error('无法判断，跳过超过 2 MiB 的文件：' + rel)
    return
  }
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  coverage.read.add(rel)
  if (impactMode) { fileLines[rel] = lines; return }
  const script = /^(?:[cm]?[jt]sx?)$/.test(ext)
  const jsonData = ext === 'json' && path.basename(file) !== 'package.json'
  const defList = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    for (const rule of RULES) {
      if (rule.law === 'law 2' && !/^\s*(?:\/\/|#|\/\*|\*|--)/.test(line)) continue
      if (rule.patterns.some(re => re.test(line))) {
        // A word in a fixture, identifier or rule pattern is weak evidence.
        const dataValue = jsonData && /^\s*"(?:text|short|title|label|description|message)"\s*:\s*"[^"]+"\s*,?\s*$/i.test(line)
        if (dataValue || rule.weak?.(line) || (script && !strongSignal(line, rule))) {
          coverage.weak++
          if (process.env.PRISTINE_ALL !== '1') continue
        }
        hits.push({ file: rel, line: i + 1, law: rule.law, title: rule.title, text: line.trim() })
      }
    }
    if (CODE_EXTS.has(ext) && COMMENTED_CODE_RE.test(line)) {
      hits.push({ file: rel, line: i + 1, law: 'law 3', title: 'commented-out code', text: line.trim() })
    }
    if (CODE_EXTS.has(ext)) {
      const m = line.match(DEF_RE)
      if (m) {
        const name = m[1] || m[2] || m[3]
        if (name) defList.push({ name, line: i + 1, text: line.trim() })
      }
      if (line.includes('SOURCE:')) {
        const s = line.match(SOURCE_RE)
        if (s && /^\s*\/\/\s*SOURCE:/.test(line)) defList.push({ name: s[1], line: i + 1, text: line.trim(), isSource: true })
      }
    }
  }
  if (defList.length) defs[rel] = defList
  if (CODE_EXTS.has(ext)) fileLines[rel] = lines
}

function walk(dir, hits, defs, fileLines) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR_RE.test('/' + entry.name + '/')) { coverage.directories++; continue }
      walk(path.join(dir, entry.name), hits, defs, fileLines)
    } else if (entry.isFile()) {
      scanFile(path.join(dir, entry.name), hits, defs, fileLines)
    } else coverage.excluded++
  }
}

function nameOccurrences(fileLines, defs) {
  const names = new Set()
  for (const file of Object.keys(defs)) {
    for (const d of defs[file]) names.add(d.name)
  }
  const count = new Map()
  for (const lines of Object.values(fileLines)) {
    for (const line of lines) {
      if (/^\s*(?:\/\/|#|\/\*|\*)/.test(line)) continue
      for (const name of line.match(/[A-Za-z_$][\w$]*/g) || []) {
        if (names.has(name)) count.set(name, (count.get(name) || 0) + 1)
      }
    }
  }
  return { count, names }
}

function nameDefFiles(defs) {
  const files = new Map()
  for (const file of Object.keys(defs)) {
    for (const d of defs[file]) {
      if (!files.has(d.name)) files.set(d.name, new Set())
      files.get(d.name).add(file)
    }
  }
  return files
}

function defReport(defs, count, defFiles) {
  const dead = []
  const sources = []
  for (const file of Object.keys(defs)) {
    for (const d of defs[file]) {
      const n = count.get(d.name) || 0
      const nf = defFiles.get(d.name)?.size || 0
      if (d.isSource) {
        if (nf >= 2) dead.push({ file, line: d.line, name: d.name, text: d.text, kind: `重复定义（${nf} 个文件都有定义形态）` })
        if (n <= 1) dead.push({ file, line: d.line, name: d.name, text: d.text, kind: '标注缺少引用证据' })
        else sources.push({ file, line: d.line, name: d.name, text: d.text, kind: '存在同名文本，调用关系待核实' })
      } else if (n <= 1 && !/^(?:export |module\.exports)/.test(d.text)) {
        dead.push({ file, line: d.line, name: d.name, text: d.text, kind: '疑似未引用' })
      }
    }
  }
  return { dead, sources }
}

// Sample distinct files first. Keep all locations in the detailed report.
function preview(list) {
  if (process.env.PRISTINE_ALL === '1' || list.length <= 5) return list
  function priority(hit) {
    if (hit.title === 'commented-out code') return 2
    if (/\bALTER\s+TABLE\b.*\bDROP\b/i.test(hit.text)) return 2
    return /\bALTER\s+TABLE\b|\bhotfix\b|临时修复/i.test(hit.text) ? 1 : 0
  }
  const ranked = list.slice().sort((a,b) => priority(b) - priority(a))
  const selected = [], files = new Set()
  for (const hit of ranked) {
    if (files.has(hit.file)) continue
    files.add(hit.file)
    selected.push(hit)
    if (selected.length === 5) return selected
  }
  return selected.concat(ranked.filter(hit => !selected.includes(hit))).slice(0,5)
}

function report(hits, defs, fileLines, targets) {
  console.log('pristine-scan — adversarial residue scan')
  console.log(`targets: ${targets.join(', ')}`)
  for (const rule of RULES) {
    const list = hits.filter(h => h.law === rule.law)
    if (list.length === 0) continue
    console.log(`\n── 待复核 · ${rule.title}（${list.length}）`)
    console.log(`   ${rule.why}`)
    const visible = preview(list)
    if (visible.length < list.length) console.log('   涉及 ' + new Set(list.map(h => h.file)).size + ' 个文件，选列 5 项，PRISTINE_ALL=1 展开。')
    for (const h of visible) {
      const t = h.text.length > 110 ? h.text.slice(0, 107) + '…' : h.text
      console.log(`   ${h.file}:${h.line}  ${t}`)
    }
  }
  let logicCount = 0
  const predicates = new Map()
  const { reviewLogic } = require('./delta')
  for (const [file, lines] of Object.entries(fileLines)) {
    reviewLogic(lines.join('\n'), file, (kind, at, detail) => {
      if (!logicCount++) console.log('\n── 设计复核')
      console.log('   '+kind+' '+file+':'+at.line+' '+detail)
    }, predicates)
  }
  const { count, names } = nameOccurrences(fileLines, defs)
  const defFiles = nameDefFiles(defs)
  const { dead, sources } = defReport(defs, count, defFiles)
  const dups = dead.filter(d => d.kind.startsWith('重复'))
  const noCall = dead.filter(d => !d.kind.startsWith('重复'))
  console.log(`\n── 待复核 · 引用证据不足（${noCall.length}）`)
  for (const d of noCall) {
    console.log(`   ${d.file}:${d.line}  ${d.kind}: ${d.name}`)
  }
  console.log(`\n── SOURCE annotations · duplicate definitions（${dups.length}）`)
  for (const d of dups) {
    console.log(`   ${d.file}:${d.line}  ${d.kind}: ${d.name}`)
  }
  console.log(`\n── SOURCE 标注 · 同名线索（${sources.length}）`)
  if (sources.length === 0) {
    console.log('   未找到可关联的同名线索')
  } else {
    for (const s of sources) console.log(`   ${s.file}:${s.line}  ${s.kind}: ${s.name}`)
  }
  console.log(`\n${hits.length + noCall.length + dups.length + logicCount} 项候选，仅供复核。静态扫描无法确认运行时调用或业务意图。`)
}

const SELFTEST = [
  { law: 'law 6', pos: ['migrate to new schema', 'ALTER TABLE students', 'legacy code', 'backward-compat layer', 'compat shim', 'old_logic', 'file.old', '迁移旧版', '兼容历史遗留结构'], neg: ['handle errors gracefully', 'immigration status'] },
  { law: 'law 1', pos: ['workaround for now', 'hotfix applied', 'special case if', '特殊处理一下', '临时方案', '兜底策略'], neg: ['root cause fixed'] },
  { law: 'law 3', pos: ['backup file', 'dead code', 'deprecated api', '备份文件', '废弃字段', '不再使用'], neg: ['keep history in git'] },
  { law: 'law 2', pos: ['note: this is fragile'], neg: ['notes are stored in the table'] },
]

function testDef(line, expect) {
  const m = line.match(DEF_RE)
  const got = !!(m && (m[1] || m[2] || m[3]))
  if (got !== expect) console.log(`FAIL  def ${expect ? 'pos' : 'neg'}: ${line}`)
  return got !== expect
}

function selftest() {
  let fail = 0
  for (const c of SELFTEST) {
    const rules = RULES.filter(r => r.law === c.law)
    for (const s of c.pos) {
      if (!rules.some(r => r.patterns.some(re => re.test(s)))) { console.log(`FAIL  ${c.law} pos: ${s}`); fail++ }
    }
    for (const s of c.neg) {
      if (rules.some(r => r.patterns.some(re => re.test(s)))) { console.log(`FAIL  ${c.law} neg: ${s}`); fail++ }
    }
  }
  for (const s of ['  // const x = 1', '# function old() {}', '/* if (a) { */']) {
    if (!COMMENTED_CODE_RE.test(s)) { console.log(`FAIL  commented-code pos: ${s}`); fail++ }
  }
  for (const s of ['// 注释说明', 'const x = 1', '/* 普通注释 */', '# 普通注释']) {
    if (COMMENTED_CODE_RE.test(s)) { console.log(`FAIL  commented-code neg: ${s}`); fail++ }
  }
  for (const s of ['export function roleLabel(role) {', 'function isValidPhone(phone) {', 'export const ROLE_LABELS = {', 'const STAGE_REQUIREMENTS = {', 'module.exports.PERMISSION_LABELS = PERMISSION_LABELS']) {
    if (testDef(s, true)) fail++
  }
  for (const s of ['roleLabel(role)', 'const x = ROLE_LABELS', 'return STAGE_REQUIREMENTS', '// 注释里的 function foo() {']) {
    if (testDef(s, false)) fail++
  }
  for (const s of ['// SOURCE: roleLabel', '  // SOURCE: PERMISSION_LABELS']) {
    if (!SOURCE_RE.test(s)) { console.log(`FAIL  source pos: ${s}`); fail++ }
  }
  console.log(fail ? `selftest: ${fail} failure(s)` : 'selftest: all rules pass')
  process.exit(fail ? 1 : 0)
}

const sha256 = data => require('node:crypto').createHash('sha256').update(data).digest('hex')

function artifact(file, bytes) {
  if (file === '.DS_Store' && bytes.subarray(0, 8).toString('hex') === '0000000142756431')
    return 'Finder 目录元数据'
  if (file === 'SOURCE_MAP.md') {
    const text = bytes.toString()
    const marker = text.match(/\n<!-- pristine-map:([a-f0-9]{64}) -->\n$/)
    if (marker && text.startsWith('# 真源地图（SOURCE MAP）\n') &&
        sha256(text.slice(0, marker.index)) === marker[1]) return '未修改的自动生成真源地图'
  }
}

// Only Git worktree roots can be modified. Keep quarantined files outside
// the tracked tree and preserve their original relative paths.
function cleanup(args) {
  const [mode, dir = '.', token] = args
  const fix = mode === '--fix'
  if (args.length > (fix ? 3 : 2) || dir.startsWith('-') || (fix && !/^[a-f0-9]{20}$/.test(token || '')))
    throw Error('先运行 --plan <目录>，确认后运行 --fix <目录> <计划编号>')
  const root = fs.realpathSync(dir)
  if (!fs.statSync(root).isDirectory()) throw Error('请提供目录')
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k]
  const git = (...args) => require('node:child_process').execFileSync('git', args,
    { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const managed = fs.existsSync(path.join(root, '.git'))
  if (fix && !managed) throw Error('只能在 Git 工作区根目录执行清理')
  const protectedPaths = new Set()
  let gitDir
  if (managed) {
    if (fs.realpathSync(git('rev-parse','--show-toplevel').trimEnd()) !== root)
      throw Error('目录与 Git 工作区不一致')
    gitDir = fs.realpathSync(git('rev-parse','--absolute-git-dir').trimEnd())
    for (const f of git('ls-files','-z','--cached').split('\0')) protectedPaths.add(f)
    if (git('rev-parse','--revs-only','HEAD').trim())
      for (const f of git('ls-tree','-rz','--name-only','HEAD').split('\0')) protectedPaths.add(f)
  }

  const candidates = [], paths = new Set(), files = new Map()
  function visit(folder) {
    for (const entry of fs.readdirSync(folder, {withFileTypes:true})) {
      const file = path.join(folder, entry.name)
      const rel = path.relative(root, file).split(path.sep).join('/')
      paths.add(rel)
      if (entry.isDirectory()) {
        if (!SKIP_DIR_RE.test(rel) && !fs.existsSync(path.join(file,'.git'))) visit(file)
        continue
      }
      if (!entry.isFile()) continue
      const possible = entry.name === '.DS_Store' || entry.name === 'SOURCE_MAP.md'
      if (!fix && /\.(tmp|bak|orig|swp)$/i.test(entry.name)) console.log('仅复核 临时文件或备份', JSON.stringify(rel))
      const scan = !fix && (rel === '.pristine-reviewed' ||
        (TEXT_EXTS.has(path.extname(file).slice(1)) && !SKIP_FILE_RE.test(rel)))
      if (!possible && !scan) continue
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.size > MAX_FILE_SIZE) continue
      const bytes = fs.readFileSync(file)
      if (possible) {
        const reason = artifact(entry.name, bytes)
        if (managed && reason && stat.nlink === 1 && !protectedPaths.has(rel)) {
          candidates.push({ rel, reason, size: stat.size, hash: sha256(bytes) })
          continue
        }
        if (!fix) console.log('保留 未确认可清理', JSON.stringify(rel))
      }
      if (scan && !bytes.includes(0)) files.set(rel, bytes.toString())
    }
  }
  visit(root)
  candidates.sort((a,b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)
  const id = sha256(JSON.stringify([root, gitDir, candidates])).slice(0,20)
  if (!fix) {
    const { inspect, reviewedIds } = require('./delta')
    const ignored = reviewedIds(files)
    const findings = inspect({ paths, files }, { RULES, DEF_RE, COMMENTED_CODE_RE })
    for (const f of findings.values()) {
      if (!f.error && ignored.has(f.id)) continue
      console.log(f.error ? '确定问题' : '仅复核', f.kind, JSON.stringify(f.file)+':'+f.line, f.detail)
    }
    for (const c of candidates) console.log('可隔离', JSON.stringify(c.rel), c.size+' B', c.reason)
    console.log('可隔离 '+candidates.length+' 个文件，合计 '+candidates.reduce((n,c)=>n+c.size,0)+' B。未修改文件。')
    if (!managed) console.log('非 Git 工作区根目录，仅供复核。')
    if (candidates.length) console.log('计划编号 '+id)
    return
  }
  if (id !== token || !candidates.length) throw Error('计划已变化或编号无效，请重新运行 --plan')
  const archive = fs.mkdtempSync(path.join(gitDir, 'pristine-quarantine-'))
  console.log('隔离目录（按原路径恢复）', archive)
  for (const c of candidates) {
    const from = path.join(root,c.rel), to = path.join(archive,c.rel)
    const st = fs.lstatSync(from)
    if (!st.isFile() || st.nlink !== 1 || fs.realpathSync(from) !== from ||
        sha256(fs.readFileSync(from)) !== c.hash) throw Error('文件发生变化，停止隔离')
    fs.mkdirSync(path.dirname(to), { recursive:true })
    fs.renameSync(from,to)
    console.log('已隔离', JSON.stringify(c.rel))
  }
}

const args = process.argv.slice(2)
if (args.includes('--fix') || args.includes('--plan')) {
  try {
    if (!['--fix','--plan'].includes(args[0])) throw Error('清理模式不能与其他模式组合')
    cleanup(args)
  } catch (e) { console.error(e.message); process.exitCode = 2 }
  return
}
if (args.includes('--scan') && args[0] !== '--scan') {
  console.error('--scan 不能与其他模式组合'); process.exitCode = 2; return
}
if (args[0] === '--scan') {
  args.shift()
  if (args.some(a => a.startsWith('-'))) { console.error('--scan 只接受路径'); process.exitCode = 2; return }
}
const impactMode = args[0] === '--impact'
function reportImpact(fileLines) {
  try { require('./impact').impact(args.slice(1),fileLines) }
  catch (e) { console.error('影响分析未完成：',e.message); process.exitCode = 2 }
}
if (impactMode) {
  if (['--delta','--staged'].includes(args[1])) {
    reportImpact()
    return
  }
  if (!args[1]?.includes('#') || args.slice(1).some(a=>a.startsWith('-'))) {
    console.error('用法 --impact 文件#符号 [目录...] | --impact --staged | --impact --delta <基准> [目标]')
    process.exitCode = 2
    return
  }
}
if (args[0] === '--delta' || args[0] === '--staged') {
  try { process.exitCode = require('./delta').delta(args, { RULES, DEF_RE, COMMENTED_CODE_RE }) }
  catch (e) { console.error('增量审计未完成：', e.message); process.exitCode = 2 }
  return
}
// Only an explicit audit may execute project code. Never discover hooks while walking files.
if (args.includes('--audit')) {
  const [mode, dir] = args
  if (mode !== '--audit' || args.length !== 2 || !dir || dir.startsWith('-')) {
    console.error('Usage: node pristine-scan.js --audit <trusted-project-dir>')
    process.exit(2)
  }
  const cwd = path.resolve(dir)
  const manifest = path.join(cwd, 'package.json')
  if (!fs.existsSync(manifest) || !JSON.parse(fs.readFileSync(manifest, 'utf8')).scripts?.['audit:consistency']?.trim()) {
    console.error('Missing audit:consistency in ' + manifest)
    process.exit(2)
  }
  const result = require('node:child_process').spawnSync('npm', ['run', 'audit:consistency'], {
    cwd, stdio: 'inherit', shell: process.platform === 'win32'
  })
  if (result.error || result.signal) console.error(result.error || result.signal)
  process.exit(result.status ?? 1)
}
if (args.includes('--selftest')) selftest()

const contracts = args[0] === '--contracts'
if (contracts) {
  args.shift()
  if (!args[0]?.startsWith('/') || args.length < 3 || args.some(a => a.startsWith('-'))) {
    console.error('用法 --contracts /api <服务端目录> <客户端目录>'); process.exitCode = 2; return
  }
}
const prefix = contracts ? args.shift() : null
const mapIdx = args.findIndex(a => a.startsWith('--map'))
let mapFile = null
if (mapIdx >= 0) {
  const raw = args[mapIdx].split('=')
  mapFile = raw[1] || 'SOURCE_MAP.md'
  args.splice(mapIdx, 1)
}
const targets = impactMode ? args.slice(2) : args.filter(a => !a.startsWith('-'))
if (targets.length === 0) targets.push('.')
const hits = []
const defs = {}
const fileLines = {}
const coverage = { read: new Set(), excluded: 0, directories: 0, large: 0, weak: 0 }
for (const t of targets) {
  try {
    const st = fs.statSync(t)
    if (st.isFile()) scanFile(t, hits, defs, fileLines, true)
    else if (st.isDirectory()) walk(t, hits, defs, fileLines)
    else throw Error('不支持的目标类型')
  } catch (e) {
    console.error('扫描未完成：' + t + ' ' + e.message)
    process.exitCode = 2
  }
}
const staticScan = !impactMode && !contracts && !mapFile
if (staticScan) {
  console.log(`已读 ${coverage.read.size} 个文件，跳过 ${coverage.directories} 个目录、${coverage.excluded} 个非目标条目、${coverage.large} 个超大文件。`)
  if (coverage.weak && process.env.PRISTINE_ALL !== '1')
    console.log(`折叠 ${coverage.weak} 项弱关键词命中，PRISTINE_ALL=1 展开。`)
}
if ((staticScan && !coverage.read.size) || process.exitCode === 2) {
  if (staticScan && !coverage.read.size) console.error('未读取任何可扫描文件，无法判断。')
  process.exitCode = 2
  return
}
if (impactMode) {
  reportImpact(fileLines)
  return
}
if (contracts) {
  try {
    const result = require('./contracts').contracts(fileLines,prefix)
    if (!result.routes.length || !result.requests.length) throw Error('无法判断：未识别到客户端调用或服务端路由。'+result.skipped.slice(0,5).join('、'))
    console.log('静态接口对照：'+result.requests.length+' 个请求分支，'+result.matched+' 处匹配，'+result.findings.length+' 处待复核')
    for (const f of result.findings) console.log('复核 '+f)
    console.log('无法判断的文件、挂载或动态调用：'+result.skipped.length)
    for (const f of result.skipped) console.log('无法判断 '+f)
  } catch (e) { console.error(e.message); process.exitCode = 2 }
  return
}
hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
report(hits, defs, fileLines, targets)
if (mapFile) {
  const previous = fs.lstatSync(mapFile, {throwIfNoEntry:false})
  if (previous && (!previous.isFile() || previous.nlink !== 1 ||
      !artifact('SOURCE_MAP.md', fs.readFileSync(mapFile)))) {
    console.error('目标不是未修改的真源地图，请用 --map=新路径')
    process.exitCode = 2
    return
  }
  const lines = ['# 真源地图（SOURCE MAP）', '', '## 人工标注', '']
  for (const [file, entries] of Object.entries(defs)) {
    for (const entry of entries) {
      if (entry.isSource) lines.push('- `'+entry.name+'` · '+file+':'+entry.line)
    }
  }
  lines.push('')
  require('./source-map').appendMap(lines, fileLines)
  const body = lines.join('\n')
  fs.writeFileSync(mapFile, body + '\n<!-- pristine-map:' + sha256(body) + ' -->\n', 'utf8')
  console.log(`\n真源地图已写入 ${mapFile}`)
}
