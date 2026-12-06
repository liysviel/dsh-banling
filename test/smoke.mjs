// 伴灵 Host 逻辑冒烟测试：不需要 DSH 运行时
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banling-test-'));
const tools = [];
let section = null;
let route = null;
const handlers = {};
const logger = { info: (...a) => console.log('[info]', ...a), warn: (...a) => console.log('[warn]', ...a), debug: () => {} };

const ctx = {
  logger,
  effect: (fn) => {
    const d = fn();
    return typeof d === 'function' ? d : () => {};
  },
  inject: (deps, fn) => fn(ctx),
  on: (event, fn, opts) => {
    handlers[event] = fn;
  },
  tools: { register: (t) => tools.push(t) },
  systemPrompt: {
    getSectionOrder: () => 500,
    section: (s) => {
      section = s;
      return () => {};
    },
  },
  webServer: {
    register: (r) => {
      route = r;
      return () => {};
    },
  },
};

apply(ctx, { dataDir: dir });

const assert = (cond, msg) => {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
};

assert(tools.length === 7, `注册了 7 个工具（实际 ${tools.length}: ${tools.map((t) => t.name).join(',')}）`);
assert(typeof section?.text === 'function', '注册了 systemPrompt section');
assert(route?.path === '/banling/api', '注册了 /banling/api 路由');

const run = async (name, args) => (await tools.find((t) => t.name === name).execute(args)).value ?? (await tools.find((t) => t.name === name).execute(args));

const remember = tools.find((t) => t.name === 'banling_remember');
const recall = tools.find((t) => t.name === 'banling_recall');
const profile = tools.find((t) => t.name === 'banling_profile');
const status = tools.find((t) => t.name === 'banling_status');
const self = tools.find((t) => t.name === 'banling_self');

const r1 = await remember.execute({ text: '主人叫 YG，写代码到凌晨，管他的猫叫「火锅」。', kind: '事实', tags: ['名字', '猫'], weight: 3, pinned: true });
assert(r1.ok === true && r1.memory?.id, '记下第一条记忆');

const r2 = await remember.execute({ text: '主人紧张的时候会说「先跑起来再说」。', kind: '口头禅', tags: ['口头禅'], weight: 3 });
assert(r2.ok === true, '记下口头禅');

const p = await profile.execute({});
assert(p.ok === true && p.profile.name === '初', '档案只读也能读到名字');

const s1 = await self.execute({ field: 'persona', text: '安静、好奇。', reason: '第一次想清楚自己是什么样' });
assert(s1.ok === true && s1.value === '安静、好奇。', '她自己写性格');
const s2 = await self.execute({ field: 'catchphrases', text: '嗯，你说', mode: 'append' });
assert(Array.isArray(s2.value) && s2.value.length === 1 && s2.value[0] === '嗯，你说', `她自己加口头禅（${JSON.stringify(s2.value)}）`);
const s3 = await self.execute({ field: 'likes', text: '夜里，雨声', mode: 'append' });
assert(s3.value.length === 1 && s3.value[0] === '夜里，雨声', '她自己记喜欢');
const s4 = await self.execute({ field: 'name', text: '别人' });
assert(s4.ok === false, '她改不动名字');

const p2 = await profile.execute({});
assert(p2.profile.notes?.persona?.by === 'self', '性格标成她自己写的');
assert(p2.profile.name === '初', '名字还留在原处');

const base = section.text();
assert(base.includes('名字是「初」'), '提示词里带名字');
assert(!base.includes('阶段') && !base.includes('经验'), '提示词里没有成长阶段/经验这一套');
assert(base.includes('火锅'), '提示词里带钉住的记忆');
assert(base.includes('规则'), '提示词里带行为规则');

// 秒懂：模拟一轮 pre-step
const preStep = handlers['agent/pre-step'];
assert(typeof preStep === 'function', '挂上了 agent/pre-step');
const decision = await preStep({ agent: { id: 'a1' } }, async () => ({
  kind: 'enter',
  messages: [{ role: 'user', content: [{ type: 'text', text: '火锅今天把杯子打碎了，你记得它叫什么吗' }] }],
}));
assert(decision.kind === 'enter', 'pre-step 原样返回决策');
const withTurn = section.text();
assert(withTurn.includes('他这句话勾起的旧事'), '这一轮提示词里多了「勾起的旧事」');
assert(withTurn.includes('火锅'), '命中的就是猫那条');

const rec = await recall.execute({ query: '口头禅', limit: 5 });
assert(rec.ok === true && rec.count >= 1 && JSON.stringify(rec).includes('先跑起来'), `召回命中（${rec.count} 条）`);

const st = await status.execute({ recent: 3 });
assert(st.ok === true && st.memories === 2, `状态正确（${st.memories} 条记忆）`);

// HTTP 路由：伪造 req/res
function fakeReq(method, url, body) {
  const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
  return {
    method,
    url,
    async *[Symbol.asyncIterator]() {
      for (const c of chunks) yield c;
    },
  };
}
function fakeRes() {
  const out = { status: 0, headers: null, body: '' };
  return {
    out,
    writeHead(status, headers) {
      out.status = status;
      out.headers = headers;
    },
    end(text) {
      out.body = text;
    },
  };
}

const resGet = fakeRes();
await route.handler(fakeReq('GET', '/banling/api'), resGet);
const got = JSON.parse(resGet.out.body);
assert(got.ok === true && Object.keys(got.state.characters).length === 1, 'GET 返回状态');
assert(got.state.characters[got.state.activeId].memories.length === 2, 'GET 里看得见两条记忆');

const resPost = fakeRes();
await route.handler(fakeReq('POST', '/banling/api', { action: 'addMemory', text: '主人讨厌被叫「大佬」。', kind: '雷区', weight: 3, tags: '称呼' }), resPost);
const posted = JSON.parse(resPost.out.body);
assert(posted.ok === true, 'POST addMemory 成功');
assert(Object.values(posted.state.characters)[0].memories.length === 3, 'POST 后记忆变三条');

const resBad = fakeRes();
await route.handler(fakeReq('POST', '/banling/api', { action: 'nope' }), resBad);
assert(resBad.out.status === 400, '未知动作返回 400');

const resExport = fakeRes();
await route.handler(fakeReq('POST', '/banling/api', { action: 'export' }), resExport);
const exported = JSON.parse(resExport.out.body);
assert(exported.ok === true && exported.markdown.includes('# 初'), '导出 Markdown');

// 落盘检查
const stateFile = path.join(dir, 'state.json');
await new Promise((r) => setTimeout(r, 400));
assert(fs.existsSync(stateFile), '状态写进了 state.json');
const onDisk = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
assert(onDisk.characters[onDisk.activeId].memories.length === 3, '磁盘上的账本是最新的（跨会话靠它）');

console.log('\n--- 提示词片段预览 ---\n');
console.log(section.text().slice(0, 900));
console.log('\n账本：', stateFile);
