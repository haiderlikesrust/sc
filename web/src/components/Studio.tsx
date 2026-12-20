import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FolderOpen, Moon, Pencil, Plus, Settings as Cog, Sun, Trash2, Zap, HardDrive, Check, PanelLeft } from 'lucide-react';
import { app, toast, updateSettings, useApp } from '../lib/store';
import { canOpenFolders, createProject, deleteProject, folderPermission, initWorkspace, openLocalFolder, openProject, reloadFromDisk, renameProject, resumeDiskSync } from '../lib/workspace';
import { downloadZip, importGitHub } from '../lib/importers';
import { refreshPreview } from '../lib/preview';
import { TEMPLATES } from '../lib/templates';
import { debounce, fmtNum, timeAgo } from '../lib/util';
import { navigate } from '../lib/nav';
import { Github, Logo, Modal, Popover, closeModal } from './ui';
import { FileTree } from './FileTree';
import { EditorPane } from './EditorPane';
import { PreviewPane } from './PreviewPane';
import { ChatPanel } from './ChatPanel';
import { WalletButton, WalletModal } from './WalletButton';
import { CreditsModal } from './CreditsModal';
import { SettingsModal } from './SettingsModal';

const autoRefresh = debounce(() => {
  const s = app.get();
  if (s.settings.autoPreview && !s.running) refreshPreview().catch(() => {});
}, 700);

export function Studio() {
  const project = useApp((s) => s.project);
  const view = useApp((s) => s.view);
  const modal = useApp((s) => s.modal);
  const sideOpen = useApp((s) => s.sideOpen);
  const filesRef = useRef<unknown>(null);

  useEffect(() => {
    initWorkspace().then(() => refreshPreview().catch((e) => toast(String(e.message || e), 'error')));
    const k = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        refreshPreview().then(
          () => toast('Saved · preview refreshed'),
          (err) => toast(String(err?.message || err), 'error'),
        );
      }
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        app.set((s) => ({ sideOpen: !s.sideOpen }));
      }
      if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // Live preview while the user edits.
  useEffect(() => {
    if (!project) return;
    if (filesRef.current && filesRef.current !== project.files) autoRefresh();
    filesRef.current = project.files;
  }, [project?.files]);

  return (
    <div className="studio">
      <TopBar />
      <div className={`workbench${sideOpen ? '' : ' no-side'}`}>
        <aside className="panel side">{project && <FileTree />}</aside>
        <section className="panel center">{project && <CenterPane view={view} />}</section>
        <section className="panel chat">{project && <ChatPanel />}</section>
      </div>
      {modal === 'credits' && <CreditsModal />}
      {modal === 'settings' && <SettingsModal />}
      {modal === 'wallet' && <WalletModal />}
      {modal === 'github' && <GitHubModal />}
      {modal === 'templates' && <TemplatesModal />}
    </div>
  );
}

function CenterPane({ view }: { view: 'code' | 'split' | 'preview' }) {
  return (
    <>
      <EditorPane view={view} />
    </>
  );
}

function TopBar() {
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const me = useApp((s) => s.me);
  const theme = useApp((s) => s.settings.theme);
  const sideOpen = useApp((s) => s.sideOpen);
  const [renaming, setRenaming] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  useEffect(() => {
    if (project?.linked) folderPermission(false).then((ok) => setNeedsReconnect(!ok));
    else setNeedsReconnect(false);
  }, [project?.id, project?.linked]);

  return (
    <header className="topbar">
      <button className="btn ghost" style={{ padding: '0 6px', height: 32 }} onClick={() => navigate('/')} title="Home">
        <Logo />
      </button>
      <span className="sep" />
      <button className={`icon-btn${sideOpen ? '' : ' active'}`} title="Toggle files (Ctrl+B)" onClick={() => app.set((s) => ({ sideOpen: !s.sideOpen }))}>
        <PanelLeft size={16} />
      </button>
      {renaming && project ? (
        <input
          className="input"
          style={{ width: 200, height: 30 }}
          autoFocus
          defaultValue={project.name}
          onBlur={(e) => {
            renameProject(e.target.value.trim() || project.name);
            setRenaming(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setRenaming(false);
          }}
        />
      ) : (
        <Popover
          width={290}
          trigger={(_o, toggle) => (
            <button className="proj-btn" onClick={toggle}>
              {project?.linked && <HardDrive size={14} color="var(--sage)" />}
              <span className="ellipsis" style={{ maxWidth: 220 }}>
                {project?.name || '…'}
              </span>
              <ChevronDown size={14} color="var(--ink-3)" />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="menu-label">Projects</div>
              <div style={{ maxHeight: 240, overflow: 'auto' }}>
                {projects.map((p) => (
                  <button key={p.id} className="menu-item" onClick={() => (close(), openProject(p.id).then(() => refreshPreview()))}>
                    {p.id === project?.id ? <Check size={14} /> : <span style={{ width: 14 }} />}
                    <span className="ellipsis grow">{p.name}</span>
                    <span className="muted">{timeAgo(new Date(p.updatedAt).toISOString())}</span>
                  </button>
                ))}
              </div>
              <div className="divider" />
              <button className="menu-item" onClick={() => (close(), app.set({ modal: 'templates' }))}>
                <Plus size={14} /> New project
              </button>
              <button className="menu-item" onClick={() => (close(), openLocalFolder().then(() => refreshPreview()))} disabled={!canOpenFolders()}>
                <FolderOpen size={14} /> Open local folder…
              </button>
              <button className="menu-item" onClick={() => (close(), app.set({ modal: 'github' }))}>
                <Github size={14} /> Import from GitHub…
              </button>
              <div className="divider" />
              <button className="menu-item" onClick={() => (close(), setRenaming(true))}>
                <Pencil size={14} /> Rename
              </button>
              <button className="menu-item" onClick={() => (close(), project && downloadZip(project.name, project.files))}>
                <Download size={14} /> Download .zip
              </button>
              {project?.linked && (
                <button className="menu-item" onClick={() => (close(), reloadFromDisk())}>
                  <HardDrive size={14} /> Reload from disk
                </button>
              )}
              <button
                className="menu-item"
                style={{ color: 'var(--rose)' }}
                onClick={() => {
                  close();
                  if (project && confirm(`Delete “${project.name}” from this browser? Its files and chats will be removed${project.linked ? ' (the folder on disk is not touched)' : ''}.`)) deleteProject(project.id);
                }}
              >
                <Trash2 size={14} /> Delete project
              </button>
            </>
          )}
        </Popover>
      )}
      {needsReconnect && (
        <button
          className="btn sm"
          onClick={() =>
            folderPermission(true).then((ok) => {
              setNeedsReconnect(!ok);
              if (ok) resumeDiskSync();
            })
          }
        >
          <HardDrive size={13} /> Reconnect folder
        </button>
      )}
      <div className="grow" />
      <button className="credits-pill" onClick={() => app.set({ modal: 'credits' })} title="Credits & treasury">
        <Zap size={14} color="var(--sun)" fill="var(--sun-2)" />
        {me ? fmtNum(Math.floor(me.remainingCredits)) : '—'}
        <span className="tier">· {me?.tier || 'Guest'}</span>
      </button>
      <WalletButton />
      <button className="icon-btn" title="Theme" onClick={() => updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}>
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <button className="icon-btn" title="Settings" onClick={() => app.set({ modal: 'settings' })}>
        <Cog size={16} />
      </button>
    </header>
  );
}

function GitHubModal() {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await importGitHub(v);
      closeModal();
      refreshPreview();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Import from GitHub" onClose={closeModal} icon={<Github size={18} />}>
      <p className="muted" style={{ marginTop: 0 }}>Public repositories only. Text files up to 400 KB, max 400 files.</p>
      <input className="input" placeholder="owner/repo or https://github.com/owner/repo/tree/main/app" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} autoFocus />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn ghost" onClick={closeModal}>
          Cancel
        </button>
        <button className="btn primary" disabled={!v.trim() || busy} onClick={go}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  );
}

function TemplatesModal() {
  const [name, setName] = useState('my-app');
  return (
    <Modal title="New project" onClose={closeModal} icon={<Plus size={18} />}>
      <div className="field">
        <label>Name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="tier-list">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            className="tier-line"
            style={{ background: 'var(--surface)', cursor: 'pointer', textAlign: 'left' }}
            onClick={async () => {
              await createProject(name.trim() || t.id, t.files);
              closeModal();
              refreshPreview();
            }}
          >
            <div className="grow">
              <div style={{ fontWeight: 500 }}>{t.name}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                {t.blurb}
              </div>
            </div>
            <span className="muted">→</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
