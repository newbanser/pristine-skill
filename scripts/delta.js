// Compare Git objects only. No checkout, project scripts or working-tree ignores.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const path = require('node:path').posix
const { SOURCE_RE } = require('./source-marker')
const digest = s => createHash('sha256').update(s).digest('hex').slice(0, 20)
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 256 * 1024 * 1024 })
const code = /\.(?:[cm]?[jt]sx?|vue|svelte|py|sh|sql)$/
const js = /\.(?:[cm]?[jt]sx?|vue|svelte)$/
const skip = /(^|\/)(?:node_modules|dist|build|vendor|coverage)(\/|$)|\.min\.js$/
const reviewed = '.pristine-reviewed'

function snapshot(ref) {
  const paths = new Set(), files = new Map(), blobs = [], omitted = new Map()
  if (ref === 'EMPTY') return { paths, files, omitted }
  const tree = git(['rev-parse', '--verify', '--end-of-options', ref + '^{tree}']).toString().trim()
  for (const row of git(['ls-tree', '-rlz', tree]).toString().split('\0')) {
    if (!row) continue
    const tab = row.indexOf('\t'), file = row.slice(tab + 1)
    paths.add(file)
    const [mode, , oid, size] = row.slice(0, tab).split(/\s+/)
    let reason
    if (!mode.startsWith('100')) reason = '非普通文件'
    else if (skip.test(file)) reason = '排除规则'
    else if (file !== reviewed && !code.test(file) && !/\.(md|markdown|json)$/.test(file)) reason = '无适用规则'
    else if (+size > 2 * 1024 * 1024) reason = '超过 2 MiB'
    if (reason) omitted.set(file, { oid, reason })
    else blobs.push({ file, oid })
  }
  if (blobs.length) {
    const data = git(['cat-file', '--batch'], blobs.map(b => b.oid + '\n').join(''))
    let i = 0
    for (const { file, oid } of blobs) {
      const end = data.indexOf(10, i)
      const [hash, type, size] = data.toString('ascii', i, end).split(' ')
      if (hash !== oid || type !== 'blob') throw Error('无法读取 ' + file)
      i = end + 1
      const text = data.toString('utf8', i, i + Number(size))
      i += Number(size) + 1
      if (text.includes('\0')) omitted.set(file, { oid, reason: '含二进制内容' })
      else files.set(file, text)
    }
  }
  return { paths, files, omitted }
}

function resolves(paths, file, target) {
  const base = path.join(path.dirname(file), target.split(/[?#]/)[0])
  if (paths.has(base)) return true
  for (const ext of ['js','jsx','mjs','cjs','ts','tsx','vue','svelte','json']) {
    if (paths.has(base + '.' + ext) || paths.has(base + '/index.' + ext)) return true
  }
  return /\.js$/.test(base) && paths.has(base.slice(0, -3) + '.ts')
}

// Conservative JS/TS probes. A wrapper may be an API boundary and thresholds
// may intentionally differ, so none of these findings block a commit.
function reviewLogic(text, file, report, predicates) {
  if (!js.test(file)) return
  const clean = text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\//g,
    token => token.replace(/[^\n]/g, ' '))
  const lines = clean.split('\n')
  const forward = /^function\s+(\w+)\s*\(\s*(\w+)\s*\)\s*\{\s*return\s+(\w+)\s*\(\s*\2\s*\)\s*;?\s*\}$/
  const predicate = /^\s*(?:export\s+)?(?:function\s+((?:is|can|has|should)[A-Z]\w*)\s*\(\s*(\w+)\s*\)\s*\{\s*return\s+|const\s+((?:is|can|has|should)[A-Z]\w*)\s*=\s*\(?\s*(\w+)\s*\)?\s*=>\s*)(\w+(?:\.\w+)*)\s*(<=|>=|<|>)\s*(-?\d+)\s*;?\s*\}?\s*$/
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const at = { file, line: i + 1, text: line }
    const stmt = /^((export )?function |const )/.test(line) && line.endsWith('{')
      ? lines.slice(i, i+3).join(' ').trim() : line
    at.text = stmt
    const signature = stmt.replace(/\(\s*(\w+)\s*:\s*[\w$.]+\s*\)(?:\s*:\s*[\w$.]+)?/, '($1)')
    const wrapper = signature.match(forward) || signature.match(/^const +(\w+) *= *\(? *(\w+) *\)? *=> *(\w+) *\( *\2 *\) *;?$/)
    if (wrapper && wrapper[1] !== wrapper[3] && wrapper[2] !== wrapper[3]) {
      report('原样转发', at, wrapper[1]+' → '+wrapper[3]+'，核对是否承担接口隔离或回调适配')
    }
    const branch = line.match(/^return\s+(.+?)\s*\?\s*([\w$]+)\s*:\s*\2\s*;?$/)
    if (branch) report('分支同值', at, '两侧均返回 '+branch[2]+'，简化前检查条件副作用')
    const limit = line.match(/^(?:export\s+)?const\s+((?:MAX|MIN|LIMIT|DEFAULT)_[A-Z0-9_]{5,})(?:\s*:\s*number)?\s*=\s*(\d+)\s*;?$/)
    if (limit) {
      const [, name, value] = limit
      const first = predicates.get(name)
      if (!first) predicates.set(name, { at, value })
      else if (first.at.file !== file && value !== first.value) {
        report('同名常量异值', at, name+'='+value+'，参照 '+first.at.file+':'+first.at.line+' 的 '+first.value+'，核实单位与适用范围',
          false, [file, first.at.file, name, value, first.value])
      }
    }
    const m = signature.match(predicate)
    if (!m || m[5].split('.')[0] !== (m[2] || m[4])) continue
    const field = m[5].replace(/^\w+/, '')
    const key = (m[1] || m[3]) + field
    const value = Number(m[7]), op = m[6]
    if (!Number.isSafeInteger(value)) continue
    const prev = predicates.get(key)
    if (!prev) { predicates.set(key, { at, op, value }); continue }
    if (prev.at.file === file) continue
    const accepts = (x, op, n) => ({'<':x<n,'<=':x<=n,'>':x>n,'>=':x>=n})[op]
    const example = [value, prev.value, value-1, value+1, prev.value-1, prev.value+1, (value + prev.value)/2]
      .find(x => Number.isFinite(x) && accepts(x,op,value) !== accepts(x,prev.op,prev.value))
    if (example === undefined) continue
    const rule = key+' '+op+value+' ↔ '+prev.op+prev.value
    report('判断边界不同', at, rule+'，输入 '+example+' 时结果相反，参照 '+prev.at.file+':'+prev.at.line,
      false, [file, prev.at.file, rule])
  }
}

// Shared by Git comparisons and the local turn check. No project code runs.
function checkable(file) {
  return !skip.test(file) && (code.test(file) || file.endsWith('.json'))
}

function blockers(file, text) {
  const issues = []
  if (path.basename(file) === 'package.json') {
    try { JSON.parse(text.replace(/^\uFEFF/, '')) }
    catch { issues.push({kind:'无效 package.json',line:1,text:''}) }
  }
  if (text.includes('<<<<<<< ') && checkable(file)) {
    const lines = text.split(/\r?\n/)
    let start = -1, divided = false
    for (const [i,line] of lines.entries()) {
      if (/^<<<<<<< /.test(line)) { start = i; divided = false }
      else if (start >= 0 && line === '=======') divided = true
      else if (divided && /^>>>>>>> .+/.test(line)) {
        issues.push({kind:'合并冲突',line:start+1,text:lines[start].trim()})
        start = -1
        divided = false
      }
    }
  }
  return issues
}

function relativeReferences(file,text,visit) {
  if (!js.test(file)) return
  // Consume strings and comments across lines so examples stay inert.
  const imports = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\/|(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"\r\n]+)['"]/g
  let offset = 0, line = 1
  for (const m of text.matchAll(imports)) {
    if (!m[1]) continue
    while (offset < m.index) if (text[offset++] === '\n') line++
    visit(m[1],line)
  }
}

function inspect({ paths, files }, { RULES, DEF_RE, COMMENTED_CODE_RE }) {
  const predicates = new Map()
  const findings = new Map(), groups = new Map(), names = new Map(), defs = []
  function report(kind, at, detail, error = false, key = [at.file, at.text, detail]) {
    const keyHash = digest(JSON.stringify([kind, key]))
    const id = digest(JSON.stringify([kind, at.file, at.text, key]))
    findings.set(keyHash, { kind, file: at.file, line: at.line, detail, error, id })
  }
  function group(kind, name, at) {
    const key = kind + ':' + name
    if (!groups.has(key)) groups.set(key, { kind, name, items: [] })
    groups.get(key).items.push(at)
  }
  for (const [file, text] of files) {
    if (file === reviewed) continue
    for (const issue of blockers(file,text)) report(issue.kind,{file,line:issue.line,text:issue.text},'',true)
    const source = code.test(file), script = js.test(file)
    const lines = text.split(/\r?\n/), block = []
    if (script) {
      reviewLogic(text, file, report, predicates)
      relativeReferences(file,text,(target,line) => {
        if (!resolves(paths,file,target)) report('相对引用失效', { file, line, text: lines[line - 1].trim() }, target)
      })
    }
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i], s = raw.trim(), at = { file, line: i + 1, text: s }
      if (/^\s*ALTER\s+TABLE\b/i.test(raw) && file.endsWith('.sql')) report('待核实', at, 'schema change')
      if (!source) {
        if (/\.(?:md|markdown)$/.test(file)) for (const m of s.matchAll(/\]\(([^\s)]+)\)/g)) {
          const link = m[1].split(/[?#]/)[0]
          if (link && !/^(?:\w+:|\/)/.test(link) && !resolves(paths,file,link) &&
              ![...paths].some(p => p.startsWith(path.join(path.dirname(file),link) + '/'))) report('文档断链', at, link)
        }
        continue
      }
      const marker = s.match(SOURCE_RE)
      if (marker) group('重复真源', marker[1], at)
      if (/^\s*(?:\/\/|#|\/\*|\*|--)/.test(raw)) {
        for (const rule of RULES) if (rule.patterns.some(r => r.test(s))) report('待核实', at, rule.title)
        if (COMMENTED_CODE_RE.test(raw)) report('注释掉的代码', at, '')
      }
      if (!script || !s || /^(?:\/\/|\/\*|\*)/.test(s)) continue
      for (const token of s.match(/[\w$]+/g) || []) names.set(token, (names.get(token) || 0) + 1)
      const def = raw.match(DEF_RE)
      if (def) {
        const name = def[1] || def[2] || def[3]
        if (!/^(?:export|module\.)/.test(raw)) defs.push({ name, at })
        if (name.length >= 9 && /[A-Z_]/.test(name)) group('同名定义', name, at)
      }
      // Keep literals and operators when comparing predicates with different local names.
      const condition = s.match(/^if\s*\((.+)\)\s*\{?$/)
      if (condition && /[<>=]/.test(condition[1]) && /\d|['"]/.test(condition[1]) && /&&|\|\|/.test(condition[1])) {
        const normalized = condition[1].replace(/'[^']*'|"[^"]*"|[a-zA-Z_$][\w$]*|\s+/g,
          t => /^\s/.test(t) ? '' : /^['"]/.test(t) ? t : '_')
        group('相似业务条件', digest(normalized), at)
      }
      if (/^(import |export \{|[{});,]+$)/.test(s)) continue
      block.push(at)
      if (block.length > 6) block.shift()
      if (block.length === 6) {
        const body = block.map(a => a.text).join('\n')
        if (body.length >= 150) group('重复代码', digest(body), block[0])
      }
    }
  }
  for (const { name, at } of defs) if (names.get(name) === 1) report('疑似未引用', at, name)
  const last = new Map()
  for (const { kind, name, items } of groups.values()) {
    const first = items[0]
    for (const [index, at] of items.slice(1).entries()) {
      const pair = JSON.stringify([first.file, at.file])
      if (kind === '重复代码') {
        if (at.line - (last.get(pair) ?? -Infinity) < 6) continue
        last.set(pair, at.line)
      }
      const label = kind === '重复代码' || kind === '相似业务条件' ? '' : name + ' '
      report(kind, at, label + '↔ ' + first.file + ':' + first.line, false, [name, index])
    }
  }
  return findings
}

function reviewedIds(files) {
  return new Set((files.get(reviewed) || '').split('\n')
    .filter(l => /^[a-f0-9]{20}\s+\S/.test(l)).map(l => l.split(/\s/)[0]))
}

function revisions(args) {
  const mode = args.shift()
  if (mode === '--staged') {
    if (args.length) throw Error('用法 --staged')
    const head = git(['rev-parse','--revs-only','HEAD']).toString().trim()
    // Materialize an immutable tree without staging or committing any files.
    args = [head || 'EMPTY', git(['write-tree']).toString().trim()]
  }
  const [base, tip = 'HEAD'] = args
  if (!base || args.length > 2 || tip === 'EMPTY') throw Error('用法 --delta <base|EMPTY> [head]')
  return [base,tip]
}

function delta(args, rules) {
  const [base,tip] = revisions(args)
  const previous = snapshot(base)
  const before = inspect(previous, rules)
  const after = snapshot(tip)
  const ignored = reviewedIds(after.files)
  let errors = 0, warnings = 0
  for (const [key, f] of inspect(after, rules)) {
    if (before.has(key) || (!f.error && ignored.has(f.id))) continue
    if (f.error) errors++
    else warnings++
    if (f.error || warnings <= 20 || process.env.PRISTINE_ALL === '1')
      console.log(f.error ? '拦截' : '复核 ' + f.id, f.kind, f.file + ':' + f.line, f.detail)
  }
  // Only report gaps affecting this comparison, including unreadable old versions.
  const gaps = []
  for (const file of new Set([...previous.omitted.keys(), ...after.omitted.keys()])) {
    const old = previous.omitted.get(file), next = after.omitted.get(file)
    if (old?.oid === next?.oid && old?.reason === next?.reason) continue
    gaps.push(file + ' · ' + (next ? next.reason : '基准版本' + old.reason))
  }
  const all = process.env.PRISTINE_ALL === '1'
  for (const gap of gaps.slice(0, all ? gaps.length : 5)) console.log('无法判断', gap)
  console.log('增量审计：' + errors + ' 项拦截，' + warnings + ' 项待复核，' + gaps.length +
    ' 个变更文件无法判断' + (!all && (warnings > 20 || gaps.length > 5) ? '（PRISTINE_ALL=1 查看全部）' : ''))
  return errors ? 1 : 0
}

module.exports = { resolves, relativeReferences, checkable, blockers, snapshot, revisions, delta, reviewLogic, inspect, reviewedIds }
