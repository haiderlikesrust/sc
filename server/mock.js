// Demo mode — a scripted agent so the studio is explorable before an OpenRouter key is added.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function chunk(res, delta, finish = null) {
  res.write(`data: ${JSON.stringify({ id: 'demo', model: 'solcode/demo', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
}

async function streamText(res, text) {
  for (const piece of text.match(/.{1,14}/gs) || []) {
    chunk(res, { content: piece });
    await wait(18);
  }
}

const DEMO_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hello from Solcode</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif;
      background: radial-gradient(1200px 600px at 50% 110%, #ffd9b0 0%, #fbf3ea 45%, #f7f5f2 100%); color: #23201c; }
    .card { padding: 40px 48px; border-radius: 24px; background: #fffc; box-shadow: 0 20px 60px #23201c14; text-align: center; }
    h1 { font-weight: 600; letter-spacing: -0.02em; margin: 0 0 8px; }
    p { color: #6e675e; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Hello from Solcode ☀︎</h1>
    <p>This file was written by the demo agent.</p>
  </div>
  <script>console.log('Demo page loaded');</script>
</body>
</html>
`;

export async function mockStream(res, { messages, mode, tools }) {
  const last = messages[messages.length - 1];
  const canWrite = (tools || []).some((t) => t.function?.name === 'write_file');

  if (mode === 'compact') {
    await streamText(res, 'Summary: the user explored the studio in demo mode.');
    chunk(res, {}, 'stop');
    return;
  }
  if (mode === 'inline') {
    const sel = String(last?.content || '').match(/<selection>\n?([\s\S]*?)\n?<\/selection>/)?.[1] ?? '';
    await streamText(res, sel ? `// (demo) edited\n${sel}` : '// demo mode');
    chunk(res, {}, 'stop');
    return;
  }

  if (last?.role === 'user' && canWrite) {
    await streamText(res, "I'm running in **demo mode** (no OpenRouter key yet), so here's a scripted run. Creating a starter page…");
    chunk(res, { tool_calls: [{ index: 0, id: 'call_demo_1', type: 'function', function: { name: 'write_file', arguments: '' } }] });
    const args = JSON.stringify({ path: 'index.html', content: DEMO_HTML });
    for (const piece of args.match(/.{1,80}/gs) || []) {
      chunk(res, { tool_calls: [{ index: 0, function: { arguments: piece } }] });
      await wait(6);
    }
    chunk(res, {}, 'tool_calls');
    return;
  }

  if (last?.role === 'tool') {
    await streamText(
      res,
      'Done — `index.html` is ready and the preview should show it.\n\n- Add `OPENROUTER_API_KEY` to `.env` to switch on real models\n- **Solcode Auto** will then route each request to the best-value flagship',
    );
    chunk(res, {}, 'stop');
    return;
  }

  await streamText(res, "Demo mode: add `OPENROUTER_API_KEY` to `.env` and restart the server to talk to real models. Everything else in the studio works as normal.");
  chunk(res, {}, 'stop');
}
