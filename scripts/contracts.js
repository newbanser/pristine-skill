// Static path/method comparison. No network, project imports or handler execution.
const path = require('node:path')
const { programFor, compiler } = require('./source-map')
const verbs = new Set(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'])
const normalize = s => s.split(/[?#]/)[0].replace(/\/$/,'') || '/'
const join = (a,b) => normalize(a.replace(/\/$/,'') + b)

function contracts(files, base) {
  const ts = compiler()
  if (!ts) throw Error('请在技能目录运行 npm install --prefix scripts --ignore-scripts')
  const program = programFor(ts,files)
  const checker = program.getTypeChecker()
  const registrations = new Map()
  const requests = [], routes = [], mounts = [], modules = new Map()
  const skipped = []
  const str = n => n && ts.isStringLiteralLike(n) ? n.text : undefined
  // Keep alternatives separate. An unknown expression can stand for one whole
  // path segment, never for an arbitrary prefix or suffix.
  function paths(node, depth = 0) {
    const unknown = ['\0']
    if (!node || depth > 12) return unknown
    const expand = n => paths(n,depth+1)
    const combine = (a,b) => a.length*b.length > 24 ? unknown :
      [...new Set(a.flatMap(x=>b.map(y=>/[?#]/.test(x) ? x : x+y)))]
    if (str(node) !== undefined) return [str(node)]
    if (ts.isParenthesizedExpression(node)) return expand(node.expression)
    if (ts.isIdentifier(node)) {
      const decl = checker.getSymbolAtLocation(node)?.valueDeclaration
      if (decl && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) &&
          decl.parent.flags & ts.NodeFlags.Const) return expand(decl.initializer)
    }
    if (ts.isConditionalExpression(node)) {
      const variants = [...new Set([...expand(node.whenTrue),...expand(node.whenFalse)])]
      return variants.length <= 24 ? variants : unknown
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
      return combine(expand(node.left),expand(node.right))
    if (!ts.isTemplateExpression(node)) return unknown
    let result = [node.head.text]
    for (const span of node.templateSpans) {
      if (result.every(x=>/[?#]/.test(x))) break
      result = combine(combine(result,expand(span.expression)),[span.literal.text])
    }
    return result
  }
  function walk(node, fn) {
    fn(node)
    ts.forEachChild(node, child => { walk(child,fn) })
  }
  for (const src of program.getSourceFiles()) {
    if (src.isDeclarationFile) continue
    const file = path.relative(process.cwd(),src.fileName)
    if (program.getSyntacticDiagnostics(src).length) { skipped.push(file); continue }
    const bindings = new Map(), handlers = [], exports = new Map()
    const clients = new Set(['api'])
    modules.set(src.fileName,{handlers,exports})
    const at = n => file+':'+(src.getLineAndCharacterOfPosition(n.getStart()).line+1)
    function dependency(expr) {
      if (!expr) return
      if (ts.isIdentifier(expr)) return bindings.get(expr.text)
      if (ts.isPropertyAccessExpression(expr)) {
        const dep = dependency(expr.expression)
        if (dep) return {...dep, key:expr.name.text}
      }
      if (ts.isCallExpression(expr) && expr.expression.getText()==='require')
        return {spec:str(expr.arguments[0]),key:'default'}
    }
    for (const s of src.statements) {
      if (ts.isImportDeclaration(s)) {
        const spec = str(s.moduleSpecifier), clause = s.importClause
        if (clause?.name) bindings.set(clause.name.text,{spec,key:'default'})
        for (const e of clause?.namedBindings?.elements || []) {
          const key = (e.propertyName || e.name).text
          if (key === 'api') clients.add(e.name.text)
          bindings.set(e.name.text,{spec,key})
        }
      }
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) {
        const dep = dependency(d.initializer)
        if (dep) bindings.set(d.name.getText(),dep)
      }
      if (ts.isExportAssignment(s)) exports.set('default',s.expression.getText())
      if (!ts.isExpressionStatement(s) || !ts.isBinaryExpression(s.expression)) continue
      const {left,right} = s.expression
      if (left.getText() === 'module.exports') {
        if (ts.isIdentifier(right)) exports.set('default',right.text)
        if (ts.isObjectLiteralExpression(right)) for (const prop of right.properties)
          if (prop.name) exports.set(prop.name.getText(),(prop.initializer || prop.name).getText())
      }
    }
    walk(src,n => {
      if (!ts.isCallExpression(n)) return
      if (ts.isIdentifier(n.expression) && /^(register|mount)/.test(n.expression.text)) {
        const fn = checker.getResolvedSignature(n)?.declaration
        if (fn?.parameters?.length && n.arguments.length) {
          const param = checker.getSymbolAtLocation(fn.parameters[0].name)
          if (param) {
            if (!registrations.has(param)) registrations.set(param,[])
            registrations.get(param).push({handlers,owner:n.arguments[0].getText()})
          }
        }
      }
      if (!ts.isPropertyAccessExpression(n.expression)) return
      const owner = n.expression.expression.getText(), action = n.expression.name.text
      const args = n.arguments
      if (clients.has(owner)) {
        const explicit = action === 'request'
        const method = (explicit ? str(args[0]) : action === 'del' ? 'delete' : action)?.toUpperCase()
        if (!explicit && !verbs.has(method)) return
        const variants = new Set(paths(args[explicit ? 1 : 0]).map(x =>
          normalize(x).split('/').map(part=>part === '\0' ? ':param' : part).join('/')))
        for (const target of variants) {
          if (!verbs.has(method) || !target.startsWith('/') || target.includes('\0')) {
            skipped.push(at(n))
            continue
          }
          requests.push({method,url:join(base,target),at:at(n)})
        }
        return
      }
      const url = str(args[0])
      if (!url?.startsWith('/')) return
      if (owner === 'app' && action === 'use') {
        const dep = dependency(args.at(-1))
        if (dep?.spec?.startsWith('.')) mounts.push({...dep,prefix:url,src:src.fileName,at:at(n)})
      }
      const method = action.toUpperCase()
      if (!verbs.has(method)) return
      const symbol = checker.getSymbolAtLocation(n.expression.expression)
      const route = {owner,method,url:normalize(url),at:at(n),symbol}
      if (owner === 'app') routes.push(route)
      else handlers.push(route)
    })
  }
  for (const mod of modules.values()) for (const h of [...mod.handlers]) {
    for (const reg of registrations.get(h.symbol) || []) reg.handlers.push({...h,owner:reg.owner,symbol:null})
  }
  for (const m of mounts) {
    const stem = path.resolve(path.dirname(m.src),m.spec).replaceAll('\\','/')
    const mod = ['', '.js','.ts','.cjs','.mjs','/index.js','/index.ts'].map(s=>modules.get(stem+s)).find(Boolean)
    const owner = mod?.exports.get(m.key) || (m.key !== 'default' ? m.key : null)
    const entries = mod?.handlers.filter(h=>h.owner===owner) || []
    if (!entries.length) skipped.push(m.at)
    for (const h of entries) routes.push({...h,url:join(m.prefix,h.url)})
  }
  const findings = []
  let matched = 0
  for (const req of requests) {
    const parts = req.url.split('/')
    const exact = routes.filter(r => r.url === req.url)
    const same = exact.length ? exact : routes.filter(r => {
      const seg = r.url.split('/')
      return seg.length === parts.length && seg.every((s,i) => s===parts[i] || /^:\w+$/.test(s) ||
        (/^:\w+\(\\d\+\)$/.test(s) && (parts[i] === ':param' || /^\d+$/.test(parts[i]))))
    })
    const ok = same.filter(r=>r.method===req.method)
    req.targets = ok.map(r=>r.at)
    if (ok.length) { matched++; continue }
    const detail = same.length ? '方法不同，服务端 '+same.map(r=>r.method+' '+r.at).join(', ') : '未找到静态路径'
    findings.push(req.method+' '+req.url+' '+req.at+' · '+detail)
  }
  return {requests, routes, matched, findings, skipped}
}
module.exports = { contracts }
