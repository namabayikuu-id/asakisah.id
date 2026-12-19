import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { basename, extname, join, parse } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const host = '127.0.0.1';
const port = 5680;
const projectDir = 'C:\\project\\test';
const inboxDir = 'C:\\Users\\Samuel\\Downloads\\template\\unready';
const readyDir = 'C:\\Users\\Samuel\\Downloads\\template\\ready';
const templatesDir = join(projectDir, 'frontend', 'templates');
const appPath = join(projectDir, 'frontend', 'app.js');
const seedPath = join(projectDir, 'backend', 'src', 'db.js');
const codexExecutable = 'C:\\Users\\Samuel\\.vscode\\extensions\\openai.chatgpt-26.51111.21308-win32-x64\\bin\\windows-x86_64\\codex.exe';
const maxAttempts = 3;

let activeRun = null;
const runs = new Map();

function send(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function appendLog(run, text) {
  run.output = `${run.output}${text}\n`.slice(-16000);
}

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function savedTemplates() {
  if (!existsSync(inboxDir)) return [];
  const htmlFiles = readdirSync(inboxDir)
    .map((name) => join(inboxDir, name))
    .filter((path) => extname(path).toLowerCase() === '.html' && statSync(path).isFile())
    .sort((left, right) => statSync(left).mtimeMs - statSync(right).mtimeMs);
  return htmlFiles.map((htmlPath) => {
    const html = readFileSync(htmlPath, 'utf8');
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]*>/g, '').trim();
    const displayName = (title || parse(htmlPath).name).replace(/^wedding\s*-\s*/i, '').trim();
    const slug = slugify(displayName);
    const stem = parse(htmlPath).name;
    const assetPath = join(inboxDir, `${stem}_files`);
    return { htmlPath, assetPath: existsSync(assetPath) && statSync(assetPath).isDirectory() ? assetPath : null, displayName, slug };
  });
}

function localReferencesExist(indexPath) {
  const index = readFileSync(indexPath, 'utf8');
  const folder = parse(indexPath).dir;
  const references = [...index.matchAll(/(?:src|href)=["']\.\/([^"'#?]+)["']/g)].map((match) => match[1]);
  return references.filter((reference) => !existsSync(join(folder, reference)));
}

function validateTemplate(slug) {
  const templateDir = join(templatesDir, slug);
  const indexPath = join(templateDir, 'index.html');
  const editorPath = join(templateDir, 'editor.js');
  const editorCssPath = join(templateDir, 'editor.css');
  const errors = [];
  if (!existsSync(indexPath)) errors.push('index.html belum dibuat.');
  if (!existsSync(editorPath)) errors.push('editor.js belum dibuat.');
  if (!existsSync(editorCssPath)) errors.push('editor.css belum dibuat.');
  if (errors.length) return { passed: false, errors };

  const index = readFileSync(indexPath, 'utf8');
  const editor = readFileSync(editorPath, 'utf8');
  const app = readFileSync(appPath, 'utf8');
  const seed = readFileSync(seedPath, 'utf8');
  if (!index.includes('editor.js') || !index.includes('editor.css')) errors.push('Halaman belum memuat bundle editor.');
  if (!editor.includes("querySelectorAll('.editable, .image-editable img')")) errors.push('Editor tidak mengenali teks dan gambar template.');
  if (!editor.includes("contentEditable = 'true'")) errors.push('Teks belum diaktifkan untuk diedit langsung.');
  if (!editor.includes('location.href = location.pathname')) errors.push('Tombol preview belum kembali ke mode preview.');
  if (editor.includes('event.preventDefault(); event.stopPropagation(); select(element);')) errors.push('Klik teks masih diblokir oleh editor.');
  if (!app.includes(`'${slug}': '${slug}'`)) errors.push('Template belum didaftarkan sebagai kartu Preview/Edit.');
  if (!seed.includes(`'${slug}'`)) errors.push('Seed template belum terdaftar di backend.');
  const syntax = spawnSync(process.execPath, ['--check', editorPath], { encoding: 'utf8' });
  if (syntax.status !== 0) errors.push(`Syntax editor tidak valid: ${syntax.stderr.trim() || 'node --check gagal.'}`);
  const missingAssets = localReferencesExist(indexPath);
  if (missingAssets.length) errors.push(`Referensi aset lokal hilang: ${missingAssets.slice(0, 4).join(', ')}${missingAssets.length > 4 ? '…' : ''}`);
  return { passed: errors.length === 0, errors, checkedAt: new Date().toISOString() };
}

function archiveSource(run) {
  const { source } = run;
  mkdirSync(readyDir, { recursive: true });
  let target = join(readyDir, source.slug);
  if (existsSync(target)) target = join(readyDir, `${source.slug}-${Date.now()}`);
  mkdirSync(target, { recursive: true });
  renameSync(source.htmlPath, join(target, basename(source.htmlPath)));
  if (source.assetPath && existsSync(source.assetPath)) renameSync(source.assetPath, join(target, basename(source.assetPath)));
  run.archivedTo = target;
  appendLog(run, `[archive] Source HTML dan aset dipindahkan ke ${target}`);
}

function finish(run, status, error) {
  run.status = status;
  run.error = error;
  run.finishedAt = new Date().toISOString();
  activeRun = null;
}

function compactEvent(run, rawLine) {
  try {
    const event = JSON.parse(rawLine);
    const item = event.item;
    if (item?.type === 'agent_message') return appendLog(run, `[codex] ${item.text}`);
    if (item?.type === 'command_execution') return appendLog(run, `[command ${item.status}] ${item.command?.slice(0, 280) || ''}`);
    if (event.type === 'turn.completed') return appendLog(run, `[codex] Turn completed.`);
    if (event.type === 'error') return appendLog(run, `[codex error] ${event.message || rawLine}`);
  } catch { /* A non-JSON line is still useful as a short diagnostic. */ }
  if (rawLine.trim()) appendLog(run, rawLine.slice(0, 500));
}

function promptFor(run, repairs = []) {
  const source = run.source;
  const common = [
    `Use the saved page ${source.htmlPath} and its companion asset folder ${source.assetPath || '(missing)'}.`,
    `The required slug is ${source.slug}; preserve the original visual design while placing the result in frontend\\templates\\${source.slug}.`,
    'The template must be registered as published in backend\\src\\db.js and in frontend\\app.js so Template Management has direct Preview and Edit links.',
    'Edit mode must let every .editable element receive focus and be typed into directly. It must not prevent the text click default action.',
    'Preview must stay non-editable. Gallery preview must not open while in edit mode, but gallery images must remain replaceable.',
    'Reuse the established template editor conventions for saving, reset, text styling, image replacement, and local asset paths.',
    'Do not change existing templates. Verify JavaScript syntax and local asset references before reporting completion.',
  ];
  if (!repairs.length) return `Import this saved wedding page as a new ready-to-use invitation template. ${common.join(' ')}`;
  return `Repair the incomplete ${source.slug} template in this project. ${common.join(' ')} These automatic checks failed: ${repairs.join(' ')}`;
}

function runAttempt(run, repairs = []) {
  run.attempts += 1;
  run.status = 'running';
  appendLog(run, `[attempt ${run.attempts}/${maxAttempts}] ${repairs.length ? 'Memperbaiki pemeriksaan yang gagal.' : 'Memulai import dan konfigurasi.'}`);
  const args = ['exec', '--approve-for-me', '--json', '-C', projectDir, '--add-dir', inboxDir, '--skip-git-repo-check', promptFor(run, repairs)];
  const child = spawn(codexExecutable, args, { cwd: projectDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  run.pid = child.pid;
  let buffer = '';
  const receive = (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    lines.forEach((line) => compactEvent(run, line));
  };
  child.stdout.on('data', receive);
  child.stderr.on('data', receive);
  child.on('error', (error) => finish(run, 'failed', error.message));
  child.on('close', (code) => {
    if (run.status === 'failed' && run.error) return;
    if (buffer) compactEvent(run, buffer);
    run.exitCode = code;
    if (code !== 0) appendLog(run, `[codex] Berhenti dengan exit code ${code}.`);
    run.validation = validateTemplate(run.source.slug);
    if (run.validation.passed) {
      try {
        archiveSource(run);
        appendLog(run, '[validation] LULUS: editor, preview, seed, mapping kartu, syntax, dan aset valid.');
        run.completed.push({ slug: run.source.slug, archivedTo: run.archivedTo, validation: run.validation });
        return setTimeout(() => processNext(run), 0);
      } catch (error) {
        return finish(run, 'failed', `Validasi lulus, tetapi arsip ke ready gagal: ${error.message}`);
      }
    }
    appendLog(run, `[validation] BELUM LULUS: ${run.validation.errors.join(' | ')}`);
    if (run.attempts < maxAttempts) return runAttempt(run, run.validation.errors);
    return finish(run, 'failed', `Belum lulus validasi setelah ${maxAttempts} percobaan.`);
  });
}

function processNext(run) {
  const source = run.queue.shift();
  if (!source) {
    appendLog(run, `[queue] Selesai: ${run.completed.length}/${run.total} template telah lulus validasi dan diarsipkan.`);
    return finish(run, 'completed');
  }
  run.source = source;
  run.attempts = 0;
  run.validation = null;
  run.archivedTo = null;
  run.exitCode = null;
  appendLog(run, `[queue] Memproses ${run.completed.length + 1}/${run.total}: ${source.displayName} (${source.slug}).`);
  const existing = existsSync(join(templatesDir, source.slug));
  if (existing) {
    run.validation = validateTemplate(source.slug);
    if (run.validation.passed) {
      try {
        archiveSource(run);
        run.completed.push({ slug: source.slug, archivedTo: run.archivedTo, validation: run.validation });
        appendLog(run, `[validation] ${source.slug} sudah lulus; sumber diarsipkan.`);
        return setTimeout(() => processNext(run), 0);
      } catch (error) {
        return finish(run, 'failed', `Arsip ${source.slug} ke ready gagal: ${error.message}`);
      }
    }
    appendLog(run, `[validation] ${source.slug} belum lulus: ${run.validation.errors.join(' | ')}`);
  }
  return runAttempt(run, existing ? run.validation.errors : []);
}

function startRun() {
  const queue = savedTemplates();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const run = { id, status: 'running', startedAt: new Date().toISOString(), source: null, queue, total: queue.length, completed: [], attempts: 0, maxAttempts, output: '', validation: null, archivedTo: null };
  runs.set(id, run);
  activeRun = id;
  processNext(run);
  return run;
}

function waitingRun(status, message) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const run = {
    id,
    status,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    attempts: 0,
    maxAttempts,
    output: `[runner] ${message}\n`,
    validation: null,
    archivedTo: null,
  };
  runs.set(id, run);
  return run;
}

createServer((request, response) => {
  const url = new URL(request.url, `http://${host}:${port}`);
  if (request.method === 'GET' && url.pathname === '/health') return send(response, 200, { status: 'ok', activeRun });
  if (request.method === 'GET' && url.pathname.startsWith('/runs/')) {
    const run = runs.get(url.pathname.slice('/runs/'.length));
    return run ? send(response, 200, run) : send(response, 404, { error: 'Run not found.' });
  }
  if (request.method !== 'POST' || url.pathname !== '/run') return send(response, 404, { error: 'Not found.' });
  if (activeRun) return send(response, 409, { error: 'An import is already running.', runId: activeRun });
  const sources = savedTemplates();
  if (!sources.length) {
    const run = waitingRun('waiting_for_saved_template', 'No saved HTML template was found in the unready folder.');
    return send(response, 200, { id: run.id, runId: run.id, status: run.status, statusUrl: `/runs/${run.id}` });
  }
  const missingAssets = sources.find((source) => !source.assetPath);
  if (missingAssets) {
    const run = waitingRun('waiting_for_assets', `The companion assets folder for ${basename(missingAssets.htmlPath)} is missing.`);
    return send(response, 200, { id: run.id, runId: run.id, status: run.status, statusUrl: `/runs/${run.id}` });
  }
  if (!existsSync(codexExecutable)) return send(response, 500, { error: 'Codex executable was not found.' });
  const run = startRun();
  return send(response, 202, { id: run.id, runId: run.id, status: run.status, statusUrl: `/runs/${run.id}` });
}).listen(port, host, () => {
  console.log(`Template intake runner listening on http://${host}:${port}`);
});
