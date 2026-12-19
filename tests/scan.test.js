const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const scanner = path.resolve(__dirname, '../scripts/pristine-scan.js')

function fixture(t, files) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pristine-scan-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  for (const [name, contents] of Object.entries(files)) fs.writeFileSync(path.join(cwd, name), contents)
  return (targets, all = false) => spawnSync(process.execPath, [scanner, '--scan', ...targets], {
    cwd, encoding: 'utf8', env: { ...process.env, PRISTINE_ALL: all ? '1' : '0' }
  })
}

test('empty, missing and partially invalid targets cannot report a clean scan', t => {
  const run = fixture(t, { 'clean.js': 'let value = 1', 'image.png': '' })
  for (const targets of [['missing'], ['image.png'], ['clean.js', 'missing'], ['clean.js', 'image.png']]) {
    const result = run(targets)
    assert.equal(result.status, 2)
    assert.doesNotMatch(result.stdout, /0 项候选/)
  }
  assert.equal(fixture(t, {})(['.']).status, 2)
})

test('coverage counts distinct inputs and names oversized omissions', t => {
  const run = fixture(t, { 'clean.js': 'let value = 1', 'large.js': ' '.repeat(2097153), 'app.min.js': '' })
  const result = run(['.', 'clean.js'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /已读 1 个文件.*1 个非目标条目.*1 个超大文件/)
  assert.match(result.stderr, /large.js/)
  assert.match(result.stdout, /0 项候选/)
})

test('scanner basename and test files get the same real checks', t => {
  const run = fixture(t, { 'pristine-scan.js': '// hotfix', 'app.test.js': 'run() // hotfix', 'db.ts': 'db.exec("ALTER TABLE orders ADD total INT")' })
  const result = run(['.'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /3 项候选/)
})

test('quoted examples and rule patterns remain available on demand', t => {
  const run = fixture(t, { 'check.js': "check('// hotfix')\ncheck(/legacy/)\nconst dead = 1\nuse(dead)" })
  const result = run(['.'])
  assert.match(result.stdout, /折叠 4 项/)
  assert.match(result.stdout, /0 项候选/)
  assert.match(run(['.'], true).stdout, /4 项候选/)
})

test('a quoted SQL example and a live migration have different evidence', t => {
  const run = fixture(t, {
    'rule.js': "const examples = ['ALTER TABLE orders ADD id INT']",
    'live.js': "migrate()\nconst sql = 'ALTER TABLE orders ADD id INT'"
  })
  const result = run(['.'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /2 项候选/)
  assert.match(result.stdout, /折叠 1 项/)
  assert.doesNotMatch(result.stdout, /rule\.js:/)
})

test('a name occurrence alone does not establish calls or safe deletion', t => {
  const run = fixture(t, {
    'callback.js': "function onMessage() {}\n// SOURCE: price\nconst price = 5\nlog('price')"
  })
  const result = run(['.'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /疑似未引用: onMessage/)
  assert.match(result.stdout, /存在同名文本，调用关系待核实: price/)
  assert.doesNotMatch(result.stdout, /零调用|真源（有调用）/)
})

test('path-style SOURCE names stay whole and only identical paths collide', t => {
  const run = fixture(t, {
    'a.js': "// SOURCE: src/utils/date.js\nexport function a() { return 1 }",
    'b.js': "// SOURCE: src/utils/number.js\nexport function b() { return 2 }",
    'c.js': "// SOURCE: src/utils/date.js\nexport function c() { return 3 }"
  })
  const out = run(['.']).stdout
  assert.match(out, /重复定义（2 个文件都有定义形态）: src\/utils\/date\.js/)
  assert.doesNotMatch(out, /重复定义.*: src\b(?!\/)/)
  assert.doesNotMatch(out, /重复定义.*number\.js/)
})

test('report separates paired evidence from weak keyword leads', t => {
  const run = fixture(t, { 'a.js': '// hotfix applied\nlet x = 1' })
  const out = run(['.']).stdout
  assert.match(out, /线索（关键词，最弱）· patch-pile signals/)
  assert.match(out, /分层：成对对比 0 · 引用证据不足 \d+ · SOURCE 重复定义 0 · 关键词线索 1/)
})

test('bounded review output preserves totals and allows full inspection', t => {
  const run = fixture(t, { 'db.js': Array.from({length: 7}, (_,i) => '// migration step ' + i).join('\n') })
  const brief = run(['.']).stdout
  assert.match(brief, /7 项候选/)
  assert.match(brief, /存量数据/)
  assert.doesNotMatch(brief, /db.js:7/)
  assert.match(run(['.'], true).stdout, /db.js:7/)
})

test('distinguish a negated fallback from a conditional or another active fallback', t => {
  const run = fixture(t, { 'policy.js': [
    '// 超管不兜底。',
    '// 旧版不再兜底，其他入口兜底。',
    '// 不兜底的话会漏数据',
    '// 不兜底，临时修复'
  ].join('\n') })
  const brief = run(['.']).stdout
  assert.doesNotMatch(brief, /policy.js:1 /)
  for (const line of [2,3,4]) assert.ok(brief.includes('policy.js:' + line + ' '))
  assert.match(run(['.'], true).stdout, /policy.js:1 /)
})

test('JSON prose is weak evidence but configuration keys and package scripts remain visible', t => {
  const run = fixture(t, {
    'content.json': '{\n"text": "备份和还原",\n"backup": "daily",\n"mode": "legacy"\n}',
    'package.json': '{\n"scripts": {\n"build": "node legacy.js"\n}\n}'
  })
  const brief = run(['.']).stdout
  assert.doesNotMatch(brief, /content.json:2/)
  assert.match(brief, /content.json:3/)
  assert.match(brief, /content.json:4/)
  assert.match(brief, /package.json:3/)
  assert.match(run(['.'], true).stdout, /content.json:2/)
})

test('preview gives distinct files space and keeps destructive SQL visible', t => {
  const run = fixture(t, {
    'a.js': Array(8).fill('// migration').join('\n'),
    'b.sql': 'ALTER TABLE items ADD COLUMN x INT',
    'z.sql': 'ALTER TABLE items DROP COLUMN x'
  })
  const brief = run(['.']).stdout
  assert.match(brief, /涉及 3 个文件/)
  assert.match(brief, /10 项候选/)
  assert.ok(brief.indexOf('z.sql:1') >= 0 && brief.indexOf('z.sql:1') < brief.indexOf('a.js:1'))
  assert.match(brief, /b.sql:1/)
  assert.match(run(['.'], true).stdout, /a.js:8/)
})
