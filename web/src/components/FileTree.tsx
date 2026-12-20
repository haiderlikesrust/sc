import { useMemo, useState, type DragEvent } from 'react';
import { ChevronRight, FilePlus2, FolderPlus, FileCode2, FileText, FileJson, Image as ImageIcon, Folder, FolderOpen, Pencil, Trash2, HardDrive, Download, Palette } from 'lucide-react';
import { Github } from './ui';
import { app, toast, useApp } from '../lib/store';
import { deletePath, movePath, openFile, writeFile, openLocalFolder, canOpenFolders } from '../lib/workspace';
import { downloadZip, readDroppedFiles } from '../lib/importers';
import { ext, normPath } from '../lib/util';
import { refreshPreview } from '../lib/preview';

const NO_CHANGES: string[] = []; // stable fallback: a fresh [] per render makes useSyncExternalStore loop

interface Node {
  name: string;
  path: string;
  dir: boolean;
  children: Node[];
}

function buildTree(paths: string[]): Node[] {
  const root: Node = { name: '', path: '', dir: true, children: [] };
  for (const p of paths) {
    const parts = p.split('/');
    // A folder made with “New folder” is stored as folder/.keep: create the folder, hide the marker.
    if (parts[parts.length - 1] === '.keep') parts.pop();
    let cur = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const isDir = i < parts.length - 1 || p.endsWith('/.keep');
      let n = cur.children.find((c) => c.name === part && c.dir === isDir);
      if (!n) {
        n = { name: part, path, dir: isDir, children: [] };
        cur.children.push(n);
      }
      cur = n;
    });
  }
  const sort = (ns: Node[]) => {
    ns.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    ns.forEach((n) => sort(n.children));
  };
  sort(root.children);
  return root.children;
}

function FileIcon({ name }: { name: string }) {
  const e = ext(name);
  const s = 15;
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'py', 'rs', 'go', 'html', 'vue', 'svelte', 'sol'].includes(e)) return <FileCode2 size={s} color={e.startsWith('ts') ? '#7b97c4' : e.startsWith('js') ? '#d9a441' : e === 'html' ? '#d8735f' : 'var(--ink-3)'} />;
  if (['css', 'scss', 'less'].includes(e)) return <Palette size={s} color="#9d8ac7" />;
  if (e === 'json') return <FileJson size={s} color="#c2a34e" />;
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'avif'].includes(e)) return <ImageIcon size={s} color="#7fa58b" />;
  return <FileText size={s} color="var(--ink-3)" />;
}

export function FileTree() {
  const fileMap = useApp((s) => s.project!.files);
  const active = useApp((s) => s.project!.activeFile);
  const changed = useApp((s) => s.project!.changed || NO_CHANGES);
  const project = useApp((s) => s.project!);
  const tree = useMemo(() => buildTree(Object.keys(fileMap)), [fileMap]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(['src', 'app', 'components', 'public']));
  const [creating, setCreating] = useState<null | 'file' | 'folder'>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const toggle = (p: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(p) ? n.delete(p) : n.add(p);
      return n;
    });

  const create = (raw: string) => {
    const p = normPath(raw);
    setCreating(null);
    if (!p) return;
    if (creating === 'folder') {
      writeFile(p + '/.keep', '');
      setOpen((s) => new Set(s).add(p));
      return;
    }
    if (p in fileMap) return openFile(p);
    writeFile(p, '');
    const parts = p.split('/');
    setOpen((s) => {
      const n = new Set(s);
      for (let i = 1; i < parts.length; i++) n.add(parts.slice(0, i).join('/'));
      return n;
    });
    openFile(p);
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (!e.dataTransfer.files.length) return;
    const map = await readDroppedFiles(e.dataTransfer.files);
    for (const [p, c] of Object.entries(map)) writeFile(p, c);
    toast(`Added ${Object.keys(map).length} file(s)`);
  };

  const render = (nodes: Node[], depth: number) =>
    nodes.map((n) => {
      const pad = 8 + depth * 14;
      if (renaming === n.path)
        return (
          <div key={n.path} className="tree-row" style={{ paddingLeft: pad }}>
            <input
              className="tree-input"
              autoFocus
              defaultValue={n.path}
              onBlur={(e) => {
                const to = normPath(e.target.value);
                setRenaming(null);
                if (to && to !== n.path) movePath(n.path, to);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setRenaming(null);
              }}
            />
          </div>
        );
      const isOpen = open.has(n.path);
      const acts = (
        <span className="acts">
          <button className="icon-btn sm" title="Rename / move" onClick={(e) => (e.stopPropagation(), setRenaming(n.path))}>
            <Pencil size={12} />
          </button>
          <button
            className="icon-btn sm"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              if (confirm(`Delete ${n.path}${n.dir ? ' and everything in it' : ''}?`)) deletePath(n.path);
            }}
          >
            <Trash2 size={12} />
          </button>
        </span>
      );
      if (n.dir)
        return (
          <div key={n.path}>
            <div className="tree-row" style={{ paddingLeft: pad }} onClick={() => toggle(n.path)}>
              <ChevronRight size={13} style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s', color: 'var(--ink-4)' }} />
              {isOpen ? <FolderOpen size={15} color="var(--sun)" /> : <Folder size={15} color="var(--sun)" />}
              <span className="ellipsis">{n.name}</span>
              {acts}
            </div>
            {isOpen && render(n.children, depth + 1)}
          </div>
        );
      return (
        <div key={n.path} className={`tree-row${active === n.path ? ' active' : ''}${changed.includes(n.path) ? ' changed' : ''}`} style={{ paddingLeft: pad + 19 }} onClick={() => openFile(n.path)} title={n.path}>
          <FileIcon name={n.name} />
          <span className="ellipsis">{n.name}</span>
          {acts}
        </div>
      );
    });

  return (
    <>
      <div className="panel-head">
        <span className="panel-title grow">Files</span>
        <button className="icon-btn sm" title="New file" onClick={() => setCreating('file')}>
          <FilePlus2 size={14} />
        </button>
        <button className="icon-btn sm" title="New folder" onClick={() => setCreating('folder')}>
          <FolderPlus size={14} />
        </button>
      </div>
      <div
        className="tree"
        style={{ position: 'relative' }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
      >
        {creating && (
          <div className="tree-row" style={{ paddingLeft: 8 }}>
            {creating === 'folder' ? <Folder size={15} color="var(--sun)" /> : <FileText size={15} color="var(--ink-3)" />}
            <input
              className="tree-input"
              autoFocus
              placeholder={creating === 'folder' ? 'folder/name' : 'src/new-file.ts'}
              onBlur={(e) => create(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setCreating(null);
              }}
            />
          </div>
        )}
        {render(tree, 0)}
        {!tree.length && !creating && <div className="muted" style={{ padding: 14, fontSize: 12.5 }}>No files yet. Ask the agent to build something, or drop files here.</div>}
        {drag && <div className="drop-hint">Drop files to add</div>}
      </div>
      <div className="side-foot">
        {canOpenFolders() && (
          <button className="side-link" onClick={() => openLocalFolder().then(() => refreshPreview())}>
            <HardDrive size={14} /> Open local folder
          </button>
        )}
        <button className="side-link" onClick={() => app.set({ modal: 'github' })}>
          <Github size={14} /> Import from GitHub
        </button>
        <button className="side-link" onClick={() => downloadZip(project.name, project.files)}>
          <Download size={14} /> Download .zip
        </button>
      </div>
    </>
  );
}
