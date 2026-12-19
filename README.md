# env-example-check

**Your `.env.example` is lying — this zero-dependency CLI scans your code against your example env file and catches the drift: variables used in code but never documented, documented but long unused, and real secrets hiding in the "example". Scored 0–100 with a plain-language verdict.**

**你的 `.env.example` 在撒谎——这个零依赖 CLI 把代码和示例 env 文件逐项对照，抓出三类漂移：代码里用了却没写进示例的变量、写进示例却早已没人用的变量、以及藏在"示例"里的真密钥。0–100 分打分，给一句人话结论。**

## Quick start / 快速上手

```bash
# No install needed if you have the repo cloned:
node bin/env-example-check.js path/to/your/project

# Or from anywhere, once published:
npx env-example-check .
```

```text
env-example-check — ./my-app
Code files scanned: 12; example file: .env.example; env vars used in code: 9
Score: 64/100 — DRIFTING
Findings: 5 (high 2, medium 1, low 2)

[EE-01][high] server.js:14 Variable is used in code but missing from the example env file … → document-it  (REDIS_URL)
[EE-03][high] .env.example:3 Value in the example env file looks like a real secret, not a placeholder … → rotate-and-scrub  (API_SECRET=[redacted])
```

Exit code: `0` when the score is at or above `--min-score` (default 70), `1` below it, `2` on usage errors — ready to drop into CI.

退出码：分数达到 `--min-score`（默认 70）时为 `0`，低于为 `1`，参数错误为 `2`——可以直接挂进 CI。

## What it checks / 检查规则

| Rule | Severity | What it catches |
|---|---|---|
| EE-01 | high | Variable used in code but missing from the example env file |
| EE-02 | low | Variable documented in the example but never used in code |
| EE-03 | high | Value in the example looks like a real secret, not a placeholder |
| EE-04 | medium | Same key defined more than once in the example file |
| EE-05 | high | A real `.env` exists but `.env` is not in `.gitignore` |
| EE-06 | high | Code reads env vars but the repo has no example env file at all |
| EE-07 | low | Key name is not `UPPER_SNAKE_CASE` |
| EE-08 | medium | Key exists in the real `.env` but not in the example (keys only — values never enter the report) |
| EE-09 | high | URL value in the example embeds credentials (`user:password@host`) |
| EE-10 | medium | Sensitive variable (`KEY`/`SECRET`/`TOKEN`/`PASSWORD`) has a hard-coded fallback in code |

Usage is detected in JavaScript / TypeScript (`process.env.X`, `import.meta.env.X`), Python (`os.getenv`, `os.environ`), Go (`os.Getenv`, `os.LookupEnv`), Rust (`env::var`), Java (`System.getenv`), PHP (`$_ENV`, `getenv`), Ruby (`ENV[...]`), shell and YAML (`${VAR}`).

用法识别覆盖 JavaScript / TypeScript、Python、Go、Rust、Java、PHP、Ruby、shell 与 YAML 中常见的环境变量读取写法。

## Safety promise / 安全承诺

Findings only ever contain key **names**, file names and line numbers. Secret **values are never printed** — not in the text report, not in `--json`. A test in the suite proves it.

检查结果里只有 key 的**名字**、文件名和行号，密钥的**值永远不会被打印**——文本报告和 `--json` 都不会。测试套件里有一条专门验证这一点。

## Options / 选项

```bash
node bin/env-example-check.js .                 # scan current directory
node bin/env-example-check.js . --json          # machine-readable output
node bin/env-example-check.js . --min-score=90  # stricter CI gate
```

## Verdicts / 结论分档

- `SYNCED` (90–100) — example file and code agree; copy, fill in, run.
- `MOSTLY SYNCED` (70–89) — small drift, fix when you touch the file anyway.
- `DRIFTING` (40–69) — new contributors will hit missing-variable errors.
- `OUT OF SYNC` (0–39) — the example file describes a different app than the code.

## Development / 开发

```bash
npm test   # 10 tests, node:test, zero dependencies
```

Examples live in `examples/healthy` (100/100 SYNCED) and `examples/broken` (0/100 OUT OF SYNC, 13 findings).

示例在 `examples/healthy`（100 分 SYNCED）和 `examples/broken`（0 分 OUT OF SYNC，13 条发现）。

## License

MIT
