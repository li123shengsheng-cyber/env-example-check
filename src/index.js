'use strict';
const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'vendor', '.venv', '__pycache__']);
const CODE_EXTS = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rb', '.php', '.sh', '.bash', '.java', '.rs', '.yml', '.yaml']);
const EXAMPLE_NAMES = ['.env.example', '.env.sample', '.env.template', '.env.dist'];
// Variables provided by the OS / runtime / CI platform itself — not project config.
const KNOWN_VARS = new Set(['PATH', 'HOME', 'CI', 'TERM', 'LANG', 'LC_ALL', 'USER', 'LOGNAME', 'PWD', 'OLDPWD', 'SHELL', 'HOSTNAME', 'NODE_ENV', 'TMPDIR', 'TEMP', 'TMP', 'DISPLAY', 'EDITOR', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'GITHUB_REF', 'RUNNER_OS', 'TZ', 'SHLVL', '_']);
const PLACEHOLDER = /^(|changeme|change-me|change_me|replace[-_ ]?me|your[-_ ].*|xxx+|\.\.\.|<.*>|\$\{.*\}|example|sample|dummy|test|todo|none|null|true|false|localhost|127\.0\.0\.1|0\.0\.0\.0|3000|8000|8080|5432|6379|27017|mysql|postgres(ql)?|redis|development|production|staging)$/i;

const RULES = {
  'EE-01': { severity: 'high',   action: 'document-it', en: 'Variable is used in code but missing from the example env file — the next person to clone the repo finds out at runtime', zh: '代码里用了这个变量，但示例 env 文件里没有——下一个克隆仓库的人只能在运行时才发现' },
  'EE-02': { severity: 'low',    action: 'remove-or-verify', en: 'Variable is documented in the example env file but never used in code — stale documentation that misleads setup', zh: '示例 env 文件里写了这个变量，但代码里从没用过——过期文档会误导配置' },
  'EE-03': { severity: 'high',   action: 'rotate-and-scrub', en: 'Value in the example env file looks like a real secret, not a placeholder — example files get copied, shared and committed', zh: '示例 env 文件里的值看起来像真密钥而不是占位符——示例文件会被复制、分享、提交，等于泄漏' },
  'EE-04': { severity: 'medium', action: 'dedupe-key', en: 'Key is defined more than once in the example env file — which value wins depends on the parser', zh: '同一个 key 在示例 env 文件里定义了多次——最终用哪个值取决于解析器，容易踩坑' },
  'EE-05': { severity: 'high',   action: 'gitignore-env', en: 'A real .env file exists but .env is not listed in .gitignore — one careless "git add ." away from leaking every secret', zh: '真实 .env 文件存在，但 .gitignore 里没写 .env——一次手滑的 git add . 就会把全部密钥提交上去' },
  'EE-06': { severity: 'high',   action: 'add-example-file', en: 'Code reads environment variables but the repo has no example env file at all (.env.example / .env.sample / .env.template / .env.dist)', zh: '代码在读环境变量，但仓库里根本没有示例 env 文件（.env.example / .env.sample / .env.template / .env.dist）' },
  'EE-07': { severity: 'low',    action: 'rename-upper-snake', en: 'Key name is not UPPER_SNAKE_CASE — the near-universal env convention; mixed forms get missed by tooling and greps', zh: 'key 名不是 UPPER_SNAKE_CASE——这是环境变量的通用约定，混写会被工具和 grep 漏掉' },
  'EE-08': { severity: 'medium', action: 'document-it', en: 'Key exists in the real .env but is missing from the example env file (key names compared only — values are never read into the report)', zh: '真实 .env 里有这个 key，但示例 env 文件里没有（只比对 key 名，报告里绝不出现任何值）' },
  'EE-09': { severity: 'high',   action: 'strip-credentials', en: 'URL value in the example env file embeds credentials (user:password@host) — that password is real until proven otherwise', zh: '示例 env 文件里的 URL 值内嵌了账号密码（user:password@host）——在证明它是假的之前，都按真密码对待' },
  'EE-10': { severity: 'medium', action: 'remove-fallback', en: 'Sensitive variable (KEY / SECRET / TOKEN / PASSWORD) has a hard-coded fallback value in code — the fallback becomes a shared, committed credential', zh: '敏感变量（KEY / SECRET / TOKEN / PASSWORD）在代码里写死了兜底值——这个兜底值就成了全员共用、已提交的凭证' },
};
const DEDUCT = { high: 12, medium: 6, low: 3 };

function collectFiles(root) {
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name)); }
      else if (e.isFile() && CODE_EXTS.has(path.extname(e.name))) out.push(path.join(dir, e.name));
    }
  })(root);
  return out.sort();
}

function parseEnvFile(file) {
  const entries = []; // {key, value, line}
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) return;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    entries.push({ key: m[1], value, line: i + 1 });
  });
  return entries;
}

const USAGE_PATTERNS = [
  /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
  /process\.env\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\]/g,
  /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
  /os\.getenv\(['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g,
  /os\.environ(?:\.get)?\(?\[?['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g,
  /os\.Getenv\(["`]([A-Za-z_][A-Za-z0-9_]*)["`]/g,
  /os\.LookupEnv\(["`]([A-Za-z_][A-Za-z0-9_]*)["`]/g,
  /env::var\(["`]([A-Za-z_][A-Za-z0-9_]*)["`]\)/g,
  /System\.getenv\(["`]([A-Za-z_][A-Za-z0-9_]*)["`]\)/g,
  /\$_ENV\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\]/g,
  /getenv\(['"]([A-Za-z_][A-Za-z0-9_]*)['"]\)/g,
  /ENV\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\]/g,
  /\$\{([A-Z][A-Z0-9_]{2,})(?::[-?][^}]*)?\}/g,
];

function scanCodeFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const used = new Map(); // name -> first line
  const fallbacks = []; // {name, line}
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const re of USAGE_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        const name = m[1];
        if (!used.has(name)) used.set(name, i + 1);
      }
    }
    const fb = line.match(/(?:process\.env|os\.getenv|os\.environ\.get|getenv)\s*(?:\.\s*|\[['"])([A-Za-z_][A-Za-z0-9_]*)(?:['"]\])?\s*(?:\|\||,|\?\?)\s*['"]([^'"]{8,})['"]/);
    if (fb && /KEY|SECRET|TOKEN|PASSWORD|PASSWD/i.test(fb[1]) && !PLACEHOLDER.test(fb[2].trim())) {
      fallbacks.push({ name: fb[1], line: i + 1 });
    }
  });
  return { used, fallbacks };
}

function looksLikeRealSecret(key, value) {
  const v = value.trim();
  if (!v || PLACEHOLDER.test(v)) return false;
  if (/^(sk-(live|prod)|sk_live_|pk_live_|ghp_[A-Za-z0-9]{20,}|github_pat_|AKIA[0-9A-Z]{16}|xox[baprs]-|-----BEGIN|eyJ[A-Za-z0-9_-]{10,}\.)/.test(v)) return true;
  const sensitiveName = /KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL/i.test(key);
  if (sensitiveName && v.length >= 16 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v)) return true;
  if (v.length >= 32 && /^[A-Za-z0-9_\-+/=]+$/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v)) return true;
  return false;
}

function verdictFor(score) {
  if (score >= 90) return 'SYNCED';
  if (score >= 70) return 'MOSTLY SYNCED';
  if (score >= 40) return 'DRIFTING';
  return 'OUT OF SYNC';
}

function scan(target) {
  const root = path.resolve(target);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('directory not found: ' + target);
  const findings = [];
  const add = (rule, file, line, evidence) => findings.push({ rule, severity: RULES[rule].severity, action: RULES[rule].action, message: RULES[rule].en, messageZh: RULES[rule].zh, file, line, evidence: String(evidence || '').trim().slice(0, 120) });

  // Gather usage from code.
  const used = new Map(); // name -> {file, line}
  const files = collectFiles(root);
  for (const f of files) {
    const r = scanCodeFile(f);
    for (const [name, line] of r.used) if (!used.has(name)) used.set(name, { file: f, line });
    for (const fb of r.fallbacks) add('EE-10', f, fb.line, fb.name + ' has a hard-coded fallback');
  }

  // Example env file.
  const exampleName = EXAMPLE_NAMES.find(n => fs.existsSync(path.join(root, n)));
  const exampleFile = exampleName ? path.join(root, exampleName) : null;
  const documented = new Map();
  if (!exampleFile) {
    const projectVars = [...used.keys()].filter(k => !KNOWN_VARS.has(k));
    if (projectVars.length) add('EE-06', root, 1, projectVars.length + ' env var(s) used in code, no example file');
  } else {
    const entries = parseEnvFile(exampleFile);
    const seenAt = new Map();
    for (const e of entries) {
      if (seenAt.has(e.key)) add('EE-04', exampleFile, e.line, e.key + ' (first defined on line ' + seenAt.get(e.key) + ')');
      else seenAt.set(e.key, e.line);
      if (!documented.has(e.key)) documented.set(e.key, e);
      if (!/^[A-Z_][A-Z0-9_]*$/.test(e.key)) add('EE-07', exampleFile, e.line, e.key);
      if (/^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+:[^/@\s]+@/i.test(e.value)) add('EE-09', exampleFile, e.line, e.key + '=[url with embedded credentials]');
      else if (looksLikeRealSecret(e.key, e.value)) add('EE-03', exampleFile, e.line, e.key + '=[redacted]');
    }
    for (const [name, at] of used) {
      if (KNOWN_VARS.has(name)) continue;
      if (!documented.has(name)) add('EE-01', at.file, at.line, name);
    }
    for (const [key, e] of documented) {
      if (!used.has(key)) add('EE-02', exampleFile, e.line, key);
    }
  }

  // Real .env: keys only, values never enter the report.
  const realEnv = path.join(root, '.env');
  if (fs.existsSync(realEnv)) {
    const gitignore = path.join(root, '.gitignore');
    const ignored = fs.existsSync(gitignore) && /(^|\n)\s*\.env\s*($|\n|\/|\*)/.test(fs.readFileSync(gitignore, 'utf8'));
    if (!ignored) add('EE-05', realEnv, 1, '.env exists, .gitignore does not list .env');
    if (exampleFile) {
      for (const e of parseEnvFile(realEnv)) {
        if (!documented.has(e.key)) add('EE-08', realEnv, e.line, e.key);
      }
    }
  }

  let score = 100;
  for (const f of findings) score -= DEDUCT[f.severity];
  score = Math.max(0, score);
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  return { target: root, files: files.length, exampleFile: exampleName || null, usedVars: [...used.keys()].filter(k => !KNOWN_VARS.has(k)).sort(), findings, counts, score, verdict: verdictFor(score) };
}

function formatReport(r) {
  const out = [];
  out.push(`env-example-check — ${r.target}`);
  out.push(`Code files scanned: ${r.files}; example file: ${r.exampleFile || '(none)'}; env vars used in code: ${r.usedVars.length}`);
  out.push(`Score: ${r.score}/100 — ${r.verdict}`);
  out.push(`Findings: ${r.findings.length} (high ${r.counts.high}, medium ${r.counts.medium}, low ${r.counts.low})`);
  if (!r.findings.length) { out.push('Example env file and code are in sync. New contributors can copy, fill in, and run.'); return out.join('\n'); }
  out.push('');
  for (const f of r.findings) out.push(`[${f.rule}][${f.severity}] ${path.basename(f.file)}:${f.line} ${f.message}  → ${f.action}  (${f.evidence})`);
  return out.join('\n');
}

module.exports = { scan, scanCodeFile, parseEnvFile, looksLikeRealSecret, formatReport, verdictFor, RULES };
