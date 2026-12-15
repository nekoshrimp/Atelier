import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

interface OpenSourceFileEntry {
  path: string
  url: string
  size: number
}

const GITHUB_REPO_URL = 'https://github.com/nekoshrimp/Atelier'

const PUBLIC_ROOT_FILES = [
  'README.md',
  'LICENSE',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'wrangler.toml',
]

const PUBLIC_SOURCE_DIRS = ['src', 'docs']

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function renderDirIndexHtml(
  dirRel: string,
  childDirs: string[],
  childFiles: { name: string; size: number }[],
): string {
  const cleanRel = dirRel.replace(/^\/+|\/+$/g, '')
  const heading = `/${cleanRel}/`
  const parts = cleanRel.split('/').filter(Boolean)
  const parentHref = parts.length <= 1 ? '/tree.html' : `/${parts.slice(0, -1).join('/')}/`
  const rows: string[] = [
    `<li><a class="dir" href="${escapeHtml(parentHref)}">../</a><span class="meta">parent</span></li>`,
  ]
  for (const d of childDirs.slice().sort()) {
    const href = `/${cleanRel}/${d}/`
    rows.push(
      `<li><a class="dir" href="${escapeHtml(href)}">${escapeHtml(d)}/</a><span class="meta">dir</span></li>`,
    )
  }
  for (const f of childFiles.slice().sort((a, b) => a.name.localeCompare(b.name))) {
    const href = `/${cleanRel}/${f.name}`
    rows.push(
      `<li><a class="file" href="${escapeHtml(href)}">${escapeHtml(f.name)}</a><span class="meta">${formatByteSize(f.size)}</span></li>`,
    )
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Index of ${escapeHtml(heading)} · Atelier Source</title>
<style>
:root{color-scheme:light dark;--bg:#faf8f4;--fg:#1f1d1a;--muted:#756e65;--line:rgba(32,29,26,.1);--hover:rgba(32,29,26,.05);--accent:#b8643b}
@media(prefers-color-scheme:dark){:root{--bg:#0e0e11;--fg:#f4f4f5;--muted:#8f8f99;--line:rgba(255,255,255,.09);--hover:rgba(255,255,255,.06);--accent:#93c5fd}}
body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
main{max-width:920px;margin:0 auto}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:baseline;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid var(--line)}
h1{margin:0;font-size:16px;font-weight:600}
nav{display:flex;gap:12px;font-size:12px}
nav a{color:var(--muted);text-decoration:none}
nav a:hover{color:var(--fg);text-decoration:underline}
ul{list-style:none;margin:12px 0 0;padding:0}
li{display:flex;justify-content:space-between;gap:16px;padding:6px 10px;border-radius:8px}
li:hover{background:var(--hover)}
a.dir{color:var(--accent);font-weight:600;text-decoration:none}
a.file{color:var(--fg);text-decoration:none}
a:hover{text-decoration:underline}
.meta{color:var(--muted);font-size:12px;white-space:nowrap}
</style>
</head>
<body>
<main>
<header>
<h1>Index of ${escapeHtml(heading)}</h1>
<nav>
<a href="/">App</a>
<a href="/tree.html">Full Tree</a>
<a href="/tree.json">tree.json</a>
<a href="/tree.txt">tree.txt</a>
<a href="${GITHUB_REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
</nav>
</header>
<ul>
${rows.join('\n')}
</ul>
</main>
</body>
</html>
`
}

function renderRootTreeHtml(files: OpenSourceFileEntry[], generatedAt: string): string {
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
  const items = files
    .map(
      (f) =>
        `<li data-p="${escapeHtml(f.path.toLowerCase())}"><a href="${escapeHtml(f.url)}">${escapeHtml(f.path)}</a><span class="meta">${formatByteSize(f.size)}</span></li>`,
    )
    .join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Atelier · Open Source File Tree</title>
<style>
:root{color-scheme:light dark;--bg:#faf8f4;--fg:#1f1d1a;--muted:#756e65;--line:rgba(32,29,26,.12);--hover:rgba(32,29,26,.05);--card:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e0e11;--fg:#f4f4f5;--muted:#8f8f99;--line:rgba(255,255,255,.1);--hover:rgba(255,255,255,.06);--card:#16161b}}
body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font:13.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
main{max-width:980px;margin:0 auto}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:baseline;justify-content:space-between;padding-bottom:14px;border-bottom:1px solid var(--line)}
h1{margin:0;font-size:17px}
.sub{color:var(--muted);font-size:12px;margin-top:4px}
nav{display:flex;flex-wrap:wrap;gap:12px;font-size:12px}
nav a{color:var(--muted);text-decoration:none}
nav a:hover{color:var(--fg);text-decoration:underline}
input{width:100%;box-sizing:border-box;margin:14px 0;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;outline:none}
ul{list-style:none;margin:0;padding:0}
li{display:flex;justify-content:space-between;gap:16px;padding:5px 10px;border-radius:7px}
li:hover{background:var(--hover)}
a{color:var(--fg);text-decoration:none;word-break:break-all}
a:hover{text-decoration:underline}
.meta{color:var(--muted);font-size:12px;white-space:nowrap}
</style>
</head>
<body>
<main>
<header>
<div>
<h1>Atelier · Open Source Tree</h1>
<div class="sub">${files.length} files · ${formatByteSize(totalBytes)} · Source Maps enabled · ${escapeHtml(generatedAt)}</div>
</div>
<nav>
<a href="/">App</a>
<a href="/src/">/src/</a>
<a href="/docs/">/docs/</a>
<a href="/tree.json">tree.json</a>
<a href="/tree.txt">tree.txt</a>
<a href="${GITHUB_REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
</nav>
</header>
<input id="q" type="search" placeholder="Filter file path (e.g. protocols/families, Lightbox, minimax)..." autocomplete="off" />
<ul id="list">
${items}
</ul>
</main>
<script>
const q=document.getElementById('q'),rows=[...document.querySelectorAll('#list li')];
q.addEventListener('input',()=>{const s=q.value.trim().toLowerCase();for(const li of rows){li.style.display=!s||li.dataset.p.includes(s)?'':'none'}});
</script>
</body>
</html>
`
}

function openSourceTreePlugin(): Plugin {
  let rootDir = process.cwd()
  let outDir = 'dist'
  let isBuild = false

  return {
    name: 'atelier-open-source-tree',
    configResolved(config) {
      rootDir = config.root
      outDir = config.build.outDir || 'dist'
      isBuild = config.command === 'build'
    },
    closeBundle() {
      if (!isBuild) return
      const absOut = path.resolve(rootDir, outDir)
      if (!fs.existsSync(absOut)) return

      const collected: OpenSourceFileEntry[] = []

      const copyDirAndIndex = (relDir: string) => {
        const srcAbs = path.join(rootDir, relDir)
        if (!fs.existsSync(srcAbs)) return
        const destAbs = path.join(absOut, relDir)
        fs.mkdirSync(destAbs, { recursive: true })

        const entries = fs.readdirSync(srcAbs, { withFileTypes: true })
        const childDirs: string[] = []
        const childFiles: { name: string; size: number }[] = []

        for (const ent of entries) {
          if (ent.name.startsWith('.')) continue
          const childRel = `${relDir}/${ent.name}`.replace(/\\/g, '/')
          const childSrc = path.join(srcAbs, ent.name)
          const childDest = path.join(destAbs, ent.name)
          if (ent.isDirectory()) {
            childDirs.push(ent.name)
            copyDirAndIndex(childRel)
          } else if (ent.isFile()) {
            fs.copyFileSync(childSrc, childDest)
            const stat = fs.statSync(childSrc)
            childFiles.push({ name: ent.name, size: stat.size })
            collected.push({
              path: childRel,
              url: `/${childRel}`,
              size: stat.size,
            })
          }
        }

        fs.writeFileSync(
          path.join(destAbs, 'index.html'),
          renderDirIndexHtml(relDir, childDirs, childFiles),
          'utf8',
        )
      }

      for (const fileName of PUBLIC_ROOT_FILES) {
        const srcAbs = path.join(rootDir, fileName)
        if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isFile()) continue
        fs.copyFileSync(srcAbs, path.join(absOut, fileName))
        const stat = fs.statSync(srcAbs)
        collected.push({
          path: fileName,
          url: `/${fileName}`,
          size: stat.size,
        })
      }

      for (const dirName of PUBLIC_SOURCE_DIRS) {
        copyDirAndIndex(dirName)
      }

      collected.sort((a, b) => a.path.localeCompare(b.path))
      const generatedAt = new Date().toISOString()

      const manifest = {
        name: 'atelier',
        repository: GITHUB_REPO_URL,
        openSource: true,
        sourceMaps: true,
        generatedAt,
        count: collected.length,
        directories: PUBLIC_SOURCE_DIRS.map((d) => `/${d}/`),
        files: collected,
      }
      const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`
      fs.writeFileSync(path.join(absOut, 'tree.json'), manifestJson, 'utf8')
      const srcDirOut = path.join(absOut, 'src')
      if (fs.existsSync(srcDirOut)) {
        const srcFiles = collected.filter((f) => f.path.startsWith('src/'))
        fs.writeFileSync(
          path.join(srcDirOut, 'tree.json'),
          `${JSON.stringify({ ...manifest, count: srcFiles.length, files: srcFiles }, null, 2)}\n`,
          'utf8',
        )
      }

      const treeTxt = [
        `# Atelier Open Source File Tree (${collected.length} files)`,
        `# Repository: ${GITHUB_REPO_URL}`,
        `# Generated: ${generatedAt}`,
        `# Browse: /tree.html | /src/ | /docs/ | /tree.json`,
        '',
        ...collected.map((f) => `${f.url}  (${formatByteSize(f.size)})`),
        '',
      ].join('\n')
      fs.writeFileSync(path.join(absOut, 'tree.txt'), treeTxt, 'utf8')
      fs.writeFileSync(path.join(absOut, 'tree.html'), renderRootTreeHtml(collected, generatedAt), 'utf8')
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), openSourceTreePlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'icons'
            if (id.includes('jszip')) return 'zip'
            return 'vendor'
          }
          // 同步首屏保留轻量协议 Schema 与传输基座，动态 import() 的渠道/家族执行器由 Rollup 自然拆分为独立按需异步 chunk
          const norm = id.replace(/\\/g, '/')
          if (
            norm.includes('/src/protocols/registry.ts') ||
            norm.includes('/src/protocols/shared.ts') ||
            norm.includes('/src/protocols/endpoints.ts') ||
            norm.includes('/src/protocols/types.ts') ||
            norm.includes('/src/protocols/gptImage.ts') ||
            norm.includes('/src/protocols/http.ts') ||
            norm.includes('/src/protocols/families/standalone/') ||
            /\/src\/protocols\/families\/[^/]+\/(?:specs[^/]*|helpers|index)\.ts$/.test(norm)
          ) {
            return 'protocols-schemas'
          }
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
