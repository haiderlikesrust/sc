import { strToU8, zipSync } from 'fflate';
import { toast } from './store';
import type { FileMap } from './types';
import { createProject, isTextName } from './workspace';
import { ext } from './util';

/** Import a public GitHub repo (owner/repo, URL, or URL with /tree/branch/sub/path). */
export async function importGitHub(input: string) {
  const m = input.trim().replace(/\.git$/, '').match(/(?:github\.com\/)?([\w.-]+)\/([\w.-]+)(?:\/tree\/([^/]+)(?:\/(.+))?)?/);
  if (!m) throw new Error('Use owner/repo or a github.com URL');
  const [, owner, repo, branchArg, sub] = m;
  const meta = await fetch(`https://api.github.com/repos/${owner}/${repo}`).then((r) => {
    if (r.status === 404) throw new Error('Repository not found (is it public?)');
    if (r.status === 403) throw new Error('GitHub rate limit reached — try again later');
    return r.json();
  });
  const branch = branchArg || meta.default_branch;
  const tree = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`).then((r) => r.json());
  if (!Array.isArray(tree.tree)) throw new Error('Could not read the repository tree');
  const skip = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor|coverage)\//;
  const blobs = tree.tree
    .filter((n: any) => n.type === 'blob' && n.size < 400_000 && !skip.test(n.path) && (!sub || n.path.startsWith(sub + '/')) && isTextName(n.path.split('/').pop()) && ext(n.path) !== 'lock')
    .slice(0, 400);
  if (!blobs.length) throw new Error('No text files found to import');
  toast(`Importing ${blobs.length} files from ${owner}/${repo}…`);
  const files: FileMap = {};
  const queue = [...blobs];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const n = queue.shift();
        const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${n.path.split('/').map(encodeURIComponent).join('/')}`);
        if (r.ok) files[sub ? n.path.slice(sub.length + 1) : n.path] = await r.text();
      }
    }),
  );
  await createProject(sub ? `${repo}/${sub.split('/').pop()}` : repo, files);
  toast(`Imported ${Object.keys(files).length} files ☀︎`);
}

export function downloadZip(name: string, files: FileMap) {
  const entries: Record<string, Uint8Array> = {};
  for (const [p, c] of Object.entries(files)) {
    if (c.startsWith('data:') && c.includes(';base64,')) entries[p] = Uint8Array.from(atob(c.split(',')[1]), (ch) => ch.charCodeAt(0));
    else entries[p] = strToU8(c);
  }
  const blob = new Blob([zipSync(entries, { level: 6 }) as BlobPart], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w.-]+/g, '-')}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Files dropped from the OS onto the file tree. */
export async function readDroppedFiles(list: FileList, prefix = ''): Promise<FileMap> {
  const out: FileMap = {};
  for (const f of Array.from(list)) {
    if (f.size > 800_000) continue;
    const path = prefix + ((f as any).webkitRelativePath || f.name);
    if (isTextName(f.name)) out[path] = await f.text();
    else if (/^image\//.test(f.type)) {
      out[path] = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.readAsDataURL(f);
      });
    }
  }
  return out;
}
