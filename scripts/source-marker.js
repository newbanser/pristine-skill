// Shared marker syntax for `// SOURCE: name`; names may carry path segments such as src/utils/date.js.
const SOURCE_RE = /\/\/\s*SOURCE:\s*([A-Za-z_$][\w$./-]*)/
module.exports = { SOURCE_RE }
