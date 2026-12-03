// Run with the same isolated Chromium environment as cover-browser.mjs.
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('/pwdeps/node_modules/playwright');
// Use the actual screen expression from the shell, including the React key.
const shell = fs.readFileSync('src/main.jsx', 'utf8');
const screen = shell.match(/nav.view === 'leaves' \? (html`[^\n]+`)/)[1];
const entry = `import React from 'react'; import {createRoot} from 'react-dom/client';
import {MyLeaves} from './src/screens/Leaves.jsx'; import {html} from './src/ui.jsx';
import {EMP} from './src/data.js';
const root=createRoot(document.querySelector('#root')),user=EMP[0],leaves=[],setLeaves=()=>{};
const submitRequest = row => new Promise((resolve,reject)=>{window.attempts.push(row.id);window.finish=resolve;window.fail=()=>reject(Error('Test save failed'));});
window.attempts=[];window.show=ver=>root.render(${screen});window.show(1);`;
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,define:{'import.meta.env':'{}'},logLevel:'error'});
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage(); page.setDefaultTimeout(5000);
  await page.setContent('<div id="root"></div>'); await page.addScriptTag({content:bundle.outputFiles[0].text});
  const note=page.locator('#lv-why'), send=page.getByRole('button',{name:'Send request'});
  await note.fill('Dummy draft'); await page.evaluate(()=>window.show(2));
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await note.inputValue(),'Dummy draft');
  await send.click(); await page.getByRole('button',{name:'Sending…'}).waitFor();
  assert.equal(await page.getByText('Request sent',{exact:true}).count(),0);
  await page.evaluate(()=>window.fail());await page.getByText('Test save failed').waitFor();
  assert.equal(await note.inputValue(),'Dummy draft');
  await send.click(); await page.evaluate(()=>window.finish());await page.getByText('Request sent',{exact:true}).waitFor();
  assert.equal(await note.inputValue(),'');const ids=await page.evaluate(()=>window.attempts);assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);
  // Run the same visibility guard that handles both realtime and interval refreshes.
  const refresh=shell.slice(shell.indexOf('const lv = async () => {'),shell.indexOf('    lv();'));
  const check=new Function('document','saving','leavesRef','checkLeaveSnapshot','applyLeaves','setSyncErr',
    'let ok=true,confirmed=null,revision=null,latest=0;'+refresh+';return lv;');
  const doc={hidden:true}, ref={current:[]}; let reads=0;
  const refreshLeave=check(doc,{current:{leave:0}},ref,async()=>{reads++;return {revision:'unchanged'};},()=>{},()=>{});
  await refreshLeave(); assert.equal(reads,0);
  doc.hidden=false;await refreshLeave();assert.equal(reads,1);
  console.log('PASS hidden leave reconciliation sends zero requests; visible reconciliation resumes.');
  console.log('PASS draft survives directory refresh, pending and failed writes; retry preserves identity; acknowledged save clears draft.');
} finally { await browser.close(); }
