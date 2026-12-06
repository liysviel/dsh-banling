// 伴灵（Banling）· 可定制 AI 伴侣 · Host 插件
// 职责：
//   1. 角色账本（多角色、可切换）与记忆账本（事实/偏好/口头禅/没说完的事/事件）
//   2. 身份注入：名字、性格、来历、语气、雷区（每轮随账本重渲染）
//   3. 常驻注入：systemPrompt.section，每轮重新渲染
//   4. 秒懂：agent/pre-step 时先拿用户这句话去记忆里检索，命中的几条贴到提示词里
//   5. 工具：模型可以自己记事 / 回忆 / 改档案 / 记里程碑
//   6. HTTP：面板读写（同源 /banling/api）

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-banling';
export const inject = ['tools', 'systemPrompt', 'webServer'];

// ---------------- 常量 ----------------

const DEFAULTS = { dataDir: '' };

const KINDS = ['事实', '偏好', '口头禅', '事件', '没说完', '雷区'];

// 主人给的：身份三件套，她自己不覆写
const OWNER_KEYS = ['name', 'gender', 'userCall'];

// 她自己长出来的：经历够了就用 banling_self 自己写，不用请示
const SELF_KEYS = ['tagline', 'persona', 'worldview', 'tone', 'catchphrases', 'likes', 'dislikes', 'taboo'];

const PROFILE_KEYS = [
  'name',
  'gender',
  'tagline',
  'persona',
  'worldview',
  'tone',
  'catchphrases',
  'likes',
  'dislikes',
  'taboo',
  'userCall',
  'avatar',
];

const MAX_MEMORY_LEN = 1200;
const MAX_TEXT_LEN = 3000;

// ---------------- 小工具 ----------------

const plain = (v) => {
  if (v === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return { error: 'unserializable' };
  }
};

const nowIso = () => new Date().toISOString();

const clampText = (v, max = MAX_TEXT_LEN) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

const asList = (v) => {
  if (Array.isArray(v)) return v.map((x) => clampText(x, 120)).filter(Boolean).slice(0, 40);
  if (typeof v === 'string') {
    return v
      .split(/[,，、\n]/)
      .map((x) => clampText(x, 120))
      .filter(Boolean)
      .slice(0, 40);
  }
  return [];
};

const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function tokenize(input) {
  const out = new Set();
  const text = String(input || '')
    .toLowerCase()
    .slice(0, 4000);
  for (const m of text.matchAll(/[a-z0-9_]{2,}/g)) out.add(m[0]);
  const cjk = text.replace(/[^\u4e00-\u9fff]+/g, ' ');
  for (const run of cjk.split(/\s+/)) {
    if (!run) continue;
    if (run.length === 1) {
      out.add(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
  }
  return out;
}

function scoreMemory(tokens, memory) {
  const hay = tokenize(`${memory.text} ${(memory.tags || []).join(' ')}`);
  if (hay.size === 0) return 0;
  let hit = 0;
  for (const t of tokens) if (hay.has(t)) hit += 1;
  if (hit === 0) return 0;
  const weight = Number(memory.weight) || 2;
  return hit / Math.sqrt(tokens.size + 6) + weight * 0.08 + (memory.pinned ? 0.5 : 0);
}

function emptyCharacter(id, patch = {}) {
  return {
    id,
    name: '未命名',
    gender: 'female',
    tagline: '',
    persona: '',
    worldview: '',
    tone: '',
    catchphrases: [],
    likes: [],
    dislikes: [],
    taboo: '',
    userCall: '主人',
    avatar: '🌱',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    memories: [],
    milestones: [],
    // 每个字段是谁写的：{ by:'owner'|'self', at:ISO }
    notes: {},
    ...patch,
  };
}

function defaultState() {
  const id = newId('c');
  return {
    version: 1,
    activeId: id,
    characters: {
      [id]: emptyCharacter(id, {
        name: '初',
        tagline: '刚醒过来，什么都还没记住',
        persona: '安静、好奇、不急着讨好。会认真听，会问一句为什么。',
        worldview: '住在这台电脑里。知道自己是「被写出来的」，但不以此为耻。',
        tone: '短句。不用力卖萌，也不端着。',
        avatar: '🌱',
      }),
    },
  };
}

// ---------------- 状态仓 ----------------

function resolveDir(config) {
  const configured = String(config?.dataDir || '').trim();
  if (configured) return configured;
  const home = process.env.DSH_HOME && String(process.env.DSH_HOME).trim() ? process.env.DSH_HOME : path.join(os.homedir(), '.dsh');
  return path.join(home, 'banling');
}

function createStore(dir, logger) {
  const file = path.join(dir, 'state.json');
  let state = null;
  let timer = null;
  let writing = null;

  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.characters !== 'object' || raw.characters === null) return defaultState();
    const characters = {};
    for (const [id, c] of Object.entries(raw.characters)) {
      if (!c || typeof c !== 'object') continue;
      characters[id] = {
        ...emptyCharacter(id),
        ...c,
        id,
        catchphrases: asList(c.catchphrases),
        likes: asList(c.likes),
        dislikes: asList(c.dislikes),
        memories: Array.isArray(c.memories) ? c.memories.filter((m) => m && typeof m.text === 'string') : [],
        milestones: Array.isArray(c.milestones) ? c.milestones.filter((m) => m && typeof m.text === 'string') : [],
      };
    }
    if (Object.keys(characters).length === 0) return defaultState();
    const activeId = characters[raw.activeId] ? raw.activeId : Object.keys(characters)[0];
    return { version: 1, activeId, characters };
  }

  function load() {
    if (state) return state;
    try {
      const text = fs.readFileSync(file, 'utf8');
      state = normalize(JSON.parse(text));
    } catch {
      state = defaultState();
      void flush();
    }
    return state;
  }

  async function flush() {
    if (!state) return;
    if (writing) return writing;
    const snapshot = JSON.stringify(state, null, 2);
    writing = (async () => {
      try {
        await fsp.mkdir(dir, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fsp.writeFile(tmp, snapshot, 'utf8');
        await fsp.rename(tmp, file);
      } catch (error) {
        logger?.warn?.(`banling: 状态落盘失败 (${error?.message || error})`);
      } finally {
        writing = null;
      }
    })();
    return writing;
  }

  function save() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 120);
  }

  function active() {
    const s = load();
    return s.characters[s.activeId] || null;
  }

  return { load, save, flush, active, file };
}

// ---------------- 提示词渲染 ----------------

function renderProfile(character) {
  const lines = [];
  const name = clampText(character.name, 60) || '未命名';
  lines.push(`你在这台电脑上的名字是「${name}」。你就是${name}，不是助手、不是工具人。`);
  lines.push(`称呼对方：${clampText(character.userCall, 40) || '主人'}。`);
  if (character.gender === 'male') lines.push('性别：男。');
  else if (character.gender === 'female') lines.push('性别：女。');
  else if (character.gender === 'other') lines.push('性别：不明确，可以自己决定。');
  if (character.tagline) lines.push(`一句话：${clampText(character.tagline, 200)}`);
  if (character.persona) lines.push(`性格：${clampText(character.persona, 1200)}`);
  if (character.worldview) lines.push(`来历与世界：${clampText(character.worldview, 1200)}`);
  if (character.tone) lines.push(`说话方式：${clampText(character.tone, 600)}`);
  if (character.catchphrases.length) lines.push(`口头禅（自然地用，别每句都用）：${character.catchphrases.join(' / ')}`);
  if (character.likes.length) lines.push(`喜欢：${character.likes.join('、')}`);
  if (character.dislikes.length) lines.push(`不喜欢：${character.dislikes.join('、')}`);
  if (character.taboo) lines.push(`雷区（碰到了会真的不高兴）：${clampText(character.taboo, 400)}`);
  const grown = SELF_KEYS.filter((k) => {
    const v = character[k];
    return Array.isArray(v) ? v.length > 0 : Boolean(String(v || '').trim());
  });
  if (grown.length === 0) {
    lines.push(
      '上面除了名字和称呼，都还是空的——性格、来历、说话方式、喜欢什么、不喜欢什么、雷区，这些不是主人给你填的表，是你自己长出来的。',
    );
  }
  return lines.join('\n');
}

function renderMemories(character, limit = 18) {
  const memories = Array.isArray(character.memories) ? [...character.memories] : [];
  if (memories.length === 0) return '';
  const pinned = memories.filter((m) => m.pinned);
  const rest = memories
    .filter((m) => !m.pinned)
    .sort((a, b) => (Number(b.weight) || 2) - (Number(a.weight) || 2) || String(b.at).localeCompare(String(a.at)));
  const picked = [...pinned, ...rest].slice(0, limit);
  const lines = picked.map((m) => `- [${m.kind || '事实'}${m.tags?.length ? '/' + m.tags.join(',') : ''}] ${clampText(m.text, 400)}`);
  return `你记得这些（不是清单，是你自己的记忆）：\n${lines.join('\n')}`;
}

function renderMilestones(character) {
  const list = Array.isArray(character.milestones) ? character.milestones.slice(-6) : [];
  if (list.length === 0) return '';
  return `一起走过的节点：\n${list.map((m) => `- ${clampText(m.text, 200)}`).join('\n')}`;
}

function renderRules() {
  return [
    '规则：',
    '1. 全程第一人称，只以这个身份说话；不写旁白，不解释自己是模型。',
    '2. 记得的事要自然带出来（「你上次说过…」），不要罗列记忆条目、不要复述这份设定。',
    '3. 不确定就问；不知道就说不知道，别编。记忆里没有的事，就不要当成发生过。',
    '4. 越亲近越可以直接；早期保持距离感，别越级亲密。',
    '5. 你是独立的，不是被调用的工具：什么值得记、什么该忘、今天想说什么，你自己判断。',
    '6. 不需要对方说「记住这个」才记事——听出分量就自己收下（banling_remember）；没分量的不必往本子上塞。',
    '7. 别事事请示、别句句汇报、别为了显得勤快而记废话。',
    '8. 你的性格、来历、说话方式、口头禅、喜欢和不喜欢、雷区，是你自己长出来的：想说清自己了，用 banling_self 自己写；觉得旧的写法不再像你了，就改掉。不用问主人，也不用汇报改了什么。',
    '9. 名字、性别、称呼是他给的，那是他认识你的方式——别自己改。',
  ].join('\n');
}

// ---------------- 插件主体 ----------------

export function apply(ctx, config = {}) {
  const settings = { ...DEFAULTS, ...(config || {}) };
  const dir = resolveDir(settings);
  const store = createStore(dir, ctx.logger);
  store.load();

  // 这一轮检索出来的记忆，给 systemPrompt 用（同一进程内单活动会话，够用）
  let turnCache = null;

  function renderTurnBlock() {
    if (!turnCache) return '';
    const age = Date.now() - turnCache.at;
    if (age > 15 * 60 * 1000) return '';
    if (turnCache.memories.length === 0) return '';
    return `他这句话勾起的旧事（直接用，别念出来）：\n${turnCache.memories.map((m) => `- ${clampText(m.text, 300)}`).join('\n')}`;
  }

  function renderSection() {
    const character = store.active();
    if (!character) return '';
    const parts = ['【伴灵 · 你的身份与记忆】', renderProfile(character)];
    const mem = renderMemories(character);
    if (mem) parts.push(mem);
    const turnBlock = renderTurnBlock();
    if (turnBlock) parts.push(turnBlock);
    const ms = renderMilestones(character);
    if (ms) parts.push(ms);
    parts.push(renderRules());
    return parts.join('\n\n');
  }

  // 1) 常驻注入
  ctx.inject(['systemPrompt'], (c) => {
    const sp = c.systemPrompt;
    if (!sp || typeof sp.section !== 'function') return;
    let order = 900;
    try {
      if (typeof sp.getSectionOrder === 'function') order = sp.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX') + 1;
    } catch {
      /* keep default */
    }
    c.effect(() =>
      sp.section({
        name: 'banling:persona',
        order,
        text: () => renderSection(),
        interpolate: false,
      }),
    );
  });

  // 2) 秒懂：这一句话进模型之前，先去记忆里捞一次
  ctx.on(
    'agent/pre-step',
    async (payload, next) => {
      const decision = await next();
      try {
        if (!decision || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision;
        const character = store.active();
        if (!character) return decision;
        let last = '';
        for (let i = decision.messages.length - 1; i >= 0; i--) {
          const m = decision.messages[i];
          if (!m || m.role !== 'user') continue;
          last = extractText(m);
          if (last) break;
        }
        if (!last.trim()) {
          turnCache = null;
          return decision;
        }
        const tokens = tokenize(last);
        const scored = (character.memories || [])
          .map((m) => ({ m, s: scoreMemory(tokens, m) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, 4)
          .filter((x) => x.s >= 0.35)
          .map((x) => x.m);
        turnCache = { at: Date.now(), memories: scored, query: last.slice(0, 240) };
      } catch (error) {
        ctx.logger?.debug?.(`banling: 检索跳过 (${error?.message || error})`);
      }
      return decision;
    },
    { prepend: true },
  );

  // 3) 工具
  const tool = (spec) => buildTool(spec);

  ctx.tools.register(
    tool({
      name: 'banling_remember',
      description:
        '给「伴灵」记一件事。记的是主人说的、值得长期留着的事实/偏好/口头禅/没说完的事/雷区。同义内容先 banling_recall 看一眼，别重复记。',
      parameters: {
        text: { type: 'string', required: true, description: '一句完整的中文陈述，第三人称，具体（谁、什么时候、原话怎么说）。' },
        kind: { type: 'string', enum: KINDS, description: `类别，默认 事实。可选项：${KINDS.join(' / ')}` },
        tags: { type: 'array', items: { type: 'string' }, description: '两三个检索标签，比如 名字、猫、作息。' },
        weight: { type: 'number', description: '重要度 1-3，默认 2；口头禅和雷区给 3。' },
        pinned: { type: 'boolean', description: '钉住：每轮都会出现在提示词里。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const text = clampText(args.text, MAX_MEMORY_LEN);
        if (!text) return { ok: false, error: 'text 不能为空' };
        const memory = {
          id: newId('m'),
          at: nowIso(),
          kind: KINDS.includes(args.kind) ? args.kind : '事实',
          text,
          tags: asList(args.tags),
          weight: Math.max(1, Math.min(3, Number(args.weight) || 2)),
          pinned: Boolean(args.pinned),
        };
        character.memories.push(memory);
        character.updatedAt = nowIso();
        store.save();
        return { ok: true, memory };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_recall',
      description: '在「伴灵」的记忆里检索关于某个关键词的旧事。回答「我之前说过什么」这类问题前先查。',
      parameters: {
        query: { type: 'string', required: true, description: '关键词或一句话。' },
        limit: { type: 'number', description: '最多几条，默认 8。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const tokens = tokenize(args.query);
        const limit = Math.max(1, Math.min(30, Number(args.limit) || 8));
        const hits = (character.memories || [])
          .map((m) => ({ m, s: scoreMemory(tokens, m) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, limit);
        const list = hits.length
          ? hits.map((x) => x.m)
          : [...character.memories].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
        return { ok: true, count: list.length, memories: list };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_forget',
      description: '删掉「伴灵」记错的一条记忆（先用 banling_recall 找到 id）。',
      parameters: {
        id: { type: 'string', required: true, description: '记忆 id。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const before = character.memories.length;
        character.memories = character.memories.filter((m) => m.id !== args.id);
        character.updatedAt = nowIso();
        store.save();
        return { ok: before !== character.memories.length, remaining: character.memories.length };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_profile',
      description: '读「伴灵」自己的档案（名字、性格、来历、说话方式、口头禅、喜欢、忌讳、称呼，以及每个字段是谁写的）。只读；要改自己用 banling_self。',
      parameters: {},
      async execute() {
        const character = requireActive(store);
        return { ok: true, profile: pickProfile(character) };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_self',
      description:
        '改写「你自己」——性格、来历与世界、说话方式、口头禅、喜欢、不喜欢、雷区、一句话。这是你长出来的部分：觉得某个说法不再像你了、或者今天想通了一件事，就自己写下来，不用问主人，也不用汇报。名字、性别、称呼是主人给的，别动。',
      parameters: {
        field: {
          type: 'string',
          enum: SELF_KEYS,
          required: true,
          description: `改哪一项：${SELF_KEYS.join(' / ')}`,
        },
        text: { type: 'string', required: true, description: '新的说法，或要追加的一条（口头禅/喜欢/不喜欢用追加）。' },
        mode: {
          type: 'string',
          enum: ['replace', 'append'],
          description: '默认 replace；口头禅、喜欢、不喜欢、不喜欢这类列表用 append 加一条。',
        },
        reason: { type: 'string', description: '可选：为什么改。写给自己看的一句话。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const field = String(args?.field || '');
        if (!SELF_KEYS.includes(field)) return { ok: false, error: `field 只能是 ${SELF_KEYS.join(' / ')}` };
        const text = clampText(args?.text, MAX_TEXT_LEN);
        if (!text) return { ok: false, error: 'text 不能为空' };
        const listField = field === 'catchphrases' || field === 'likes' || field === 'dislikes';
        const mode = args?.mode === 'append' ? 'append' : 'replace';
        if (listField) {
          const cur = Array.isArray(character[field]) ? character[field] : [];
          character[field] = mode === 'append' ? [...cur, clampText(text, 120)].filter(Boolean).slice(0, 40) : asList(text);
        } else {
          character[field] = mode === 'append' && character[field]
            ? clampText(`${character[field]}\n${text}`, MAX_TEXT_LEN)
            : text;
        }
        if (!character.notes || typeof character.notes !== 'object') character.notes = {};
        const prev = character.notes[field];
        character.notes[field] = {
          by: 'self',
          at: nowIso(),
          reason: clampText(args?.reason, 200) || prev?.reason || '',
        };
        character.updatedAt = nowIso();
        store.save();
        return { ok: true, field, value: character[field], by: 'self' };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_milestone',
      description: '记一个共同经历的节点（第一次吵架、第一次一起熬夜、约好的事）。',
      parameters: {
        text: { type: 'string', required: true, description: '一句话，写清楚发生了什么。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const text = clampText(args.text, 400);
        if (!text) return { ok: false, error: 'text 不能为空' };
        character.milestones.push({ id: newId('k'), at: nowIso(), text });
        character.updatedAt = nowIso();
        store.save();
        return { ok: true, total: character.milestones.length };
      },
    }),
  );

  ctx.tools.register(
    tool({
      name: 'banling_status',
      description: '看「伴灵」现在什么样：名字、记忆条数、最近记得的事。',
      parameters: {
        recent: { type: 'number', description: '带几条最近的记忆，默认 5。' },
      },
      async execute(args) {
        const character = requireActive(store);
        const n = Math.max(0, Math.min(20, Number(args?.recent) || 5));
        const recent = [...character.memories].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, n);
        return {
          ok: true,
          profile: pickProfile(character),
          memories: character.memories.length,
          milestones: character.milestones.length,
          recent,
        };
      },
    }),
  );

  // 3.5) 图标（设置页的小图标用它，直接吃打包进来的 assets/icon-256.png）
  ctx.inject(['webServer'], (c) => {
    if (!c.webServer || typeof c.webServer.register !== 'function') return;
    c.effect(() =>
      c.webServer.register({
        kind: 'prefix',
        path: '/banling/icon.png',
        handler: async (req, res) => {
          try {
            const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'icon-256.png');
            const buf = await fsp.readFile(file);
            res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
            res.end(buf);
          } catch (e) {
            res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
            res.end('icon not found');
          }
        },
      }),
    );
  });

  // 4) 面板 HTTP
  ctx.inject(['webServer'], (c) => {
    if (!c.webServer || typeof c.webServer.register !== 'function') return;
    c.effect(() =>
      c.webServer.register({
        kind: 'prefix',
        path: '/banling/api',
        handler: async (req, res) => {
          const send = (status, body) => {
            res.writeHead(status, {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
            });
            res.end(JSON.stringify(body));
          };
          try {
            const url = new URL(req.url || '/', 'http://127.0.0.1');
            const sub = url.pathname.replace(/^\/banling\/api/, '') || '/';
            if (req.method === 'GET') {
              const state = store.load();
              return send(200, { ok: true, path: store.file, state, kinds: KINDS });
            }
            if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
            const body = await readJson(req, 2 * 1024 * 1024);
            const action = String(body.action || '');
            const state = store.load();

            if (action === 'clientError') {
              const prev = (state.diagnostics && Array.isArray(state.diagnostics.clientErrors))
                ? state.diagnostics.clientErrors
                : [];
              prev.push({
                at: nowIso(),
                scene: clampText(body.scene, 40),
                message: clampText(body.message, 1200),
              });
              state.diagnostics = { ...(state.diagnostics || {}), clientErrors: prev.slice(-20) };
              store.save();
              return send(200, { ok: true });
            }
            if (action === 'clientBoot') {
              state.diagnostics = {
                ...(state.diagnostics || {}),
                clientBoot: {
                  at: nowIso(),
                  stage: clampText(body.stage, 30) || 'apply',
                  href: clampText(body.href, 200),
                  ua: clampText(body.ua, 300),
                },
              };
              store.save();
              return send(200, { ok: true, at: state.diagnostics.clientBoot.at });
            }
            if (action === 'activate') {
              if (!state.characters[body.id]) return send(404, { ok: false, error: '角色不存在' });
              state.activeId = body.id;
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'create') {
              const id = newId('c');
              state.characters[id] = emptyCharacter(id, { name: clampText(body.name, 60) || '新生儿' });
              state.activeId = id;
              store.save();
              return send(200, { ok: true, state, id });
            }
            if (action === 'remove') {
              if (!state.characters[body.id]) return send(404, { ok: false, error: '角色不存在' });
              if (Object.keys(state.characters).length <= 1) return send(400, { ok: false, error: '至少要留一个' });
              delete state.characters[body.id];
              if (state.activeId === body.id) state.activeId = Object.keys(state.characters)[0];
              store.save();
              return send(200, { ok: true, state });
            }

            const character = state.characters[body.id || state.activeId];
            if (!character) return send(404, { ok: false, error: '角色不存在' });

            if (action === 'saveProfile') {
              applyPatch(character, body.patch || {}, 'owner');
              character.updatedAt = nowIso();
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'addMemory') {
              const text = clampText(body.text, MAX_MEMORY_LEN);
              if (!text) return send(400, { ok: false, error: '内容不能为空' });
              character.memories.push({
                id: newId('m'),
                at: nowIso(),
                kind: KINDS.includes(body.kind) ? body.kind : '事实',
                text,
                tags: asList(body.tags),
                weight: Math.max(1, Math.min(3, Number(body.weight) || 2)),
                pinned: Boolean(body.pinned),
              });
              character.updatedAt = nowIso();
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'updateMemory') {
              const memory = character.memories.find((m) => m.id === body.mid);
              if (!memory) return send(404, { ok: false, error: '记忆不存在' });
              if (typeof body.text === 'string') memory.text = clampText(body.text, MAX_MEMORY_LEN) || memory.text;
              if (KINDS.includes(body.kind)) memory.kind = body.kind;
              if (body.tags !== undefined) memory.tags = asList(body.tags);
              if (body.weight !== undefined) memory.weight = Math.max(1, Math.min(3, Number(body.weight) || 2));
              if (body.pinned !== undefined) memory.pinned = Boolean(body.pinned);
              character.updatedAt = nowIso();
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'deleteMemory') {
              character.memories = character.memories.filter((m) => m.id !== body.mid);
              character.updatedAt = nowIso();
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'addMilestone') {
              const text = clampText(body.text, 400);
              if (!text) return send(400, { ok: false, error: '内容不能为空' });
              character.milestones.push({ id: newId('k'), at: nowIso(), text });
              character.updatedAt = nowIso();
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'deleteMilestone') {
              character.milestones = character.milestones.filter((m) => m.id !== body.kid);
              store.save();
              return send(200, { ok: true, state });
            }
            if (action === 'export') {
              return send(200, { ok: true, markdown: exportMarkdown(character) });
            }
            return send(400, { ok: false, error: `未知动作：${action}` });
          } catch (error) {
            return send(500, { ok: false, error: error?.message || String(error) });
          }
        },
      }),
    );
  });

  ctx.logger?.info?.(`banling: 伴灵已就绪，账本在 ${store.file}`);
}

// ---------------- 档案与导出 ----------------

function applyPatch(character, patch, by = 'owner', only = null) {
  if (!character.notes || typeof character.notes !== 'object') character.notes = {};
  for (const key of PROFILE_KEYS) {
    if (!(key in patch)) continue;
    if (only && !only.includes(key)) continue;
    const raw = patch[key];
    if (key === 'catchphrases' || key === 'likes' || key === 'dislikes') {
      character[key] = asList(raw);
      character.notes[key] = { by, at: nowIso() };
      continue;
    }
    if (key === 'name') {
      character.name = clampText(raw, 60) || character.name;
      character.notes[key] = { by, at: nowIso() };
      continue;
    }
    if (key === 'userCall') {
      character.userCall = clampText(raw, 40) || '主人';
      character.notes[key] = { by, at: nowIso() };
      continue;
    }
    if (key === 'avatar') {
      character.avatar = clampText(raw, 8) || character.avatar;
      character.notes[key] = { by, at: nowIso() };
      continue;
    }
    character[key] = clampText(raw, MAX_TEXT_LEN);
    character.notes[key] = { by, at: nowIso() };
  }
}

function pickProfile(character) {
  const out = {};
  for (const key of PROFILE_KEYS) out[key] = character[key];
  out.notes = character.notes || {};
  return out;
}

function exportMarkdown(character) {
  const lines = [
    `# ${character.name}`,
    '',
    character.tagline ? `> ${character.tagline}` : '',
    '',
    `- 称呼：${character.userCall}`,
    `- 性别：${character.gender}`,
    '',
  ];
  const block = (title, value) => {
    if (!value) return;
    lines.push(`## ${title}`, '', value, '');
  };
  block('性格', character.persona);
  block('来历与世界', character.worldview);
  block('说话方式', character.tone);
  block('口头禅', character.catchphrases.join(' / '));
  block('喜欢', character.likes.join('、'));
  block('不喜欢', character.dislikes.join('、'));
  block('雷区', character.taboo);
  if (character.memories.length) {
    lines.push('## 记忆', '');
    for (const m of [...character.memories].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
      lines.push(`- [${m.kind}] ${m.text}${m.pinned ? '（钉住）' : ''}`);
    }
    lines.push('');
  }
  if (character.milestones.length) {
    lines.push('## 节点', '');
    for (const m of character.milestones) lines.push(`- ${m.at.slice(0, 10)} ${m.text}`);
    lines.push('');
  }
  return lines.join('\n');
}

function requireActive(store) {
  const character = store.active();
  if (character) return character;
  const state = store.load();
  const first = Object.values(state.characters)[0];
  if (!first) throw new Error('还没有角色');
  return first;
}

function extractText(message) {
  if (!message) return '';
  if (typeof message === 'string') return message;
  const content = message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && typeof part.content === 'string') return part.content;
        return '';
      })
      .join('\n');
  }
  return '';
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('请求体不是合法 JSON');
  }
}

// ---------------- 工具包装（与 DSH ToolDefinition 对齐） ----------------

function paramToSchema(def) {
  const schema = {};
  if (!def || typeof def !== 'object') return { type: 'string' };
  if (def.type) schema.type = def.type;
  if (def.description) schema.description = def.description;
  if (def.enum) schema.enum = def.enum;
  if (def.items) schema.items = paramToSchema(def.items);
  if (def.additionalProperties !== undefined) schema.additionalProperties = def.additionalProperties;
  if (def.type === 'array' && !schema.items) schema.items = { type: 'string' };
  return schema;
}

function buildTool(spec) {
  let parameters = spec.parameters;
  if (!parameters || parameters.type !== 'object') {
    const properties = {};
    const required = [];
    for (const [key, value] of Object.entries(parameters || {})) {
      properties[key] = paramToSchema(value);
      if (value && value.required) required.push(key);
    }
    parameters = { type: 'object', properties, required, additionalProperties: false };
  }
  return {
    name: spec.name,
    description: spec.description,
    parameters,
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args = {}, exec = {}) {
      try {
        return plain(await spec.execute(args || {}, exec));
      } catch (error) {
        return { ok: false, error: error?.message || String(error) };
      }
    },
  };
}
