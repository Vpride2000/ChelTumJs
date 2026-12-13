import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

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
