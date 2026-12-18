const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const scanner = path.resolve(__dirname,'../scripts/pristine-scan.js')
const enabled = fs.existsSync(path.resolve(__dirname,'../scripts/node_modules/typescript/lib/typescript.js'))
function fixture(t, files) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'pristine-map-'))
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}))
  for(const [name,text] of Object.entries(files)) fs.writeFileSync(path.join(cwd,name), text)
  return (status=0) => {
    const r = spawnSync(process.execPath,[scanner,'--map','.'],{cwd,encoding:'utf8'})
    assert.equal(r.status,status,r.stderr)
    return fs.readFileSync(path.join(cwd,'SOURCE_MAP.md'),'utf8')
  }
}
test('preserve manual files and index source annotations without executing the project', t => {
  assert.equal(fixture(t,{'SOURCE_MAP.md':'manual'})(2),'manual')
  const run = fixture(t,{'a.js':'// SOURCE: minimum\nconst age = 18\nthrow Error("never execute")'})
  assert.match(run(),/minimum.*a.js:1/)
  assert.equal(run(),run())
})
test('relative alias, Vue script lines, constants and domain-specific counterexamples',{skip:!enabled},t=>{
  const map = fixture(t,{
    'limit.ts':'export const MIN = 18',
    'server.ts':"import { MIN } from './limit'\n// SOURCE: enrollment\nexport function canApply(u: User) { return u.age >= MIN }",
    'panel.vue':"<template></template>\n<script setup lang='ts'>\nimport {canApply as verify} from './server'\nconst checkEligibility = (p: User) => p.age > 17\nverify(person)\n</script>",
    'client.ts':'export const permit = person => 18 < person.age',
    'other.js':'const other = profile => profile.score > 18\n// canApply(x)\nconst str = "canApply(x)"'
  })()
  assert.match(map,/标注 enrollment.*常量 limit.ts:1/)
  assert.match(map,/调用 panel.vue:5/)
  assert.match(map,/checkEligibility.*整数域等价，小数反例 17.5/)
  assert.match(map,/permit.*反例 18 → true \/ false/)
  assert.doesNotMatch(map,/调用 other.js|↔ other /)
})
test('independent domains remain separate, shared helpers are dependencies',{skip:!enabled},t=>{
  const map = fixture(t,{
    'rules.js':"function isAdmin(user){return user.role === 'admin'}\nfunction canApprove(u){return isAdmin(u) || u.owner}\nfunction isOwner(u){return !isAdmin(u) && u.owner}",
    'a.js':'// SOURCE: finance\nconst isPaid = a => a.age >= 15',
    'b.js':'// SOURCE: admission\nconst allowed = b => b.age > 15'
  })()
  assert.equal(map.match(/依赖 isAdmin/g)?.length,2)
  assert.doesNotMatch(map,/↔|反例 15/)
})
