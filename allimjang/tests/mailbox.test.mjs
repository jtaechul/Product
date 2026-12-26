// 관리자의 지메일 암호를 보관하는 방법.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveMailbox, openMailbox, forgetMailbox } from '../src/mailbox.js';
import { ensureSchema } from '../src/schema.js';
import { getSettings, setSetting } from '../src/db.js';
import { makeEnv } from './helpers/env.mjs';
import { BOX } from './helpers/smtp.mjs';

async function fresh() { const env = makeEnv(); await ensureSchema(env); return env; }
const open = async (env) => openMailbox(env, await getSettings(env));

test('암호는 잠가서 데이터베이스에, 여는 열쇠는 다른 저장소에 둔다', async () => {
  const env = await fresh();
  assert.equal(await open(env), null);
  await saveMailbox(env, BOX);
  assert.deepEqual(await open(env), { ...BOX, broken: '' });
  const s = await getSettings(env);
  assert.equal(s.admin_mail, BOX.user);
  assert.ok(!JSON.stringify(s).includes(BOX.pass));
  assert.equal(env.PHOTOS.map.size, 1);
  for (const value of env.PHOTOS.map.values()) assert.ok(!String(value).includes(BOX.pass) && !s.mail_pass.includes(String(value)));
});

test('새 암호로 바꾸면 옛 열쇠를 지우고, 끊으면 암호와 열쇠가 모두 없어진다', async () => {
  const env = await fresh();
  await saveMailbox(env, BOX);
  await setSetting(env, 'mail_broken', '2026-12-28');
  await saveMailbox(env, { ...BOX, pass: 'ponmlkjihgfedcba' });
  assert.deepEqual(await open(env), { user: BOX.user, pass: 'ponmlkjihgfedcba', broken: '' });
  assert.equal(env.PHOTOS.map.size, 1);
  await forgetMailbox(env);
  assert.equal(await open(env), null);
  assert.equal(env.PHOTOS.map.size, 0);
  assert.equal((await getSettings(env)).mail_pass, undefined);
});

test('열쇠가 없어졌거나 잠근 글자가 바뀌었으면 연결되지 않은 것으로 본다', async () => {
  const env = await fresh();
  await saveMailbox(env, BOX);
  const { mail_pass: sealed } = await getSettings(env);
  await setSetting(env, 'mail_pass', sealed.slice(0, -4) + 'AAA=');
  assert.equal(await open(env), null);
  await setSetting(env, 'mail_pass', sealed);
  env.PHOTOS.map.clear();
  assert.equal(await open(env), null);
});
