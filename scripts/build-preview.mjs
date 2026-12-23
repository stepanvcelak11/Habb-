// Statická ukázka (demo režim bez serveru) do dist-preview/: npm run preview:html
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const out = 'dist-preview';
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
await build({
  stdin: { contents: `import { createRoot } from 'react-dom/client'; import { App } from './src/components/App'; createRoot(document.getElementById('app')).render(<App />);`, resolveDir: process.cwd(), loader: 'tsx' },
  bundle: true, minify: true, format: 'esm', splitting: true, outdir: out, entryNames: 'app', chunkNames: 'chunk-[hash]', target: 'es2022', jsx: 'automatic', tsconfig: 'tsconfig.json',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_STATIC_PREVIEW': '"1"', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '""',
    'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '""', 'process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY': '""' },
});
execFileSync('npx', ['@tailwindcss/cli', '-i', 'src/app/globals.css', '-o', `${out}/tw.css`], { stdio: 'inherit' });
// Tailwind neumí přepsat cesty k písmům, proto se @font-face vyjme a esbuild ho přibalí z balíčku.
const css = readFileSync(`${out}/tw.css`, 'utf8').replace(/@font-face\s*{[^}]*}/g, '');
await build({ stdin: { contents: `@import '@fontsource-variable/onest';\n${css}`, resolveDir: process.cwd(), loader: 'css' }, bundle: true, minify: true, target: 'safari16.4', outfile: `${out}/app.css`, loader: { '.woff2': 'file' }, assetNames: '[name]' });
rmSync(`${out}/tw.css`);
writeFileSync(`${out}/index.html`, `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<title>Habb ukázka</title>
<meta name="claude:search" content="Habb je ukázka mobilní aplikace na sdílené návyky pro dva. Odškrtávají se v ní denní a týdenní návyky, zadává freeze, sledují společné výzvy a statistiky a píše chat. Tmavě zelené záhlaví s dvěma překrývajícími se kruhy. Data jsou vymyšlená. Habit tracker podobný HabitShare.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="app.css">
<style>#app{height:100%}</style>
<script>if(!document.documentElement.dataset.theme)document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'</script>
</head>
<body>
<div id="app"></div>
<script type="module" src="app.js"></script>
</body>
</html>
`);
