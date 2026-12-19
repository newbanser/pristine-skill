const path = require('node:path')
const fs = require('node:fs')
const { SOURCE_RE } = require('./source-marker')

// Resolve only the scanned snapshot. Read inline path mappings without loading plugins, extended configs or dependencies.
function programFor(ts, files) {
  const sources = new Map(), configs = new Map()
  for (const [file, lines] of Object.entries(files)) {
    if (path.basename(file) === 'tsconfig.json') {
      const dir = path.dirname(path.resolve(file))
      const opts = ts.parseConfigFileTextToJson(file,lines.join('\n')).config?.compilerOptions
      const local = {}
      if (typeof opts?.baseUrl === 'string') local.baseUrl = path.resolve(dir,opts.baseUrl)
      if (opts?.paths && typeof opts.paths === 'object') {
        local.pathsBasePath = dir
        local.paths = Object.fromEntries(Object.entries(opts.paths).filter(([,v]) =>
          Array.isArray(v) && v.every(item => typeof item === 'string')))
      }
      configs.set(dir,local)
      continue
    }
    if (!/\.([mc]?[jt]sx?|vue)$/i.test(file)) continue
    const vue = file.endsWith('.vue')
    let text = lines.join('\n')
    if (vue) {
      const parts = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
      if (!parts.length) continue
      let end = 0
      text = parts.map(m => {
        const gap = text.slice(end,m.index).replace(/[^\n]/g,'')
        end = m.index + m[0].length
        return gap + m[1]
      }).join('')
    }
    const name = path.resolve(file).replaceAll('\\','/')
    sources.set(name, ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, vue ? ts.ScriptKind.TS : undefined))
  }
  const options = { allowJs:true, allowNonTsExtensions:true, noLib:true, types:[], moduleResolution:ts.ModuleResolutionKind.Node10,
    moduleDetection:ts.ModuleDetectionKind.Force, jsx:ts.JsxEmit.Preserve }
  const host = {
    getSourceFile:f => sources.get(f), fileExists:f => sources.has(f), readFile:f => sources.get(f)?.text,
    getCurrentDirectory:() => process.cwd(), getCanonicalFileName:f => f,
    getDefaultLibFileName:() => '', useCaseSensitiveFileNames:() => true, getNewLine:() => '\n',
    writeFile:() => {}, getDirectories:() => []
  }
  // Resolve aliases only from the nearest config included in this snapshot.
  if (configs.size) host.resolveModuleNames = (names, file) => {
    let dir = path.dirname(file)
    while (!configs.has(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir)
    const local = { ...options, ...configs.get(dir) }
    return names.map(name => ts.resolveModuleName(name,file,local,host).resolvedModule)
  }
  return ts.createProgram([...sources.keys()],options,host)
}

function analyze(ts, files, impact = false) {
  const program = programFor(ts,files), checker = program.getTypeChecker()
  const printer = impact && ts.createPrinter({ removeComments:true })
  const records = new Map(), skipped = [], sources = [], imports = new Map()
  function symbol(node) {
    const s = checker.getSymbolAtLocation(node)
    return s && (s.flags & ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(s) : s
  }
  function visit(node, fn) {
    fn(node)
    ts.forEachChild(node, child => { visit(child,fn) })
  }
  function location(node) {
    const src = node.getSourceFile()
    return path.relative(process.cwd(),src.fileName)+':'+(src.getLineAndCharacterOfPosition(node.getStart()).line+1)
  }
  function unwrap(n) {
    while (n && ts.isParenthesizedExpression(n)) n = n.expression
    return n
  }
  function number(n) {
    n = unwrap(n)
    if (!n) return
    if (ts.isNumericLiteral(n)) return Number(n.text)
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken &&
        ts.isNumericLiteral(n.operand)) return -Number(n.operand.text)
  }
  // Keep branch order. Only direct boolean exits supply a comparable outcome.
  function exits(fn) {
    const result = []
    if (!fn?.body || !ts.isBlock(fn.body)) return result
    for (const stmt of fn.body.statements) {
      if (!ts.isIfStatement(stmt) || stmt.elseStatement) continue
      let ret = stmt.thenStatement
      if (ts.isBlock(ret) && ret.statements.length === 1) ret = ret.statements[0]
      if (!ts.isReturnStatement(ret)) continue
      const value = unwrap(ret.expression)?.kind
      if (value !== ts.SyntaxKind.TrueKeyword && value !== ts.SyntaxKind.FalseKeyword) continue
      const condition = printer.printNode(ts.EmitHint.Expression,unwrap(stmt.expression),stmt.getSourceFile())
      result.push({condition, order:result.length, value:value === ts.SyntaxKind.TrueKeyword, at:location(stmt)})
    }
    return result
  }
  // Resolve destructured require() and await import() via the snapshot, including CommonJS shorthand exports.
  function imported(s) {
    const binding = s?.valueDeclaration
    if (!binding || !ts.isBindingElement(binding) || !ts.isObjectBindingPattern(binding.parent) ||
        binding.dotDotDotToken || binding.initializer) return
    const decl = binding.parent.parent
    if (!ts.isVariableDeclaration(decl) || !(decl.parent.flags & ts.NodeFlags.Const)) return
    let call = decl.initializer
    if (call && ts.isAwaitExpression(call)) call = call.expression
    if (!call || !ts.isCallExpression(call) || call.arguments.length !== 1 ||
        !(call.expression.kind === ts.SyntaxKind.ImportKeyword || call.expression.getText() === 'require')) return
    const mod = checker.getSymbolAtLocation(call.arguments[0])
    const name = (binding.propertyName || binding.name).getText()
    const exp = mod && checker.getExportsOfModule(mod).find(item => item.name === name)
    const prop = exp?.valueDeclaration || exp?.declarations?.[0]
    if (prop && ts.isShorthandPropertyAssignment(prop)) return checker.getShorthandAssignmentValueSymbol(prop)
    return exp && (exp.flags & ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(exp) : exp
  }
  function assertion(call) {
    let expr = call.parent
    if (ts.isBinaryExpression(expr) && expr.left === call && expr.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
      if (!ts.isCallExpression(expr.parent) || expr.parent.arguments[0] !== expr ||
          !/^(?:ok|assert|assert\.ok)$/.test(expr.parent.expression.getText())) return
      return expr.right
    }
    if (ts.isCallExpression(expr) && expr.arguments[0] === call && /^(?:assert\.)?(?:strictEqual|equal)$/.test(expr.expression.getText()))
      return expr.arguments[1]
  }
  function predicate(fn) {
    if (!fn?.body || fn.parameters.length !== 1 || fn.asteriskToken ||
        fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) return
    const param = fn.parameters[0]
    if (!ts.isIdentifier(param.name) || param.initializer || param.dotDotDotToken) return
    let expr = fn.body
    if (ts.isBlock(expr)) {
      if (expr.statements.length !== 1 || !ts.isReturnStatement(expr.statements[0])) return
      expr = expr.statements[0].expression
    }
    expr = unwrap(expr)
    if (!expr || !ts.isBinaryExpression(expr)) return
    let op = expr.operatorToken.getText()
    const reverse = new Map([['<','>'],['>','<'],['<=','>='],['>=','<=']])
    const equality = op === '===' || op === '!=='
    if (!reverse.has(op) && !equality) return
    let left = unwrap(expr.left), right = unwrap(expr.right)
    if (number(left) !== undefined || ts.isStringLiteral(left)) {
      const swap = left
      left = right
      right = swap
      if (!equality) op = reverse.get(op)
    }
    let field = ''
    while (ts.isPropertyAccessExpression(left) && !left.questionDotToken) {
      field = '.' + left.name.text + field
      left = left.expression
    }
    if (!ts.isIdentifier(left) || symbol(left) !== symbol(param.name)) return
    let origin
    if (ts.isIdentifier(right)) {
      const decl = symbol(right)?.valueDeclaration
      if (!decl || !ts.isVariableDeclaration(decl) || !(decl.parent.flags & ts.NodeFlags.Const)) return
      origin = location(decl)
      right = decl.initializer
    }
    if (equality) {
      if (!right || !ts.isStringLiteral(right)) return
      return { field: field.slice(1) || param.name.text, op, value:right.text, origin, literal:true }
    }
    const value = number(right)
    if (!Number.isSafeInteger(value)) return
    return { field:field.slice(1) || param.name.text, op, value, origin }
  }
  for (const src of program.getSourceFiles()) {
    if (src.isDeclarationFile) continue
    if (program.getSyntacticDiagnostics(src).length) {
      skipped.push(path.relative(process.cwd(),src.fileName))
      continue
    }
    sources.push(src)
    if (impact) for (const stmt of src.statements) {
      if (!ts.isImportDeclaration(stmt) || stmt.importClause?.isTypeOnly) continue
      const bindings = stmt.importClause?.namedBindings
      if (!bindings || !ts.isNamedImports(bindings)) continue
      const module = checker.getSymbolAtLocation(stmt.moduleSpecifier)
      const target = module?.valueDeclaration
      if (target && (!ts.isSourceFile(target) || program.getSyntacticDiagnostics(target).length)) continue
      const names = target && new Set(checker.getExportsOfModule(module).map(s => s.name))
      for (const item of bindings.elements) {
        if (item.isTypeOnly) continue
        const name = (item.propertyName || item.name).text
        const key = JSON.stringify([src.fileName,stmt.moduleSpecifier.text,name])
        imports.set(key,{name,at:location(item),target:target && path.relative(process.cwd(),target.fileName),found:names?.has(name)})
      }
    }
    visit(src,node => {
      if (!ts.isVariableDeclaration(node) && !ts.isFunctionDeclaration(node)) return
      if (!node.name || !ts.isIdentifier(node.name)) return
      const s = symbol(node.name)
      if (!s || s.valueDeclaration !== node) return
      const fn = ts.isFunctionDeclaration(node) ? node : node.initializer
      const rule = fn && (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn))
        ? predicate(fn) : undefined
      const statement = ts.isVariableDeclaration(node) ? node.parent.parent : node
      const marker = src.text.slice(statement.getFullStart(),statement.getStart()).match(SOURCE_RE)
      const namedCheck = fn && (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn))
        && /^(is|can|has|should|allow|check|validate)[A-Z_]/.test(node.name.text)
      if (impact || rule || marker || namedCheck) {
        const record = { name:node.name.text, at:location(node), marker:marker?.[1], rule, uses:[], dependencies:new Set() }
        if (impact) {
          record.file = path.relative(process.cwd(), src.fileName)
          record.edges = []
          record.importSites = []
          record.checks = []
          record.top = ts.isSourceFile(statement.parent)
          record.callable = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn))
          if (record.top) {
            record.exits = record.callable ? exits(fn) : []
            const prefix = ts.isVariableDeclaration(node) ? [node.parent.flags & ts.NodeFlags.BlockScoped, ts.getCombinedModifierFlags(node)].join(':') : ''
            if (fn && ts.isArrayLiteralExpression(fn) && (node.parent.flags & ts.NodeFlags.Const) &&
                fn.elements.length && fn.elements.every(e => ts.isStringLiteral(e))) {
              record.options = fn.elements.map(e => e.text)
            }
            record.body = prefix + printer.printNode(ts.EmitHint.Unspecified,node,src)
          }
        }
        records.set(s,record)
      }
    })
  }
  const cases = new Map()
  for (const src of sources) visit(src,node => {
    if (impact && ts.isImportSpecifier(node) && !node.isTypeOnly && !node.parent.parent.isTypeOnly) {
      records.get(symbol(node.name))?.importSites.push(location(node))
    }
    if (!ts.isIdentifier(node) || ts.isDeclarationName(node) || ts.isImportSpecifier(node.parent) ||
        ts.isExportSpecifier(node.parent)) return
    const ref = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node
    const call = ts.isCallExpression(ref.parent) && ref.parent.expression === ref
    const s = symbol(node)
    const rec = records.get(s) || (impact && call && records.get(imported(s)))
    if (!rec) return
    if (impact && call) {
      const expected = assertion(ref.parent)
      if (expected && (expected.kind === ts.SyntaxKind.TrueKeyword || expected.kind === ts.SyntaxKind.FalseKeyword)) {
        const args = ref.parent.arguments
        const bindings = args.map(arg => ts.isIdentifier(arg) && symbol(arg)?.valueDeclaration)
        if (args.length && bindings.every(d => d && ts.isVariableDeclaration(d) && (d.parent.flags & ts.NodeFlags.Const))) {
          const scope = ts.findAncestor(ref,n => ts.isBlock(n) || ts.isSourceFile(n))
          const key = JSON.stringify([src.fileName,scope?.pos,...bindings.map(d => d.pos)])
          const check = {rec, at:location(node), value:expected.kind === ts.SyntaxKind.TrueKeyword,
            args:args.map(arg => arg.text).join(', ')}
          if (!cases.has(key)) cases.set(key,[])
          cases.get(key).push(check)
        }
      }
    }
    if (call || impact) {
      let owner = ref.parent
      let caller
      while (owner && !ts.isSourceFile(owner)) {
        if ((ts.isVariableDeclaration(owner) || ts.isFunctionDeclaration(owner)) && owner.name) {
          caller = records.get(symbol(owner.name))
          if (caller && (!impact || caller.top || caller.callable)) break
          caller = undefined
        }
        owner = owner.parent
      }
      if (impact && caller !== rec) rec.edges.push({ caller, at:location(node), call })
      if (call && caller && caller !== rec) caller.dependencies.add(rec.name+' ('+rec.at+')')
    }
    rec.uses.push((call ? '调用 ' : '引用 ') + location(node))
  })
  // Shared argument bindings are test evidence, not proof that a branch is reached.
  for (const group of cases.values()) for (const a of group) {
    for (const b of group) {
      if (a.rec === b.rec || a.value === b.value || a.rec.file !== b.rec.file) continue
      a.rec.checks.push({at:a.at,args:a.args,value:a.value,other:b.rec.name,otherAt:b.at,otherValue:b.value})
    }
  }
  return { records:[...records.values()], skipped, imports }
}

function counterexample(a,b) {
  if (a.literal || b.literal || (a.op === b.op && a.value === b.value)) return
  const test = ({op,value:n},x) => ({'<':x<n,'<=':x<=n,'>':x>n,'>=':x>=n})[op]
  const samples = [a.value,b.value,a.value-1,a.value+1,b.value-1,b.value+1,(a.value+b.value)/2]
  const x = samples.find(x => Number.isSafeInteger(x) && test(a,x) !== test(b,x)) ?? samples.at(-1)
  if (test(a,x) !== test(b,x)) return (Number.isInteger(x) ? '' : '整数域等价，小数') +
    '反例 '+x+' → '+test(a,x)+' / '+test(b,x)
}

function compare(a,b) {
  if (a.op === b.op && a.value === b.value) return '比较条件相同'
  if (a.literal || b.literal) return '枚举条件不同，核对适用范围'
  return counterexample(a,b) || '整数样本未发现差异'
}

function compiler() {
  const entry = path.join(__dirname,'node_modules','typescript','lib','typescript.js')
  return fs.existsSync(entry) ? require(entry) : null
}

function appendMap(lines, files) {
  const ts = compiler()
  lines.push('## 候选业务规则','')
  if (!ts) {
    lines.push('未安装解析器，仅显示基础索引。在 Pristine 目录运行 `npm install --prefix scripts --ignore-scripts` 启用静态分析。','')
    return
  }
  const {records,skipped} = analyze(ts,files)
  lines.push('分析 JS/TS 和 Vue 脚本中的静态引用。命名匹配仅用于导航，数值反例仅适用于单参数直接比较。反例针对表达式，未执行项目代码。未解析到调用不代表无人使用。','')
  lines.push('统计：'+records.length+' 个标注或候选，'+records.reduce((n,r) => n+r.uses.filter(u => u.startsWith('调用 ')).length,0)+' 处直接调用。','')
  const groups = new Map()
  for (const r of records) {
    const p = r.rule
    const rule = p ? ' · '+p.field+' '+p.op+' '+JSON.stringify(p.value)+(p.origin ? '（常量 '+p.origin+'）' : '') : ''
    lines.push('- '+(r.marker ? '标注 '+r.marker : '候选')+' · `'+r.name+'` · '+r.at+rule)
    for (const dep of r.dependencies) lines.push('  - 依赖 '+dep)
    for (const use of r.uses) lines.push('  - '+use)
    if (!p) continue
    const keys = p.literal ? ['枚举值 '+JSON.stringify(p.value)] : (p.field.length > 1 ? ['字段 '+p.field] : [])
    if (r.marker) keys.push('标注 '+r.marker)
    for (const key of keys) {
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(r)
    }
  }
  lines.push('', '## 关联复核','', '同字段只说明值得对照。先核对业务对象、单位、适用人群和输入域，再判断是否需要统一。','')
  for (const [key, group] of groups) {
    if (group.length < 2) continue
    const first = group.find(r => r.marker) || group[0]
    for (const other of group) {
      if (first === other) continue
      if (!key.startsWith('标注') && first.marker && other.marker) continue
      lines.push('- '+key+' · '+first.name+' ('+first.at+') ↔ '+other.name+' ('+other.at+') · '+compare(first.rule,other.rule))
    }
  }
  if (skipped.length) lines.push('', '语法错误，跳过 '+skipped.join('、'))
  lines.push('')
}

module.exports = { appendMap, programFor, compiler, analyze, counterexample }
