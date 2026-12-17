// Compare Git objects only. No checkout, project scripts or working-tree ignores.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const path = require('node:path').posix
const digest = s => createHash('sha256').update(s).digest('hex').slice(0, 20)
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 256 * 1024 * 1024 })
const code = /\.(?:[cm]?[jt]sx?|vue|svelte|py|sh|sql)$/
const js = /\.(?:[cm]?[jt]sx?|vue|svelte)$/
const skip = /(^|\/)(?:node_modules|dist|build|vendor|coverage)(\/|$)|\.min\.js$/
const reviewed = '.pristine-reviewed'

function snapshot(ref) {
  const paths = new Set(), files = new Map(), blobs = []
  if (ref === 'EMPTY') return { paths, files }
  const tree = git(['rev-parse', '--verify', '--end-of-options', ref + '^{tree}']).toString().trim()
  for (const row of git(['ls-tree', '-rlz', tree]).toString().split('\0')) {
    if (!row) continue
    const tab = row.indexOf('\t'), file = row.slice(tab + 1)
    paths.add(file)
    const [mode, , oid, size] = row.slice(0, tab).split(/\s+/)
    if (!mode.startsWith('100') || skip.test(file)) continue
    if (file !== reviewed && !code.test(file) && !/\.(md|markdown|json|html|css)$/.test(file)) continue
    if (+size <= 2 * 1024 * 1024) blobs.push({ file, oid })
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
      if (!text.includes('\0')) files.set(file, text)
    }
  }
  return { paths, files }
}

function resolves(paths, file, target) {
  const base = path.join(path.dirname(file), target.split(/[?#]/)[0])
  if (paths.has(base)) return true
  for (const ext of ['js','jsx','mjs','cjs','ts','tsx','vue','svelte','json']) {
    if (paths.has(base + '.' + ext) || paths.has(base + '/index.' + ext)) return true
  }
  return /\.js$/.test(base) && paths.has(base.slice(0, -3) + '.ts')
}

function inspect({ paths, files }, { RULES, DEF_RE, COMMENTED_CODE_RE }) {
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
    if (path.basename(file) === 'package.json') {
      try { JSON.parse(text.replace(/^\uFEFF/, '')) }
      catch { report('无效 package.json', { file, line: 1, text: '' }, '', true) }
    }
    const source = code.test(file), script = js.test(file)
    const lines = text.split(/\r?\n/), block = []
    if (script) {
      // Consume strings and comments across lines so examples stay inert.
      const imports = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\/|(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"\r\n]+)['"]/g
      let offset = 0, line = 1
      for (const m of text.matchAll(imports)) {
        if (!m[1] || resolves(paths, file, m[1])) continue
        while (offset < m.index) if (text[offset++] === '\n') line++
        report('相对引用失效', { file, line, text: lines[line - 1].trim() }, m[1])
      }
    }
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i], s = raw.trim(), at = { file, line: i + 1, text: s }
      if (/^<<<<<<< /.test(raw) && (source || file.endsWith('.json')) &&
          /^<<<<<<< [^\n]*\n[\s\S]*?^=======\n[\s\S]*?^>>>>>>> .+/m.test(lines.slice(i).join('\n'))) {
        report('合并冲突', at, '', true)
      }
      if (/^\s*ALTER\s+TABLE\b/i.test(raw) && file.endsWith('.sql')) report('待核实', at, 'schema change')
      if (!source) {
        if (/\.md$/.test(file)) for (const m of s.matchAll(/\]\(([^\s)]+)\)/g)) {
          const link = m[1].split(/[?#]/)[0]
          if (link && !/^(?:\w+:|\/)/.test(link) && !resolves(paths,file,link) &&
              ![...paths].some(p => p.startsWith(path.join(path.dirname(file),link) + '/'))) report('文档断链', at, link)
        }
        continue
      }
      const marker = s.match(/^\/\/\s*SOURCE:\s*([\w$.-]+)/)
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

module.exports = function delta(args, rules) {
  const [base, tip = 'HEAD'] = args
  if (!base || args.length > 2 || tip === 'EMPTY') throw Error('用法 --delta <base|EMPTY> [head]')
  const before = inspect(snapshot(base), rules)
  const after = snapshot(tip)
  const ignored = new Set((after.files.get(reviewed) || '').split('\n')
    .filter(l => /^[a-f0-9]{20}\s+\S/.test(l)).map(l => l.split(/\s/)[0]))
  let errors = 0, warnings = 0
  for (const [key, f] of inspect(after, rules)) {
    if (before.has(key) || (!f.error && ignored.has(f.id))) continue
    if (f.error) errors++
    else warnings++
    if (f.error || warnings <= 20 || process.env.PRISTINE_ALL === '1')
      console.log(f.error ? '拦截' : '复核 ' + f.id, f.kind, f.file + ':' + f.line, f.detail)
  }
  console.log('增量审计：' + errors + ' 项拦截，' + warnings + ' 项待复核' + (warnings > 20 ? '（PRISTINE_ALL=1 查看全部）' : ''))
  return errors ? 1 : 0
}
