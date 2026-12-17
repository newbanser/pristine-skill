const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const SCAN = path.resolve(__dirname, '../scripts/pristine-scan.js')
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'bench', GIT_AUTHOR_EMAIL: 'bench@example.invalid',
  GIT_COMMITTER_NAME: 'bench', GIT_COMMITTER_EMAIL: 'bench@example.invalid',
}

function repo(baseFiles, t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pristine-bench-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, env: GIT_ENV }).toString()
  const write = (rel, text) => {
    const p = path.join(dir, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, text)
  }
  git('init', '-q')
  for (const [rel, text] of Object.entries(baseFiles)) write(rel, text)
  git('add', '-A')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD').trim()
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'change')
    return git('rev-parse', 'HEAD').trim()
  }
  return { dir, write, commit, base }
}

function delta(cwd, base, head) {
  const r = spawnSync(process.execPath, [SCAN, '--delta', base, head], { cwd, encoding: 'utf8' })
  const findings = []
  for (const line of r.stdout.split('\n')) {
    let m = line.match(/^复核 ([a-f0-9]{20}) (.+?) (\S+):(\d+) (.*)$/)
    if (m) { findings.push({ kind: m[2], id: m[1], at: m[3] + ':' + m[4], detail: m[5] }); continue }
    m = line.match(/^拦截 (.+?) (\S+):(\d+) (.*)$/)
    if (m) findings.push({ kind: m[1], error: true, at: m[2] + ':' + m[3], detail: m[4] })
  }
  return { findings, status: r.status }
}

const base = {
  'README.md': '# demo\n\n[入口](src/app.js)\n',
  'src/app.js': "import { add } from './math.js'\n\nexport function main() {\n  return add(1, 2)\n}\n\nmain()\n",
  'src/math.js': 'export function add(a, b) {\n  return a + b\n}\n',
}

const scenarios = [
  {
    name: '干净改动不报',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', base['src/app.js'] + '\n// 入口在文件底部\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: [], allowExtra: false, expectError: false }
    },
  },
  {
    name: '新增补丁信号词 → 待核实',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', base['src/app.js'] + '\n// hotfix: avoid crash on empty list\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['待核实'], allowExtra: false, expectError: false }
    },
  },
  {
    name: '基准里已有的问题不重复报',
    run(t) {
      const old = base['src/app.js'] + '\n// hotfix: avoid crash on empty list\n'
      const r = repo({ ...base, 'src/app.js': old }, t)
      r.write('src/app.js', old + '// 只改注释\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: [], allowExtra: false, expectError: false }
    },
  },
  {
    name: '死函数被报出，复核后不再报',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', base['src/app.js'] + '\nfunction lonelyHelper() {\n  return 1\n}\n')
      const head = r.commit()
      const first = delta(r.dir, r.base, head)
      assert.equal(first.status, 0)
      const dead = first.findings.find(f => f.kind === '疑似未引用')
      if (!dead) return { ...first, expect: ['疑似未引用'], allowExtra: false, expectError: false, ok: false, gotLabel: '没报出' }
      r.write('.pristine-reviewed', dead.id + ' external callback\n')
      const head2 = r.commit()
      const second = delta(r.dir, r.base, head2)
      const still = second.findings.some(f => f.kind === '疑似未引用')
      return {
        findings: second.findings, status: second.status,
        expect: [], allowExtra: false, expectError: false,
        expectLabel: '待复核；复核后不报',
        gotLabel: still ? '复核后仍报' : '报出 → 复核后不报',
        ok: !still && second.findings.length === 0,
      }
    },
  },
  {
    name: '新增文档断链 → 文档断链',
    run(t) {
      const r = repo(base, t)
      r.write('README.md', base['README.md'] + '\n[缺失文档](docs/missing.md)\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['文档断链'], allowExtra: false, expectError: false }
    },
  },
  {
    name: '新增不存在的相对引用 → 相对引用失效',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', "import { x } from './nope.js'\n" + base['src/app.js'])
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['相对引用失效'], allowExtra: false, expectError: false }
    },
  },
  {
    name: '合并冲突标记 → 拦截且退出码非 0',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', '<<<<<<< HEAD\nconst a = 1\n=======\nconst a = 2\n>>>>>>> other\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['合并冲突'], allowExtra: false, expectError: true }
    },
  },
  {
    name: '新增注释掉的代码 → 注释掉的代码',
    run(t) {
      const r = repo(base, t)
      r.write('src/app.js', base['src/app.js'] + '\n// const removed = 1\n')
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['注释掉的代码'], allowExtra: false, expectError: false }
    },
  },
  {
    name: '两处 SOURCE 同名 → 重复真源',
    run(t) {
      const r = repo(base, t)
      r.write('src/a.js', '// SOURCE: pricing\nexport function priceA() {\n  return 1\n}\n')
      r.write('src/b.js', '// SOURCE: pricing\nexport function priceB() {\n  return 2\n}\n')
      r.write('src/app.js', base['src/app.js'] + "import { priceA } from './a.js'\nimport { priceB } from './b.js'\npriceA()\npriceB()\n")
      const head = r.commit()
      return { ...delta(r.dir, r.base, head), expect: ['重复真源'], allowExtra: false, expectError: false }
    },
  },
]

for (const scenario of scenarios) {
  test(scenario.name, t => {
    const result = scenario.run(t)
    assert.equal(result.status, result.expectError ? 1 : 0)
    if (result.ok !== undefined) return assert.ok(result.ok, result.gotLabel)
    const actual = new Set(result.findings.map(f => f.kind))
    for (const kind of result.expect) assert.ok(actual.has(kind), kind)
    if (!result.allowExtra) assert.deepEqual(actual, new Set(result.expect))
  })
}
