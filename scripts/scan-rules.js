// Shared extraction patterns: full scan and end-of-turn cross-file review must agree.
const COMMENTED_CODE_RE = /^\s*(?:\/\/|#|\/\*|\*)\s*(?:(?:const|let|var|function|async\s+function|class)\b|def\s+|if\s*\(|for\s*\(|while\s*\(|return\s+|import\s+|export\s+|require\s*\(|=>)/
const DEF_RE = /^(?:export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Z_][A-Z0-9_]*)\s*=)|^module\.exports\.([A-Za-z_$][\w$]*)\s*=/
module.exports = { DEF_RE, COMMENTED_CODE_RE }
