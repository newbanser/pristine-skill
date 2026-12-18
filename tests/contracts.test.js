const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { contracts } = require('../scripts/contracts')
const skip = !fs.existsSync(path.join(__dirname,'../scripts/node_modules/typescript/lib/typescript.js'))
const fixture = client => contracts({
  'server/index.js':[
    "const routes = require('./items')",
    "app.use('/api/items', routes.router)",
    "throw Error('must not execute')"
  ],
  'server/items.js':[
    "const { registerForms } = require('./forms')",
    "const router = Router()",
    "router.get('/:id(\\\\d+)', handler)",
    "router.post('/freeze', handler)",
    "router.post('/resume', handler)",
    "registerForms(router)",
    "module.exports = { router }"
  ],
  'server/forms.js':[
    "function registerForms(r) { r.put('/forms/:id', write) }",
    "module.exports = { registerForms }"
  ],
  'client/View.vue':[
    '<script setup lang="ts">',
    "import { api as http } from './api'",
    "const base = '/items'",
    ...client,
    '</script>'
  ]
},'/api')

test('tracks Vue aliases, delegated routes, numeric paths, query suffixes and both branches',{skip},()=>{
  const result = fixture([
    "http.put(`${base}/forms/${id}`, body)",
    "http.get<Row>(base + '/' + id + (q ? '?q='+q : ''))",
    "http.post(open ? '/items/freeze' : '/items/resume', {})",
    "// http.put('/ignored')"
  ])
  assert.equal(result.matched,4)
  assert.deepEqual(result.skipped,[])
  assert.deepEqual(result.findings,[])
})

test('distinguishes method drift, removed paths and unresolved targets',{skip},()=>{
  const result = fixture(["api.del('/items/forms/42')","api.get('/items/gone')","api.get(dynamicPath)"])
  assert.equal(result.matched,0)
  assert.match(result.findings[0], /DELETE .*View.vue:4.*PUT .*forms.js:1/)
  assert.match(result.findings[1], /gone.*未找到静态路径/)
  assert.deepEqual(result.skipped,['client/View.vue:6'])
})
