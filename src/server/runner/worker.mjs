import { chromium } from 'playwright-core';

let input = '';
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 500000) process.exit(1);
}
const { files, checks } = JSON.parse(input);
const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
let correct = 0;
try {
  for (const check of checks) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    try {
      await page.route('**/*', route => {
        const url = route.request().url();
        const resources = { 'http://starter.local/': [files.html, 'text/html'], 'http://starter.local/index.html': [files.html, 'text/html'], 'http://starter.local/style.css': [files.css, 'text/css'], 'http://starter.local/script.js': [files.js, 'text/javascript'] };
        const item = resources[url];
        return item ? route.fulfill({ status: 200, contentType: item[1], body: item[0] }) : route.abort();
      });
      await page.goto('http://starter.local/', { waitUntil: 'load', timeout: 5000 });
      const session = await page.context().newCDPSession(page);
      const tree = await session.send('Page.getFrameTree');
      const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: tree.frameTree.frame.id, worldName: 'private-check' });
      const result = await session.send('Runtime.evaluate', { expression: `(async () => { ${check}\n})()`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error('Check failed');
      if (result.result.value === true) correct++;
    } finally { await page.close(); }
  }
  process.stdout.write(String(correct));
} finally { await browser.close(); }
