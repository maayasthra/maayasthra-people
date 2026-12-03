// Exercise the compiled demo app with local dummy tasks. No Supabase connection.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), '/pwdeps/node_modules'] }));
await build({ mode: 'preview', logLevel: 'error' });
const server = await preview({ mode: 'preview', preview: { host: '127.0.0.1', port: 0 } });
const url = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch({ headless: true });
try {
  for (const [name, manager, mobile] of [['Meera Iyer', true, false], ['Vikram Nair', true, false], ['Dev Malhotra', false, true]]) {
    const page = await browser.newPage({ colorScheme:mobile ? 'dark' : 'light', viewport: { width: mobile ? 390 : 1360, height: 850 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => {
      for (const n of [2, 5, 9]) localStorage.setItem('mp-state-' + n, JSON.stringify({ tourDone:true }));
      const card = (id, cols, due) => ({ id, title:id, cols, due, done:false, prev:[], time:[], subs:[], comments:[], by:2, created:1, desc:'', labels:[] });
      localStorage.setItem('mp-tasks3', JSON.stringify([card('Fixture overdue',[2],'2024-01-02'),card('Fixture own',[9],'2099-01-01')]));
    });
    await page.goto(url);
    await page.getByRole('button',{name:new RegExp(name + '.*(Admin|Project manager|Employee)')}).click();
    await page.locator('main').waitFor();
    const input=page.getByRole('combobox',{name:'Search people, tasks and pages'});
    await page.keyboard.press('/');
    await input.fill('Fixture');
    const options=page.getByRole('option');
    assert.equal(await options.count(),manager ? 2 : 1);
    await input.press('End');
    assert.equal(await page.locator('[role=option][aria-selected=true]').innerText(),'Fixture own');
    await input.press('Enter');
    assert.equal(await page.getByLabel('Task name',{exact:true}).inputValue(),'Fixture own');
    await page.keyboard.press('Escape');
    await page.keyboard.press('/');
    await input.fill('Members');
    assert.equal(await options.count(),name==='Meera Iyer' ? 1 : 0);
    await input.fill('Meera'); await page.getByRole('option',{name:/Meera Iyer/}).click();
    await page.locator('main').getByText('Meera Iyer',{exact:true}).first().waitFor();
    if(manager){
      await page.keyboard.press('/');await input.fill('Team');await page.getByRole('option',{name:'Team',exact:true}).click();
      await page.getByRole('button',{name:/Overdue/i}).filter({has:page.locator('.tile-v')}).click();
      const list=page.getByRole('region',{name:'Overdue tasks'});assert.equal(await list.getByRole('button').count(),1);
      await list.getByRole('button',{name:/Fixture overdue/}).click();
      assert.equal(await page.getByLabel('Task name',{exact:true}).inputValue(),'Fixture overdue');
    }
    const svg=await page.request.get(url+'/directory-icons-v1.svg');
    assert(svg.ok());const sprite=await svg.text();
    for(const ref of await page.locator('svg use').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href').split('#')[1]))) assert(sprite.includes('id="'+ref+'"'),ref);
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('svg use')).some(u=>u.getBBox().width>0));
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'keyboard search, role scope, cross-area links, icon rendering',manager?'and overdue drill-down':'on mobile');
    await page.close();
  }
} finally {await browser.close();await server.close();}
