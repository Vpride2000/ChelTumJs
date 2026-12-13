import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSignalStore } from '../lib/signal-store.js';

test('bot processes a Telegram signal before closing its database', async (t) => {
  const moduleUrl = new URL('./telegram-preview.js', import.meta.url).href;
  const code = `
    let polled = false;
    let sent = 0;
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/getUpdates')) {
        if (polled) return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });

        polled = true;
        const now = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
        const date = now.slice(8, 10) + '.' + now.slice(5, 7) + '.' + now.slice(0, 4);
        const text = 'LONG BTCUSDT 15m\\n' + date + ' ' + now.slice(11, 16) + ' МСК\\nТВХ: 100 | SL: 90';
        return new Response(JSON.stringify({ok:true,result:[
          {update_id:1,message:{text,from:{id:123},chat:{id:123,type:'private'}}},
          {update_id:2,message:{text:text.replace('ТВХ: 100', 'ТВХ: 101'),from:{id:123},chat:{id:123,type:'private'}}}
        ]}));
      }
      if (url.endsWith('/sendMessage')) {
        sent += 1;
        if (sent === 2) {
          process.send({message:JSON.parse(options.body).text});
          setImmediate(() => process.exit(0));
        }
        return new Response(JSON.stringify({ok:true,result:{}}));
      }
      throw new Error('Unexpected request');
    };
    await import(${JSON.stringify(moduleUrl)});
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, TELEGRAM_BOT_TOKEN: 'test-token', SIGNAL_DB_PATH: ':memory:' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const message = await Promise.race([
    new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('exit', code => reject(new Error(`Bot exited early (${code}): ${stderr}`)));
    }),
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Bot did not process signal: ${stderr}`)), 5000);
      t.after(() => clearTimeout(timeout));
    }),
  ]);
  assert.match(message.message, /Заявка: LONG \(BTCUSDT\)/);
  const codeResult = await new Promise(resolve => {
    if (child.exitCode !== null) resolve(child.exitCode);
    else child.once('exit', resolve);
  });
  assert.equal(codeResult, 0);
});

for (const queued of [false, true]) test(queued
  ? 'bot leaves queued confirmations for manual approval'
  : 'bot sends a newly confirmed auto-approval ticket to the local server', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-auto-bot-test-'));
  const dbPath = join(directory, 'signals.sqlite');
  const store = openSignalStore(dbPath);
  store.setAutoApprovalToken('test-epoch');
  store.close();
  const moduleUrl = new URL('./telegram-preview.js', import.meta.url).href;
  const code = `
    let poll = 0;
    let callbackData;
    let autoRequest;
    let queuedSent = false;
    let finished = false;
    const queued = ${JSON.stringify(queued)};
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/getUpdates')) {
        if (finished) return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
        if (JSON.parse(options.body).timeout === 0) {
          if (queued && callbackData && !queuedSent) {
            queuedSent = true;
            return new Response(JSON.stringify({ok:true,result:[{update_id:2,callback_query:{id:'query',data:callbackData,from:{id:123},message:{chat:{id:123,type:'private'}}}}]}));
          }
          return new Response(JSON.stringify({ok:true,result:[]}));
        }
        poll++;
        if (poll === 1) {
          const now = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
          const date = now.slice(8, 10) + '.' + now.slice(5, 7) + '.' + now.slice(0, 4);
          const text = 'LONG BTCUSDT 15m\\n' + date + ' ' + now.slice(11, 16) + ' МСК\\nТВХ: 100 | SL: 90';
          return new Response(JSON.stringify({ok:true,result:[{update_id:1,message:{text,from:{id:123},chat:{id:123,type:'private'}}}]}));
        }
        return new Response(JSON.stringify({ok:true,result:[{update_id:2,callback_query:{id:'query',data:callbackData,from:{id:123},message:{chat:{id:123,type:'private'}}}}]}));
      }
      if (url.endsWith('/answerCallbackQuery')) return new Response(JSON.stringify({ok:true,result:{}}));
      if (url.startsWith('http://127.0.0.1:32123/')) {
        autoRequest = {url, token: options.headers['x-auto-approval-token'], method: options.method};
        return new Response(JSON.stringify({status:'submitted',orderStatus:'executed'}));
      }
      if (url.endsWith('/sendMessage')) {
        const body = JSON.parse(options.body);
        if (body.reply_markup) callbackData = body.reply_markup.inline_keyboard[0][0].callback_data;
        else {
          finished = true;
          process.send({autoRequest,text:body.text});
          setImmediate(() => process.exit(0));
        }
        return new Response(JSON.stringify({ok:true,result:{}}));
      }
      throw new Error('Unexpected request');
    };
    await import(${JSON.stringify(moduleUrl)});
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, TELEGRAM_BOT_TOKEN: 'test-token', SIGNAL_DB_PATH: dbPath, PORT: '32123' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      await new Promise(resolve => child.once('exit', resolve));
    }
    rmSync(directory, { recursive: true, force: true });
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const message = await Promise.race([
    new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('exit', code => reject(new Error(`Bot exited early (${code}): ${stderr}`)));
    }),
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Bot did not dispatch: ${stderr}`)), 5000);
      t.after(() => clearTimeout(timeout));
    }),
  ]);
  if (queued) {
    assert.equal(message.autoRequest, undefined);
    assert.match(message.text, /Ордер не создан/);
  } else {
    assert.match(message.autoRequest.url, /^http:\/\/127\.0\.0\.1:32123\/api\/signals\/[0-9a-f]{24}\/auto-approve$/);
    assert.equal(message.autoRequest.method, 'POST');
    assert.match(message.autoRequest.token, /^[0-9a-f]{64}$/);
    assert.match(message.text, /Статус UPSACEL: executed/);
  }
  const exitCode = await Promise.race([
    new Promise(resolve => {
      if (child.exitCode !== null) resolve(child.exitCode);
      else child.once('exit', resolve);
    }),
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Bot did not exit after processing the update.')), 5000);
      t.after(() => clearTimeout(timeout));
    }),
  ]);
  assert.equal(exitCode, 0);
});
