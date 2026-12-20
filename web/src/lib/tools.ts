// Agent tools. Schemas are deliberately terse — every byte here is sent on every step.
import { diffLines } from './diff';
import { checkPreview, runSandboxed } from './preview';
import type { Mode, Todo, ToolUI } from './types';
import { isBinary, normPath } from './util';
import { deletePath, files, movePath, mutateThread, writeFile } from './workspace';

const S = { type: 'string' };
const I = { type: 'integer' };
const B = { type: 'boolean' };
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
});

const ALL = [
  fn('list_files', 'List workspace files with sizes. Optional folder prefix.', { path: S }),
  fn('read_file', 'Read a file with line numbers. Use start_line/end_line for large files.', { path: S, start_line: I, end_line: I }, ['path']),
  fn('grep', 'Search file contents; returns path:line: text (max 60 hits).', { pattern: S, path: S, regex: B, case_sensitive: B }, ['pattern']),
  fn('write_file', 'Create a file or fully overwrite it. Prefer edit_file for existing files.', { path: S, content: S }, ['path', 'content']),
  fn(
    'edit_file',
    'Exact find→replace edits in one file, applied in order. Each find must match exactly once (unless all=true); include enough surrounding text to be unique.',
    { path: S, edits: { type: 'array', items: { type: 'object', properties: { find: S, replace: S, all: B }, required: ['find', 'replace'] } } },
    ['path', 'edits'],
  ),
  fn('delete_path', 'Delete a file or folder.', { path: S }, ['path']),
  fn('move_path', 'Rename or move a file or folder.', { from: S, to: S }, ['from', 'to']),
  fn('check_preview', 'Rebuild + reload the live preview; returns console output, runtime errors and visible text.', {}),
  fn('run_js', 'Run JavaScript in a sandboxed worker (no DOM, 5s limit). `return` a value to see it. For quick logic checks.', { code: S }, ['code']),
  fn('update_todos', 'Replace the task checklist shown to the user. Use for work with 3+ steps.', {
    todos: { type: 'array', items: { type: 'object', properties: { text: S, status: { type: 'string', enum: ['pending', 'in_progress', 'done'] } }, required: ['text', 'status'] } },
  }, ['todos']),
];

const READ_ONLY = new Set(['list_files', 'read_file', 'grep', 'check_preview', 'run_js']);

export function toolsFor(mode: Mode) {
  if (mode === 'agent') return ALL;
  return ALL.filter((t) => READ_ONLY.has(t.function.name) || (mode === 'plan' && t.function.name === 'update_todos'));
}

export interface ToolResult {
  content: string;
  ui: ToolUI;
}

const MAX_READ = 500;

function lineCount(s: string) {
  return s === '' ? 0 : s.split('\n').length;
}

export async function runTool(name: string, rawArgs: string, mode: Mode): Promise<ToolResult> {
  let args: any;
  try {
    args = rawArgs?.trim() ? JSON.parse(rawArgs) : {};
  } catch {
    return fail(name, 'Arguments were not valid JSON. Retry with valid JSON.', 'invalid arguments');
  }
  if (!toolsFor(mode).some((t) => t.function.name === name)) return fail(name, `Tool ${name} is not available in ${mode} mode.`, 'not allowed');
  try {
    switch (name) {
      case 'list_files':
        return listFiles(args.path);
      case 'read_file':
        return readFile(args.path, args.start_line, args.end_line);
      case 'grep':
        return grep(args);
      case 'write_file':
        return write(args.path, String(args.content ?? ''));
      case 'edit_file':
        return edit(args.path, args.edits);
      case 'delete_path': {
        const removed = deletePath(args.path);
        if (!removed.length) return fail(name, `Not found: ${args.path}`, args.path);
        return { content: `Deleted ${removed.length} file(s).`, ui: { title: 'Deleted', detail: normPath(args.path), ok: true } };
      }
      case 'move_path': {
        const moved = movePath(args.from, args.to);
        if (!moved.length) return fail(name, `Not found: ${args.from}`, args.from);
        return { content: `Moved ${moved.length} file(s).`, ui: { title: 'Moved', detail: `${normPath(args.from)} → ${normPath(args.to)}`, ok: true } };
      }
      case 'check_preview': {
        const r = await checkPreview();
        return { content: r.text, ui: { title: 'Checked preview', detail: r.errors ? `${r.errors} error${r.errors > 1 ? 's' : ''}` : 'no errors', ok: r.errors === 0, output: r.text } };
      }
      case 'run_js':
        return runJs(String(args.code || ''));
      case 'update_todos': {
        const todos: Todo[] = (args.todos || []).slice(0, 30).map((t: any) => ({ text: String(t.text).slice(0, 200), status: ['pending', 'in_progress', 'done'].includes(t.status) ? t.status : 'pending' }));
        mutateThread((t) => ({ ...t, todos }));
        const done = todos.filter((t) => t.status === 'done').length;
        return { content: 'Todos updated.', ui: { title: 'Updated plan', detail: `${done}/${todos.length} done`, ok: true } };
      }
    }
  } catch (e: any) {
    return fail(name, `Error: ${e?.message || e}`, 'failed');
  }
  return fail(name, `Unknown tool ${name}`, 'unknown');
}

function fail(name: string, content: string, detail: string): ToolResult {
  return { content, ui: { title: TITLES[name] || name, detail, ok: false, output: content } };
}

const TITLES: Record<string, string> = {
  list_files: 'Listed files', read_file: 'Read', grep: 'Searched', write_file: 'Wrote', edit_file: 'Edited',
  delete_path: 'Delete', move_path: 'Move', check_preview: 'Checked preview', run_js: 'Ran JS', update_todos: 'Updated plan',
};

function listFiles(prefix?: string) {
  const pre = prefix ? normPath(prefix) : '';
  const entries = Object.entries(files())
    .filter(([p]) => !pre || p === pre || p.startsWith(pre + '/'))
    .sort(([a], [b]) => a.localeCompare(b));
  const shown = entries.slice(0, 400).map(([p, c]) => `${p} (${isBinary(c) ? 'binary' : lineCount(c) + ' lines'})`);
  const more = entries.length > 400 ? `\n… ${entries.length - 400} more` : '';
  return {
    content: shown.length ? shown.join('\n') + more : pre ? `No files under ${pre}` : 'Workspace is empty.',
    ui: { title: 'Listed files', detail: `${entries.length} file${entries.length === 1 ? '' : 's'}${pre ? ' in ' + pre : ''}`, ok: true },
  };
}

function readFile(path: string, start?: number, end?: number): ToolResult {
  const p = normPath(path);
  const src = files()[p];
  if (src === undefined) {
    const similar = Object.keys(files()).filter((k) => k.endsWith('/' + p.split('/').pop()) || k.includes(p)).slice(0, 5);
    return fail('read_file', `File not found: ${p}${similar.length ? `. Did you mean: ${similar.join(', ')}?` : ''}`, p);
  }
  if (isBinary(src)) return { content: `${p} is a binary file (${Math.round(src.length * 0.75)} bytes).`, ui: { title: 'Read', detail: p, ok: true } };
  const lines = src.split('\n');
  const total = lines.length;
  let s = Math.max(1, Number(start) || 1);
  let e = Math.min(total, Number(end) || total);
  let note = '';
  if (total && s > total) return fail('read_file', `${p} has only ${total} lines; start_line ${s} is past the end.`, p);
  if (e - s + 1 > MAX_READ) {
    e = s + MAX_READ - 1;
    note = `\n[showing ${s}-${e} of ${total} lines — use start_line/end_line for more]`;
  }
  const w = String(e).length;
  const body = lines
    .slice(s - 1, e)
    .map((l, i) => `${String(s + i).padStart(w)}| ${l.length > 2000 ? l.slice(0, 2000) + ' …[truncated]' : l}`)
    .join('\n');
  return {
    content: (total === 0 ? '(empty file)' : body) + note,
    ui: { title: 'Read', detail: `${p}${s > 1 || e < total ? ` · ${s}–${e}` : ''} · ${total} lines`, ok: true },
  };
}

function grep({ pattern, path, regex, case_sensitive }: { pattern: string; path?: string; regex?: boolean; case_sensitive?: boolean }): ToolResult {
  if (!pattern) return fail('grep', 'pattern is required', 'no pattern');
  let re: RegExp;
  try {
    re = new RegExp(regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), case_sensitive ? '' : 'i');
  } catch (e: any) {
    return fail('grep', `Invalid regex: ${e.message}`, pattern);
  }
  const pre = path ? normPath(path) : '';
  const hits: string[] = [];
  let count = 0;
  for (const [p, c] of Object.entries(files()).sort(([a], [b]) => a.localeCompare(b))) {
    if (pre && p !== pre && !p.startsWith(pre + '/')) continue;
    if (isBinary(c)) continue;
    c.split('\n').forEach((line, i) => {
      if (re.test(line)) {
        count++;
        if (hits.length < 60) hits.push(`${p}:${i + 1}: ${line.trim().slice(0, 200)}`);
      }
    });
  }
  return {
    content: hits.length ? hits.join('\n') + (count > hits.length ? `\n… ${count - hits.length} more matches` : '') : 'No matches.',
    ui: { title: 'Searched', detail: `“${pattern.slice(0, 40)}” · ${count} match${count === 1 ? '' : 'es'}`, ok: true },
  };
}

function write(path: string, content: string): ToolResult {
  const p = normPath(path);
  if (!p) return fail('write_file', 'path is required', 'no path');
  const before = files()[p];
  writeFile(p, content, 'agent');
  const d = diffLines(before ?? '', content);
  return {
    content: `${before === undefined ? 'Created' : 'Wrote'} ${p} (${lineCount(content)} lines).`,
    ui: { title: before === undefined ? 'Created' : 'Rewrote', detail: p, ok: true, diff: { path: p, before: before ?? '', after: content }, added: d.added, removed: d.removed },
  };
}

function findFuzzy(src: string, find: string): [number, number] | null {
  // Whitespace-tolerant line match: compare trimmed lines.
  const sl = src.split('\n');
  const fl = find.split('\n').map((l) => l.trim());
  while (fl.length && !fl[0]) fl.shift();
  while (fl.length && !fl[fl.length - 1]) fl.pop();
  if (!fl.length) return null;
  const matches: number[] = [];
  for (let i = 0; i + fl.length <= sl.length; i++) {
    let ok = true;
    for (let j = 0; j < fl.length; j++)
      if (sl[i + j].trim() !== fl[j]) {
        ok = false;
        break;
      }
    if (ok) matches.push(i);
    if (matches.length > 1) return null;
  }
  if (matches.length !== 1) return null;
  const startLine = matches[0];
  const start = sl.slice(0, startLine).join('\n').length + (startLine ? 1 : 0);
  const end = start + sl.slice(startLine, startLine + fl.length).join('\n').length;
  return [start, end];
}

function edit(path: string, edits: { find: string; replace: string; all?: boolean }[]): ToolResult {
  const p = normPath(path);
  const before = files()[p];
  if (before === undefined) return fail('edit_file', `File not found: ${p}. Use write_file to create it.`, p);
  if (!Array.isArray(edits) || !edits.length) return fail('edit_file', 'edits must be a non-empty array', p);
  let src = before;
  for (let k = 0; k < edits.length; k++) {
    const { find, replace = '', all } = edits[k];
    if (typeof find !== 'string' || !find) return fail('edit_file', `Edit ${k + 1}: find must be a non-empty string`, p);
    const count = src.split(find).length - 1;
    if (count === 0) {
      const span = findFuzzy(src, find);
      if (!span) {
        const first = find.split('\n').find((l) => l.trim())?.trim() || '';
        const near = first ? src.split('\n').findIndex((l) => l.includes(first.slice(0, 40))) : -1;
        return fail('edit_file', `Edit ${k + 1}: find text not found in ${p}.${near >= 0 ? ` A similar line is at ${near + 1}.` : ''} Re-read the file and retry with exact text. No edits were applied.`, p);
      }
      src = src.slice(0, span[0]) + replace + src.slice(span[1]);
    } else if (count > 1 && !all) {
      return fail('edit_file', `Edit ${k + 1}: find matches ${count} times in ${p}. Add context to make it unique, or set all=true. No edits were applied.`, p);
    } else {
      src = all ? src.split(find).join(replace) : src.replace(find, () => replace);
    }
  }
  writeFile(p, src, 'agent');
  const d = diffLines(before, src);
  return {
    content: `Edited ${p}: +${d.added} −${d.removed} lines.`,
    ui: { title: 'Edited', detail: p, ok: true, diff: { path: p, before, after: src }, added: d.added, removed: d.removed },
  };
}

function jsResult(d: { ok: boolean; out: string[]; result?: string; error?: string; timeout?: boolean }): ToolResult {
  if (d.timeout) return fail('run_js', 'Timed out after 5s.', 'timeout');
  const { ok, out, result, error } = d;
  const text = [...out.slice(0, 200), ok ? (result !== undefined ? `→ ${result}` : '') : `Error: ${error}`].filter(Boolean).join('\n').slice(0, 8000) || '(no output)';
  return { content: text, ui: { title: 'Ran JS', detail: ok ? `${out.length} line${out.length === 1 ? '' : 's'} of output` : 'threw an error', ok, output: text } };
}

/** Runs on the preview origin when there is one, so a snippet can't touch the studio's storage or API. */
async function runJs(code: string): Promise<ToolResult> {
  try {
    const d = await runSandboxed(code);
    if (d) return jsResult(d);
  } catch (e: any) {
    return fail('run_js', `Error: ${e?.message || e}`, 'failed');
  }
  return runJsLocal(code);
}

function runJsLocal(code: string): Promise<ToolResult> {
  const worker = `const out=[];const f=a=>{if(a instanceof Error)return a.stack||a.message;if(typeof a==='object'&&a!==null){try{return JSON.stringify(a,null,1)}catch(e){return String(a)}}return String(a)};
['log','info','warn','error','debug'].forEach(l=>{console[l]=(...a)=>{out.push((l==='log'||l==='info'?'':l+': ')+a.map(f).join(' '))}});
self.onmessage=async e=>{try{const AF=Object.getPrototypeOf(async function(){}).constructor;const r=await new AF(e.data)();postMessage({ok:true,out,result:r===undefined?undefined:f(r)})}catch(err){postMessage({ok:false,out,error:String(err&&err.stack||err)})}}`;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([worker], { type: 'text/javascript' }));
    const w = new Worker(url);
    const done = (r: ToolResult) => {
      w.terminate();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => done(fail('run_js', 'Timed out after 5s.', 'timeout')), 5000);
    w.onmessage = (e) => {
      clearTimeout(timer);
      done(jsResult(e.data));
    };
    w.postMessage(code);
  });
}
