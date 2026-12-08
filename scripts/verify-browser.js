const { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:https');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { createServer: createPortProbe } = require('node:net');
const development = process.argv[2] === 'dev';
const assert = require('node:assert/strict');
const requireRepo = createRequire(resolve('package.json'));
const mongoose = requireRepo('mongoose');
const { MongoMemoryServer } = requireRepo('mongodb-memory-server');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  for (const name of requireRepo("./server/config/runtime").secretNames) delete process.env[name + "_FILE"];
  const dir = mkdtempSync(join(tmpdir(), 'foodshare-phase3-'));
  let server, app, mongo, chrome, vite;
  try {
    let origin;
    if (development) {
      const portProbe = createPortProbe();
      portProbe.listen(0, '127.0.0.1');
      await once(portProbe, 'listening');
      origin = 'http://127.0.0.1:' + portProbe.address().port;
      await new Promise(done => portProbe.close(done));
    } else {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', join(dir, 'key'), '-out', join(dir, 'cert')], { stdio: 'ignore' });
      server = createServer({ key: readFileSync(join(dir, 'key')), cert: readFileSync(join(dir, 'cert')) }, (req, res) => app(req, res));
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      origin = 'https://127.0.0.1:' + server.address().port;
    }
    Object.assign(process.env, {
      NODE_ENV: development ? 'development' : 'production', CLIENT_URL: origin,
      FOODSHARE_VERIFICATION_DOCUMENT_KEY: randomBytes(32).toString('hex'),
      JWT_SECRET: randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: randomBytes(48).toString('hex'),
      ADMIN_TOTP_KEYS: JSON.stringify({ 'browser-admin@example.invalid': 'A'.repeat(32) }),
      UPLOAD_DIR: join(dir, 'uploads'), MONGOMS_DOWNLOAD_IGNORE_MISSING_HEADER: 'true'
    });
    requireRepo('dotenv').config = () => ({});
    mongo = await MongoMemoryServer.create({ binary: { version: '8.2.6', downloadDir: '/tmp/food-mongo-binaries' } });
    await mongoose.connect(mongo.getUri());
    app = requireRepo('./server');
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    if (development) {
      app.server.listen(0, '127.0.0.1');
      await once(app.server, 'listening');
      process.env.FOODSHARE_DEV_API_TARGET = 'http://127.0.0.1:' + app.server.address().port;
      const requireClient = createRequire(resolve('client/package.json'));
      const { createServer: createVite } = await import(pathToFileURL(requireClient.resolve('vite')).href);
      vite = await createVite({ root: resolve('client'), server: { host: '127.0.0.1', port: Number(new URL(origin).port) } });
      await vite.listen();
    } else {
      app.get('io').attach(server, requireRepo('./server/services/socketSecurity').socketOptions([origin]));
    }
    const password = 'Local-fixture-password-123';
    const donor = await requireRepo('./server/models/User').create({
      email: 'browser@example.invalid', password, role: 'donor', isVerified: true, profile: { firstName: 'Browser', lastName: 'Fixture' }
    });
    for (const role of ['recipient','volunteer','admin']) await requireRepo('./server/models/User').create({ email:`browser-${role}@example.invalid`,password,role,isVerified:true,profile:{firstName:role,lastName:'Fixture'} });
    const image = await requireRepo('sharp')({ create: { width: 3, height: 3, channels: 3, background: 'green' } }).png().toBuffer();
    const imagePath = await requireRepo('./server/middleware/upload').saveImage({ mimetype: 'image/png', buffer: image }, donor.id);
    await requireRepo('./server/models/Donation').create({
      donor: donor.id, title: 'Browser sample', description: 'Fixture produce', foodType: 'produce',
      preparationDate: new Date(Date.now() - 3600000), expiryDate: new Date(Date.now() + 86400000),
      quantity: { amount: 1, unit: 'items' }, images: [{ url: imagePath }],
      pickupWindow: { startTime: new Date(Date.now() - 60000), endTime: new Date(Date.now() + 3600000) },
      location: { coordinates: { type: 'Point', coordinates: [73.85,18.52] }, address: { street: '8 Test Road', city: 'Pune', state: 'MH', zipCode: '411001', country: 'India' } }
    });
    chrome = spawn('/usr/bin/google-chrome', [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-pipe',
      '--ignore-certificate-errors', '--disable-background-networking', '--disable-component-update', '--no-first-run',
      '--user-data-dir=' + join(dir, 'chrome'), 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    let segment = '', seq = 0;
    const pending = new Map();
    chrome.stdio[4].setEncoding('utf8').on('data', str => {
      segment += str;
      for (let n; (n = segment.indexOf('\0')) >= 0;) {
        const event = JSON.parse(segment.slice(0, n)); segment = segment.slice(n + 1);
        const receive = pending.get(event.id);
        if (receive) receive(event);
      }
    });
    function cdp(method, params = {}, sessionId) {
      const id = ++seq;
      return new Promise((done, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 30000);
        pending.set(id, value => {
          pending.delete(id); clearTimeout(timer);
          if (value.error) reject(new Error(value.error.message)); else done(value.result);
        });
        chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
      });
    }
    async function tab() {
      const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
      const send = (method, params) => cdp(method, params, sessionId);
      await send('Network.enable');
      await send('Page.enable');
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.__foodsharePerformance = { lcpMs: null, cls: 0, observedInteractions: 0, longestEventMs: null };
        try { new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__foodsharePerformance.lcpMs = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
        try { new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__foodsharePerformance.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
        try { new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.interactionId) { window.__foodsharePerformance.observedInteractions++; window.__foodsharePerformance.longestEventMs = Math.max(window.__foodsharePerformance.longestEventMs || 0, entry.duration); } }).observe({ type: 'event', buffered: true, durationThreshold: 40 }); } catch {}
      ` });
      await send('Network.setBlockedURLs', { urls: ['https://fonts.*', 'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.org'] });
      const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
      async function wait(expression) {
        for (let n = 0; n < 100; n++) {
          if (await evaluate(expression).catch(() => false)) return;
          await sleep(100);
        }
        throw new Error('Browser condition timed out: ' + expression);
      }
      return { send, evaluate, wait, open: path => send('Page.navigate', { url: origin + path }) };
    }
    const first = await tab();
    await first.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await first.open('/login');
    await first.wait('!!document.querySelector("main input[type=password]")');
    assert.ok(await first.evaluate(`(async () => {
      const publicFiles = await Promise.all(['manifest', 'icon', 'apple-touch-icon'].map(async rel => {
        const url = new URL(document.querySelector('link[rel=' + rel + ']').href);
        return url.origin === location.origin && (await fetch(url)).ok;
      }));
      const image = await fetch(${JSON.stringify(imagePath)});
      const blocked = await fetch('/uploads/unavailable.png');
      const empty = await fetch('/api/nonexistent');
      const health = await fetch('/api/health');
      const missingStatic = ${development} || (await fetch('/static/missing.js')).status === 404;
      return publicFiles.every(Boolean) && image.ok && image.headers.get('content-type') === 'image/png'
        && blocked.status === 404 && empty.status === 404 && health.ok && missingStatic
        && document.documentElement.scrollWidth <= innerWidth;
    })()`));
    console.log('PASS mobile login layout, public assets, health, uploaded image and missing resources');
    if (development) {
      const rejected = await fetch(origin + '/api/live', { headers: { Origin: 'http://unapproved.example.invalid' } });
      assert.equal(rejected.status, 403);
      console.log('PASS backend rejects an unapproved HTTP Origin through Vite');
    }
    await first.evaluate(`(() => {
      const field = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const [selector, value] of [['input[name=identifier]', 'browser@example.invalid'], ['input[type=password]', ${JSON.stringify(password)}]]) {
        const input = document.querySelector(selector); field.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('main button[type=submit]').click();
    })()`);
    await first.wait('location.pathname==="/dashboard" && document.querySelector("main h1")?.textContent.includes("Browser")');
    const results = [];
    const output = resolve(process.env.FOODSHARE_SCREENSHOT_DIR || 'docs/v2/screenshots');
    mkdirSync(output, { recursive: true });
    async function inspect(page, route, widths) {
      await page.open(route);
      await page.wait('!!document.querySelector("main h1") && !document.querySelector("main [role=status]")');
      for (const width of widths) {
        await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        await sleep(250);
        if (route === '/map') assert.ok(await page.evaluate(`Array.from(document.querySelectorAll('img.leaflet-tile')).every(image=>image.referrerPolicy==='origin')`));
        const layout = await page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');
        assert.ok(layout.scroll <= layout.width, route + ' overflows at ' + width + ': ' + JSON.stringify(layout));
        await page.evaluate(readFileSync(requireRepo.resolve('axe-core/axe.min.js'), 'utf8'));
        const clipped = await page.evaluate(`Array.from(document.querySelectorAll('button,a,input,textarea,[role=combobox]')).filter(el => !el.closest('[aria-hidden=true], .MuiTableContainer-root, .leaflet-container') && !el.classList.contains('skip-link')).filter(el => {const r=el.getBoundingClientRect();return r.width>2 && r.height>2 && getComputedStyle(el).opacity!=='0' && (r.left < -1 || r.right > innerWidth+1)}).map(el=>({tag:el.tagName,name:el.getAttribute('aria-label')||el.textContent.slice(0,60)}))`);
        if (clipped.length) console.log('CLIPPED_CONTROLS', route, width, JSON.stringify(clipped));
        const audit = await page.evaluate(`axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(result=>({violations:result.violations.map(item=>({id:item.id,impact:item.impact,nodes:item.nodes.map(node=>({target:node.target,summary:node.failureSummary}))})),incomplete:result.incomplete.length}))`);
        const performanceMetrics = await page.evaluate('({...window.__foodsharePerformance, ttfbMs: performance.getEntriesByType("navigation")[0]?.responseStart})');
        results.push({ route, width, clippedControls: clipped, performance: performanceMetrics, ...audit });
        if (audit.violations.length) console.log('ACCESSIBILITY', route, width, JSON.stringify(audit.violations));
        if (width === 390 || width === 1440) {
          const shot = await page.send('Page.captureScreenshot', { format: 'png' });
          writeFileSync(join(output, route.replace(/[^a-z0-9]/gi, '-') + '-' + width + '.png'), Buffer.from(shot.data, 'base64'));
        }
      }
      console.log('PASS rendered ' + route + ' at ' + widths.join(', '));
    }
    await inspect(first, '/dashboard', [320,390,768,1440]);
    for (const path of ['/donations','/create-donation','/requests','/profile','/notifications','/map','/deliveries','/verification','/safety','/analytics']) await inspect(first, path, [320,1440]);
    const name = development ? 'foodshare-refresh' : '__Host-foodshare-refresh';
    const device = (await first.send('Network.getCookies', { urls: [origin] })).cookies.find(c => c.name === name);
    assert.ok(device?.httpOnly && (development || device?.secure) && device.sameSite === 'Lax');
    assert.ok(await first.evaluate('!document.cookie.includes("foodshare-refresh") && !localStorage.getItem("accessToken") && !localStorage.getItem("refreshToken")'));
    console.log('PASS ' + (development ? 'Vite proxy sign-in and development cookie attributes' : 'HTTPS sign-in and Secure, HttpOnly, SameSite cookie isolation'));
    const room = 'user-' + donor.id;
    for (let n = 0; n < 60 && !app.get('io').of('/').adapter.rooms.has(room); n++) await sleep(100);
    assert.ok(app.get('io').of('/').adapter.rooms.has(room));
    app.get('io').to(room).emit('notification', { _id: 'browser-probe', title: 'Browser WebSocket check', message: 'Local fixture notification', type: 'info' });
    await first.wait('document.body.innerText.includes("Browser WebSocket check")');
    console.log('PASS authenticated WebSocket push displayed in browser');
    const other = await tab();
    await Promise.all([first.open('/profile'), other.open('/dashboard')]);
    await first.wait('document.body.innerText.includes("This device")');
    await other.wait('location.pathname==="/dashboard" && document.querySelector("main h1")?.textContent.includes("Browser")');
    console.log('PASS concurrent tabs restore the same device through rotation');
    await first.evaluate('[...document.querySelectorAll("main button")].find(button=>button.textContent==="Sign out all devices").click()');
    await first.wait('location.pathname==="/"');
    await other.wait('location.pathname==="/login"');
    assert.ok(!(await first.send('Network.getCookies', { urls: [origin] })).cookies.some(c => c.name === name));
    console.log('PASS all-device sign-out removes the cookie and signs out the other tab');
    const publicTab = await tab();
    for (const path of ['/','/login','/register?role=volunteer','/forgot-password']) await inspect(publicTab,path,[320,390,1440]);
    await publicTab.open('/login');await publicTab.wait('!!document.querySelector("main input[type=password]")');
    await publicTab.evaluate('document.body.tabIndex=-1; document.body.focus()');
    await publicTab.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await publicTab.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    assert.ok(await publicTab.evaluate('document.activeElement.classList.contains("skip-link")'));
    await publicTab.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await publicTab.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await publicTab.wait('location.hash==="#main-content"');
    console.log('PASS keyboard Tab and Enter activate skip navigation');
    for (const [role, routes] of [['recipient',['/dashboard','/recommendations','/requests','/analytics']], ['volunteer',['/deliveries','/verification','/analytics']], ['admin',['/admin','/verification','/safety','/deliveries','/analytics']]]) {
      const roleTab = await tab(); await roleTab.send('Network.clearBrowserCookies');
      await roleTab.open('/login'); await roleTab.wait('!!document.querySelector("main input[type=password]")');
      const code = role === 'admin' ? requireRepo('./server/services/adminMfa').codeAt(Buffer.alloc(20),Math.floor(Date.now()/30000)) : '';
      if (code) {
        await roleTab.evaluate(`Array.from(document.querySelectorAll('main button')).find(button => button.textContent.trim() === 'Administrator sign-in').click()`);
        await roleTab.wait('!!document.querySelector("input[name=code]")');
      }
      await roleTab.evaluate(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
        for(const [name,value] of [['identifier',${JSON.stringify('browser-')}+${JSON.stringify(role)}+'@example.invalid'],['password',${JSON.stringify(password)}],['code',${JSON.stringify(code)}]]) {
          const input=document.querySelector('input[name='+name+']');if(!input)continue;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));
        }
        document.querySelector('main button[type=submit]').click();
      })()`);
      await roleTab.wait('!document.querySelector("main input[type=password]") && !!document.querySelector("main h1")');
      for(const route of routes) await inspect(roleTab,route,[320,390,1440]);
      if (role === 'admin') {
        await roleTab.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: true });
        await roleTab.open('/admin');
        await roleTab.wait(`!!document.querySelector('[role=tablist][aria-label="Administration sections"]') && !!document.querySelector('main tbody')?.textContent.includes('Browser Fixture')`);
        await roleTab.evaluate(`(() => {
          document.documentElement.style.fontSize = '150%';
          document.querySelector('[role=tablist]').scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
        })()`);
        const listings = await roleTab.evaluate(`(() => {
          const tabList = document.querySelector('[role=tablist]');
          const tab = [...tabList.querySelectorAll('[role=tab]')].find(item => item.textContent === 'Donation listings');
          const bounds = tab.getBoundingClientRect();
          const visibleRight = Math.min(innerWidth, tabList.getBoundingClientRect().right);
          return { left: bounds.left, right: bounds.right, visibleRight, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        })()`);
        assert.ok(listings.left >= 0 && listings.right <= listings.visibleRight, `Donation listings tab must fit at 320px with enlarged text: ${JSON.stringify(listings)}`);
        await roleTab.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: listings.x, y: listings.y }] });
        await roleTab.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await roleTab.wait('document.querySelector("[role=tab][aria-selected=true]")?.textContent === "Donation listings" && !!document.querySelector("main tbody")?.textContent.includes("Browser sample")');
        console.log('PASS tapping the admin donation listings tab at 320px with enlarged text loads donation records');
      }
    }
    const signupTab = await tab();
    await signupTab.send('Network.clearBrowserCookies');
    await signupTab.open('/register?role=volunteer');
    await signupTab.wait('!!document.querySelector("main input[name=identifier]")');
    await signupTab.evaluate(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      const inputs = [document.querySelector('input[name=identifier]'), ...document.querySelectorAll('main input[type=password]')];
      for (const [index, value] of ['local-browser-volunteer', ${JSON.stringify(password)}, ${JSON.stringify(password)}].entries()) {
        setter.call(inputs[index], value);
        inputs[index].dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('main button[type=submit]').click();
    })()`);
    await signupTab.wait('location.pathname === "/verification" && !!document.querySelector("main h1")');
    await signupTab.open('/profile');
    await signupTab.wait('document.querySelector("main")?.innerText.includes("local-browser-volunteer")');
    console.log('PASS username-only signup, automatic login, volunteer onboarding and session persistence');
    await signupTab.send('Network.clearBrowserCookies');
    const report = join(mkdtempSync(join(tmpdir(), 'foodshare-browser-report-')), 'accessibility.json');
    writeFileSync(report, JSON.stringify(results,null,2), { flag: 'wx', mode: 0o600 });
    console.log('Browser accessibility report:', report);
    assert.equal(results.reduce((sum,result)=>sum+result.violations.length,0), 0, `Accessibility violations; see ${report}`);
    assert.equal(results.reduce((sum,result)=>sum+result.clippedControls.length,0),0,'Controls clipped beyond viewport');
    console.log('PASS ' + results.length + ' responsive/accessibility screens');
    await publicTab.open('/login');
    await publicTab.wait('!!document.querySelector("main h1")');
    await publicTab.wait('!!navigator.serviceWorker.controller');
    const cached = await publicTab.evaluate(`(async()=>{const urls=[];for(const name of await caches.keys())for(const item of await (await caches.open(name)).keys())urls.push(new URL(item.url).pathname);return urls})()`);
    assert.ok(cached.length > 0 && cached.every(path=>!/^\/(api|uploads|socket.io)(\/|$)/.test(path) && path !== '/index.html'));
    if (server?.listening) { server.close(); server.closeAllConnections(); }
    await publicTab.send('Network.setCacheDisabled',{cacheDisabled:true});
    await publicTab.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await publicTab.open('/profile?offline-probe=true');
    await publicTab.wait('document.body.innerText.includes("You’re offline") || document.body.innerText.includes("You are offline")');
    assert.ok(await publicTab.evaluate(`fetch('/api/analytics/summary').then(()=>false,()=>true)`));
    await publicTab.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    console.log('PASS static offline navigation and exclusion of authenticated API responses from public asset cache');
    await cdp('Browser.close').catch(() => {});
  } finally {
    if (chrome && chrome.exitCode === null) {
      const exited = once(chrome, 'exit');
      chrome.kill();
      await Promise.race([exited, sleep(3000)]);
    }
    await vite?.close();
    if (app) await app.shutdown();
    if (server?.listening) await new Promise(done => server.close(done));
    await mongoose.disconnect(); await mongo?.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
