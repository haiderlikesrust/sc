import type { FileMap } from './types';

export interface Template {
  id: string;
  name: string;
  blurb: string;
  files: FileMap;
}

const REACT: FileMap = {
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My app</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  'src/main.tsx': `import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
`,
  'src/App.tsx': `import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main className="wrap">
      <div className="card">
        <span className="sun" />
        <h1>Good morning.</h1>
        <p>Edit <code>src/App.tsx</code>, or ask the agent to build something.</p>
        <button onClick={() => setCount((c) => c + 1)}>Clicked {count} times</button>
      </div>
    </main>
  );
}
`,
  'src/styles.css': `:root { font-family: Inter, system-ui, sans-serif; color: #23201c; background: #f7f5f2; }
body { margin: 0; }
.wrap { min-height: 100vh; display: grid; place-items: center;
  background: radial-gradient(900px 420px at 50% 115%, #ffd9b0 0%, transparent 70%); }
.card { text-align: center; padding: 44px 52px; border-radius: 26px; background: #fff;
  box-shadow: 0 1px 2px #23201c0a, 0 20px 60px #23201c12; }
.sun { display: block; width: 46px; height: 23px; margin: 0 auto 18px; border-radius: 46px 46px 0 0;
  background: linear-gradient(#ffc48a, #f08a5d); }
h1 { margin: 0 0 6px; font-weight: 600; letter-spacing: -0.02em; }
p { margin: 0 0 22px; color: #6e675e; }
code { background: #f1eee9; padding: 2px 6px; border-radius: 6px; font-size: 0.9em; }
button { height: 40px; padding: 0 18px; border-radius: 999px; border: 1px solid #ebe6de; background: #faf8f5;
  cursor: pointer; font: inherit; font-weight: 500; }
button:hover { background: #fff; }
`,
  'AGENTS.md': `# Project notes for the agent

- React 19 + TypeScript, rendered by the in-browser preview (no build step).
- Keep the soft, minimal visual style: warm neutrals, rounded corners, gentle shadows.
- Components live in \`src/\`. Keep files small and focused.
`,
};

const WEB: FileMap = {
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Hello</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main>
      <h1>Hello, world</h1>
      <p id="time"></p>
    </main>
    <script type="module" src="script.js"></script>
  </body>
</html>
`,
  'style.css': `body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif;
  background: #f7f5f2; color: #23201c; }
main { text-align: center; }
p { color: #6e675e; }
`,
  'script.js': `const el = document.getElementById('time');
const tick = () => (el.textContent = new Date().toLocaleTimeString());
tick();
setInterval(tick, 1000);
`,
};

export const TEMPLATES: Template[] = [
  { id: 'react', name: 'React + TypeScript', blurb: 'Components, hooks, CSS — instant preview.', files: REACT },
  { id: 'web', name: 'HTML, CSS & JS', blurb: 'Plain web files, nothing else.', files: WEB },
  { id: 'blank', name: 'Empty', blurb: 'Start from nothing and describe it.', files: { 'README.md': '# New project\n\nDescribe what you want to build in the chat →\n' } },
];
