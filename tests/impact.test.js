const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')
const scanner = path.resolve(__dirname,'../scripts/pristine-scan.js')
const skip = !fs.existsSync(path.join(__dirname,'../scripts/node_modules/typescript/lib/typescript.js'))

function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'pristine-impact-'))
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}))
  const git = (...args) => execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd,encoding:'utf8'}).trim()
  const write = (file,text) => fs.writeFileSync(path.join(cwd,file),text)
  const run = (...args) => spawnSync(process.execPath,[scanner,'--impact',...args],{cwd,encoding:'utf8',timeout:12000,env:{...process.env,PRISTINE_ALL:'1'}})
  function scan(...args) {
    const r = run(...args)
    assert.equal(r.status,0,r.stderr)
    return r.stdout
  }
  git('init','-q')
  write('rule.ts','export const LIMIT = 10\nexport function allowed(x: number) { return x >= LIMIT }')
  write('entry.ts',"import { allowed as check } from './rule'\nexport function submit(n: number) { const valid = check(n); return valid }")
  write('entry.test.ts',"import { submit } from './entry'\nsubmit(10)\nthrow Error('do not execute')")
  write('other.ts','function allowed() {return false}\nallowed()')
  git('add','.');git('commit','-qm','fixture')
  return {git,write,scan,run}
}

test('impact follows aliases and constants, distinguishes same-name functions and reaches tests',{skip},t=>{
  const {scan,run} = project(t)
  const out = scan('rule.ts#LIMIT')
  assert.match(out,/直接引用 rule.ts:2/)
  assert.match(out,/间接调用 entry.ts:2 .*LIMIT → allowed → submit/)
  assert.match(out,/建议复测（未执行）.*entry.test.ts/)
  assert.doesNotMatch(out,/other.ts|→ valid/)
  assert.equal(run('rule.ts#missing').status,2)
})

test('removed definitions use old callers and unstaged edits stay out of the report',{skip},t=>{
  const {scan,write,git} = project(t)
  git('rm','-q','rule.ts')
  write('entry.ts','export const unrelated = 42')
  const index = git('ls-files','--stage')
  const staged = scan('--staged')
  assert.match(staged,/移除（基准版本）.*allowed/)
  assert.match(staged,/直接调用 entry.ts:2/)
  assert.doesNotMatch(staged,/unrelated/)
  assert.equal(git('ls-files','--stage'),index)
  git('commit','-qm','remove')
  assert.equal(scan('--delta','HEAD~1','HEAD'),staged)
})

test('comments are ignored, cycles terminate and Vue script callers keep line numbers',{skip},t=>{
  const {scan,write,git} = project(t)
  write('rule.ts','// note\nexport const LIMIT = 10\nexport function allowed(x: number) { return x >= LIMIT }')
  git('add','rule.ts')
  assert.match(scan('--staged'),/变量定义：0/)
  write('cycle.ts','export function first(){ return second() }\nexport function second(){ return first() }')
  write('Panel.vue',"<template/>\n<script setup lang='ts'>\nimport { first } from './cycle'\nfirst()\n</script>")
  const out = scan('cycle.ts#first')
  assert.match(out,/直接调用 Panel.vue:4/)
  assert.ok(out.split('\n').length<10)
})

test('existing imports across config aliases distinguish a removed export from a migrated caller',{skip},t=>{
  const {git,write,scan} = project(t)
  write('tsconfig.json','{"compilerOptions":{"paths":{"@/*":["./*"]}}}')
  write('Panel.vue',"<script setup lang='ts'>\nimport { allowed as ok } from '@/rule'\n</script><template>{{ ok(42) }}</template>")
  git('add','.'); git('commit','-qm','alias')
  write('rule.ts','export const LIMIT = 10\nfunction allowed(x: number) { return x >= LIMIT }')
  write('entry.ts','export const other = 1')
  git('add','.')
  const report = scan('--staged')
  assert.match(report,/导入失配 Panel.vue:2 仍导入 allowed/)
  assert.doesNotMatch(report,/导入失配 entry.ts/)
  assert.match(report,/allowed .*具名导入 2 → 0/)
  assert.match(report,/脚本关联（旧 → 新）\d+ → 0/)
  git('rm','-fq','rule.ts')
  assert.match(scan('--staged'),/原模块 rule.ts 已无法解析/)
})

test('indirect threshold changes give a witness and unrelated edits stay quiet',{skip},t=>{
  const {git,write,scan} = project(t)
  write('rule.ts','export const LIMIT = 11\nexport function allowed(x: number) { return x >= LIMIT }')
  git('add','.')
  assert.match(scan('--staged'),/判断变化 rule.ts:2 allowed .*反例 10 → true \/ false/)
  write('rule.ts','export const LIMIT = 10\nexport function allowed(x: number) { return x >= LIMIT }')
  git('add','.')
  assert.doesNotMatch(scan('--staged'),/判断变化/)
})

test('report new option drift only for previously equal lists',{skip},t=>{
  const {git,write,scan} = project(t)
  write('a.ts',"export const ROOMS = ['a','b']")
  write('b.ts',"export const ROOMS = ['a','b']")
  write('unrelated.ts',"export const ROOMS = ['x']")
  git('add','.');git('commit','-qm','options')
  write('b.ts',"export const ROOMS = ['a']")
  git('add','.')
  const result = scan('--staged')
  assert.match(result,/选项分歧 ROOMS 原先相同，第 2 项 a.ts:1 "b" ↔ b.ts:1 缺项/)
  assert.doesNotMatch(result,/unrelated.ts/)
  write('a.ts',"export const ROOMS = ['a']")
  git('add','.')
  assert.doesNotMatch(scan('--staged'),/选项分歧/)
})

test('opposite decisions are preserved and a changed exit points to assertions with shared bindings',{skip},t=>{
  const {git,write,scan} = project(t)
  const policy = [
    'function canEdit(user, row) { if (user.admin) return true; return row.active }',
    'function owns(user, row) { if (user.admin) return false; return row.owner === user.id }',
    'module.exports = { canEdit, owns }'
  ].join('\n')
  write('policy.js',policy)
  write('test-policy.mjs',[
    "const {canEdit, owns: check} = await import('./policy.js')",
    'const user = {admin:true}, row = {}, other = {}',
    'ok(check(user, other) === false)',
    'ok(canEdit(user, row) === true)',
    'ok(check(user, row) === false)',
    "throw Error('never execute')"
  ].join('\n'))
  git('add','.'); git('commit','-qm','policy')
  write('policy.js',policy.replace('return row.active','return !!row.active'))
  git('add','.')
  assert.doesNotMatch(scan('--staged'),/条件变化/)
  write('policy.js',policy.replace('return false','return true'))
  git('add','.')
  const result = scan('--staged')
  assert.match(result,/条件变化 owns .*返回值 false → true.*同参断言 \(user, row\) test-policy.mjs:5 .*canEdit 在 test-policy.mjs:4/)
  assert.match(result,/建议复测（未执行）.*test-policy.mjs/)
  assert.doesNotMatch(result,/同参断言 .*test-policy.mjs:3 /)
  git('rm','-q','test-policy.mjs')
  assert.match(scan('--staged'),/基准版本同参断言 .*test-policy.mjs:5 .*新版未匹配到原断言组合/)
})

test('changed precedence and missing guards are review evidence, same outcome reordering stays quiet',{skip},t=>{
  const {git,write,scan} = project(t)
  const guards = ['if (x.self) return false;', 'if (x.blocked) return false;', 'if (x.admin) return true;']
  function stage(order) {
    write('policy.ts','export function permit(x) { '+order.map(i=>guards[i]).join(' ')+' return x.active }')
    git('add','.')
  }
  stage([0,1,2]);git('commit','-qm','guards')
  stage([1,0,2])
  assert.doesNotMatch(scan('--staged'),/条件变化/)
  stage([2,0,1])
  assert.match(scan('--staged'),/先后顺序改变/)
  stage([1,2])
  assert.match(scan('--staged'),/x.self .*原分支未找到/)
})

test('separate blocks with lookalike fixtures do not establish paired assertions',{skip},t=>{
  const {git,write,scan} = project(t)
  const code = 'export function first(x){ if(x.admin) return true; return false }\nexport function second(x){ return false }'
  write('policy.ts',code)
  write('policy.test.ts',"import { first, second } from './policy'\n{ const actor = {}; assert.equal(first(actor), true) }\n{ const actor = {}; assert.equal(second(actor), false) }")
  git('add','.');git('commit','-qm','independent')
  write('policy.ts',code.replace('return true','return false'))
  git('add','.')
  const result = scan('--staged')
  assert.match(result,/条件变化 first/)
  assert.doesNotMatch(result,/同参断言/)
})
