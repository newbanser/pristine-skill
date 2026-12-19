const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pristine-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c','core.hooksPath=/dev/null',
    '-c','user.name=fixture','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args], { cwd })
  const write = (file, text) => fs.writeFileSync(path.join(cwd, file), text)
  function commit() {
    git('add','.')
    git('commit','-qm','fixture')
    return git('rev-parse','HEAD').toString().trim()
  }
  function check(a,b,status = 0) {
    const r = spawnSync(process.execPath, [path.resolve(__dirname,'../scripts/pristine-scan.js'),'--delta',a,b], { cwd, encoding:'utf8' })
    assert.equal(r.status, status, r.stderr + r.stdout)
    return r.stdout
  }
  git('init','-q')
  function scan(...args) {
    return execFileSync(process.execPath, [path.resolve(__dirname,'../scripts/pristine-scan.js'),...args], {cwd, encoding:'utf8'})
  }
  return { cwd, git, write, commit, check, scan }
}

test('compare pushed trees without editing or executing the checkout', t => {
  const { cwd, write, commit, check } = fixture(t)
  const body = Array.from({length:6}, (_,i) => 'result.push(calculateTotal(input, ' + i + '))').join('\n')
  write('a.js', "// SOURCE: refund\nexport function refundTotal() {\nif (age > 12 && cost >= 100) {\n" + body + "\n}\n}")
  write('main.js', "import {refundTotal} from './a.js'\n// hotfix\nrefundTotal()")
  write('说明.md','[参考](./a.js)')
  const base = commit()
  write('b.js', "// SOURCE: refund\nexport function refundTotal() {\nif (years > 12 && price >= 100) {\n" + body + "\n}\n}\nfunction lonely() {}")
  write('examples.js', `const sample = "import './fake.js'" // require('./comment.js')
const real = require('./missing.js')`)
  write('multiline.js', "`demo\nimport './example.js'\n`\n/*\nrequire('./ignored.js')\n*/")
  const next = commit()
  const out = check(base,next)
  for (const kind of ['重复真源','重复代码','同名定义','相似业务条件','疑似未引用']) assert.match(out,new RegExp(kind))
  assert.doesNotMatch(out,/hotfix|patch-pile/)
  assert.doesNotMatch(out, /fake\.js|comment\.js|example\.js|ignored\.js/)
  assert.match(out, /相对引用失效 .*missing\.js/)
  const id = out.match(/复核 (\w+) 疑似未引用/)[1]
  write('.pristine-reviewed', id + ' external callback')
  const reviewed = commit()
  assert.doesNotMatch(check(base,reviewed),/疑似未引用/)
  fs.unlinkSync(path.join(cwd,'a.js'))
  const removed = commit()
  const refs = check(reviewed,removed)
  assert.match(refs,/相对引用失效/)
  assert.match(refs,/文档断链/)
  write('package.json','{')
  write('bad.js','<<<<<<< HEAD\na\n=======\nb\n>>>>>>> other')
  const bad = commit()
  write('package.json','{}')
  assert.match(check(removed,bad,1),/2 项拦截/)
  assert.match(check(bad,bad),/0 项拦截，0 项待复核/)
  assert.match(check('EMPTY',next),/patch-pile/)
  check('unknown-ref',next,2)
})

test('review staged changes independently of the checkout, including first commit', t => {
  const { git, write, commit, scan } = fixture(t)
  write('core.js', 'function adapt(x) { return normalize(x) }')
  git('add','core.js')
  const index = git('ls-files','--stage')
  write('core.js','function adapt(x) { return normalize(x.trim()) }')
  assert.match(scan('--staged'), /原样转发.*adapt → normalize/)
  assert.deepEqual(git('ls-files','--stage'), index)
  assert.doesNotMatch(scan('.'), /原样转发/)
  commit()
  write('core.js','function choose(ok) {\nreturn ok ? price : price;\n}')
  git('add','core.js')
  assert.match(scan('--staged'), /分支同值/)
  commit()
  assert.doesNotMatch(scan('--staged'), /分支同值/)
})

test('boundary counterexample is reproducible in full and delta scans', t => {
  const { write, commit, scan, check } = fixture(t)
  write('server.js', 'export function canBuy(user) {\n  return user.age >= 18\n}')
  const base = commit()
  write('client.js', 'export const canBuy = person => person.age > 18')
  const next = commit()
  for (const out of [scan('.'),check(base,next)]) {
    assert.match(out, /判断边界不同.*输入 18 时结果相反/)
    assert.match(out, /server.js:1/)
    assert.match(out, /client.js:1/)
  }
  write('client.js','export const canBuy = person => person.age >= 18')
  assert.doesNotMatch(check(base,commit()), /判断边界不同/)
})

test('different fields, transformations, validation and quoted examples stay quiet', t => {
  const {write,scan} = fixture(t)
  write('first.js', 'function isEligible(u) { return u.age >= 18 }')
  write('other.js', [
    'const isEligible = u => u.score >= 90',
    'function validate(x) { return verify(x.trim()) }',
    'const wrap = x => check(x, true)',
    'function choose(ok) {','return ok ? yes : no','}',
    '/* function alias(x) { return f(x) } */',
    'const example = "return ok ? value : value"'
  ].join('\n'))
  assert.doesNotMatch(scan('.'), /判断边界不同|原样转发|分支同值/)
})

test('typed predicates and numeric limits report actionable differences only', t => {
  const {write, commit, check} = fixture(t)
  write('a.ts', 'export const MAX_RETRIES = 3\nexport const isReady = (n: number): boolean => n >= 5')
  const base = commit()
  write('b.ts','export const MAX_RETRIES: number = 6\nexport function isReady(count: number): boolean { return count > 5 }')
  const out = check(base,commit())
  assert.match(out,/同名常量异值.*MAX_RETRIES=6.*的 3/)
  assert.match(out,/输入 5 时结果相反/)
  write('b.ts','export const MAX_RETRIES = 3')
  assert.doesNotMatch(check(base,commit()),/同名常量异值/)
})

test('separate confirmed failures, review signals and only changed coverage gaps', t => {
  const {write, commit, check, cwd} = fixture(t)
  write('unchanged.png', 'opaque')
  write('old.ts', 'a'.repeat(2097153))
  const base = commit()
  write('old.ts', 'export const ok = 1')
  write('binary.js', 'x\0y')
  write('theme.css', 'body {}')
  write('service.js', '// hotfix: external compatibility\nexport function adapt(x) { return x }')
  // 放在子目录：Node 在含无效 package.json 的目录里无法启动子进程
  fs.mkdirSync(path.join(cwd, 'sub'))
  write('sub/package.json', '{')
  const head = commit()
  const result = check(base, head, 1)
  assert.match(result, /拦截 无效 package.json/)
  assert.match(result, /复核 \w+ 待核实 service.js/)
  assert.match(result, /无法判断 old.ts · 基准版本超过 2 MiB/)
  assert.match(result, /无法判断 binary.js · 含二进制内容/)
  assert.match(result, /无法判断 theme.css · 无适用规则/)
  assert.doesNotMatch(result, /unchanged.png/)
  assert.match(result, /3 个变更文件无法判断/)
  assert.match(check(head,head), /0 个变更文件无法判断/)
})

test('unsupported changes alone are neither verified nor blocking', t => {
  const {write, commit, check} = fixture(t)
  write('app.js', 'export const x = 1')
  const base = commit()
  write('app.min.js', 'x()')
  const head = commit()
  assert.match(check(base,head), /0 项拦截，0 项待复核，1 个变更文件无法判断/)
})

test('commented declarations require complete keywords in both scan modes', t => {
  const {write, commit, check, scan} = fixture(t)
  write('classes.js', 'export const x = 1')
  const base = commit()
  write('classes.js', '// classes.major_code\n// class11\n// constant value\n// class Retired {}')
  const head = commit()
  for (const text of [check(base, head), scan('--scan', '.')]) {
    assert.doesNotMatch(text, /classes\.js:[123] /)
    assert.match(text, /classes\.js:4/)
  }
})
