window.__ModuleLoader__.load({
  id: 'dsh-banling',
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    const h = React.createElement;

    const API = '/banling/api';

    // 模块一被执行就打一次卡：用来区分「bundle 里没有我的 client」和「有但 apply 失败」
    (function bootBeacon() {
      try {
        const key = '__dshBanlingBootAt';
        const now = Date.now();
        if (window[key] && now - window[key] < 3000) return;
        window[key] = now;
        fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'clientBoot',
            at: new Date().toISOString(),
            stage: 'module-eval',
            href: typeof location !== 'undefined' ? location.href : '',
            ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          }),
        }).catch(() => {});
      } catch (e) {
        /* ignore */
      }
    })();

    // ---------------- 网络 ----------------

    async function api(body) {
      const res = body
        ? await fetch(API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        : await fetch(API, { cache: 'no-store' });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        throw new Error('接口返回的不是 JSON：' + text.slice(0, 120));
      }
      if (!json || json.ok !== true) throw new Error((json && json.error) || '请求失败');
      return json;
    }

    function report(scene, error) {
      try {
        fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'clientError',
            scene,
            message: String((error && error.stack) || error).slice(0, 1200),
          }),
        }).catch(() => {});
      } catch (e) {
        /* ignore */
      }
    }

    // ---------------- 设计变量 ----------------

    const C = {
      label1: 'var(--dsw-alias-label-primary, #16181d)',
      label2: 'var(--dsw-alias-label-secondary, #555b66)',
      label3: 'var(--dsw-alias-label-tertiary, #8c93a1)',
      bg1: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      bg2: 'var(--dsw-alias-bg-layer-2, #f5f6f8)',
      bg3: 'var(--dsw-alias-bg-layer-3, #eceef2)',
      base: 'var(--dsw-alias-bg-base, #fafbfc)',
      border1: 'var(--dsw-alias-border-l1, #e6e8ec)',
      border2: 'var(--dsw-alias-border-l2, #d5d9e0)',
      accent: 'var(--dsw-alias-brand-primary, #4c6ef5)',
      accentSoft: 'var(--dsw-alias-accent-soft, #eef1ff)',
      hover: 'var(--dsw-alias-interactive-bg-hover, #f0f2f5)',
      danger: 'var(--dsw-alias-state-error-primary, #d94848)',
      warn: 'var(--dsw-alias-state-warn-primary, #d98a1f)',
      success: 'var(--dsw-alias-state-success-primary, #2f9e63)',
      radiusSm: 'var(--dsw-radius-sm, 6px)',
      radiusMd: 'var(--dsw-radius-md, 10px)',
      shadow1: 'var(--dsw-shadow-lv1, 0 1px 2px rgba(16,24,40,.05))',
      shadow2: 'var(--dsw-shadow-lv2, 0 6px 18px rgba(16,24,40,.08))',
      mono: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
      ease: 'var(--ds-ease-in-out, cubic-bezier(.2,.6,.3,1))',
    };

    const KIND_COLOR = {
      事实: 'var(--dsw-alias-brand-primary, #4c6ef5)',
      偏好: 'var(--dsw-alias-state-success-primary, #2f9e63)',
      口头禅: 'var(--dsw-alias-state-warn-primary, #d98a1f)',
      事件: '#7a5af8',
      没说完: '#0a97a0',
      雷区: 'var(--dsw-alias-state-error-primary, #d94848)',
    };

    const KINDS = ['事实', '偏好', '口头禅', '事件', '没说完', '雷区'];

    const FIELDS = [
      { key: 'name', label: '名字', hint: '她在这台电脑上的名字', rows: 1 },
      { key: 'userCall', label: '怎么称呼你', hint: '比如「主人」', rows: 1 },
      { key: 'tagline', label: '一句话', hint: '她怎么介绍自己，一行就好', rows: 1 },
      { key: 'persona', label: '性格', hint: '脾气、节奏、习惯；写得越具体，她越像她', rows: 4 },
      { key: 'worldview', label: '来历与世界', hint: '她住在哪、知道什么、怎么理解自己', rows: 3 },
      { key: 'tone', label: '说话方式', hint: '句子长短、语气、回不回答问题', rows: 2 },
      { key: 'taboo', label: '雷区', hint: '碰到会真的不高兴的事', rows: 2 },
    ];

    const LIST_FIELDS = [
      { key: 'catchphrases', label: '口头禅', hint: '自然带出来，别每句都用', placeholder: '比如：先跑起来再说' },
      { key: 'likes', label: '喜欢', hint: '人、事、物都行', placeholder: '比如：下雨天、热汤面' },
      { key: 'dislikes', label: '不喜欢', hint: '会让她沉下脸的', placeholder: '比如：被催' },
    ];

    // ---------------- 基础组件 ----------------

    function Avatar({ name, gender, size = 44 }) {
      const text = String(name || '·').trim().slice(0, 1) || '·';
      const tint =
        gender === 'male' ? '#5b8def' : gender === 'female' ? '#e07ba8' : 'var(--dsw-alias-brand-primary, #4c6ef5)';
      return h(
        'div',
        {
          style: {
            width: size,
            height: size,
            flex: '0 0 auto',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: Math.round(size * 0.42),
            fontWeight: 600,
            color: '#fff',
            letterSpacing: 0,
            background: `linear-gradient(140deg, ${tint}, ${tint}99)`,
            boxShadow: 'inset 0 -8px 16px rgba(0,0,0,.12), 0 2px 6px rgba(16,24,40,.14)',
            userSelect: 'none',
          },
        },
        text,
      );
    }

    function Card({ children, style }) {
      return h(
        'div',
        {
          style: {
            background: C.bg1,
            border: `1px solid ${C.border1}`,
            borderRadius: C.radiusMd,
            boxShadow: C.shadow1,
            padding: '16px 18px',
            ...style,
          },
        },
        children,
      );
    }

    function Field({ label, hint, children, style }) {
      return h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, ...style } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
          h('span', { style: { fontSize: 12.5, fontWeight: 600, color: C.label1 } }, label),
          hint ? h('span', { style: { fontSize: 11.5, color: C.label3 } }, hint) : null,
        ),
        children,
      );
    }

    function useFocus() {
      const [on, setOn] = useState(false);
      return [on, { onFocus: () => setOn(true), onBlur: () => setOn(false) }];
    }

    function Input({ value, onChange, placeholder, mono, disabled }) {
      const [focus, bind] = useFocus();
      return h('input', {
        value: value == null ? '' : value,
        placeholder,
        disabled,
        onChange: (e) => onChange(e.target.value),
        spellCheck: false,
        ...bind,
        style: {
          width: '100%',
          boxSizing: 'border-box',
          height: 34,
          padding: '0 10px',
          fontSize: 13,
          color: C.label1,
          background: C.base,
          border: `1px solid ${focus ? C.accent : C.border1}`,
          boxShadow: focus ? `0 0 0 3px ${C.accentSoft}` : 'none',
          borderRadius: C.radiusSm,
          outline: 'none',
          transition: `border-color .15s ${C.ease}, box-shadow .15s ${C.ease}`,
          fontFamily: mono ? C.mono : 'inherit',
        },
      });
    }

    function TextArea({ value, onChange, placeholder, rows = 3 }) {
      const [focus, bind] = useFocus();
      return h('textarea', {
        value: value == null ? '' : value,
        placeholder,
        rows,
        onChange: (e) => onChange(e.target.value),
        spellCheck: false,
        ...bind,
        style: {
          width: '100%',
          boxSizing: 'border-box',
          padding: '8px 10px',
          fontSize: 13,
          lineHeight: 1.6,
          color: C.label1,
          background: C.base,
          border: `1px solid ${focus ? C.accent : C.border1}`,
          boxShadow: focus ? `0 0 0 3px ${C.accentSoft}` : 'none',
          borderRadius: C.radiusSm,
          outline: 'none',
          resize: 'vertical',
          transition: `border-color .15s ${C.ease}, box-shadow .15s ${C.ease}`,
          fontFamily: 'inherit',
        },
      });
    }

    function Select({ value, onChange, options }) {
      const [focus, bind] = useFocus();
      return h(
        'select',
        {
          value,
          onChange: (e) => onChange(e.target.value),
          ...bind,
          style: {
            height: 32,
            padding: '0 8px',
            fontSize: 12.5,
            color: C.label1,
            background: C.base,
            border: `1px solid ${focus ? C.accent : C.border1}`,
            borderRadius: C.radiusSm,
            outline: 'none',
            cursor: 'pointer',
          },
        },
        options.map((o) =>
          h('option', { key: o.value, value: o.value }, o.label),
        ),
      );
    }

    function Button({ children, onClick, kind = 'ghost', disabled, size = 'md', title }) {
      const [hover, setHover] = useState(false);
      const palette = {
        primary: {
          bg: hover ? 'var(--dsw-alias-button-primary-fill, #3f5fe0)' : C.accent,
          fg: '#fff',
          border: 'transparent',
        },
        ghost: {
          bg: hover ? C.hover : 'transparent',
          fg: C.label2,
          border: C.border1,
        },
        danger: {
          bg: hover ? 'rgba(217,72,72,.10)' : 'transparent',
          fg: C.danger,
          border: 'rgba(217,72,72,.28)',
        },
      }[kind];
      return h(
        'button',
        {
          type: 'button',
          title,
          disabled,
          onClick,
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          style: {
            height: size === 'sm' ? 26 : 32,
            padding: size === 'sm' ? '0 9px' : '0 14px',
            fontSize: size === 'sm' ? 12 : 12.5,
            fontWeight: kind === 'primary' ? 600 : 500,
            color: palette.fg,
            background: palette.bg,
            border: `1px solid ${palette.border}`,
            borderRadius: C.radiusSm,
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.45 : 1,
            transition: `background .15s ${C.ease}, color .15s ${C.ease}`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          },
        },
        children,
      );
    }

    function Chip({ children, onRemove, color }) {
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            height: 24,
            padding: '0 4px 0 9px',
            fontSize: 12,
            color: C.label1,
            background: C.bg2,
            border: `1px solid ${C.border1}`,
            borderRadius: 999,
          },
        },
        color ? h('span', { style: { width: 5, height: 5, borderRadius: 999, background: color } }) : null,
        children,
        onRemove
          ? h(
              'button',
              {
                type: 'button',
                onClick: onRemove,
                title: '删掉',
                style: {
                  width: 18,
                  height: 18,
                  lineHeight: '16px',
                  padding: 0,
                  fontSize: 13,
                  color: C.label3,
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 999,
                  cursor: 'pointer',
                },
              },
              '×',
            )
          : null,
      );
    }

    function ChipEditor({ items, onChange, placeholder }) {
      const [draft, setDraft] = useState('');
      const add = () => {
        const v = draft.trim();
        if (!v) return;
        if (!items.includes(v)) onChange([...items, v]);
        setDraft('');
      };
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h(
          'div',
          { style: { display: 'flex', gap: 6 } },
          h(
            'div',
            { style: { flex: 1 } },
            h(Input, {
              value: draft,
              placeholder,
              onChange: setDraft,
            }),
          ),
          h(Button, { onClick: add, kind: 'ghost' }, '加入'),
        ),
        items.length
          ? h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              items.map((it, i) =>
                h(Chip, { key: it + i, onRemove: () => onChange(items.filter((x) => x !== it)) }, it),
              ),
            )
          : h('div', { style: { fontSize: 11.5, color: C.label3 } }, '还没写。留空也行。'),
      );
    }

    function Tabs({ value, onChange, tabs }) {
      return h(
        'div',
        {
          style: {
            display: 'inline-flex',
            gap: 4,
            padding: 3,
            background: C.bg2,
            border: `1px solid ${C.border1}`,
            borderRadius: 999,
          },
        },
        tabs.map((t) => {
          const active = t.value === value;
          return h(
            'button',
            {
              key: t.value,
              type: 'button',
              onClick: () => onChange(t.value),
              style: {
                height: 28,
                padding: '0 14px',
                fontSize: 12.5,
                fontWeight: active ? 600 : 500,
                color: active ? C.label1 : C.label2,
                background: active ? C.bg1 : 'transparent',
                border: 'none',
                borderRadius: 999,
                cursor: 'pointer',
                boxShadow: active ? C.shadow1 : 'none',
                transition: `background .18s ${C.ease}, color .18s ${C.ease}`,
              },
            },
            t.label,
          );
        }),
      );
    }

    function Toast({ text }) {
      if (!text) return null;
      return h(
        'div',
        {
          style: {
            position: 'sticky',
            bottom: 0,
            marginTop: 14,
            alignSelf: 'flex-start',
            padding: '7px 12px',
            fontSize: 12,
            color: '#fff',
            background: 'rgba(24,28,36,.92)',
            borderRadius: 999,
            boxShadow: C.shadow2,
          },
        },
        text,
      );
    }

    // ---------------- 身份页 ----------------

    function cardTitle(text, hint) {
      return h(
        'div',
        { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12 } },
        h('span', { style: { fontSize: 13, fontWeight: 600, color: C.label1 } }, text),
        hint ? h('span', { style: { fontSize: 11.5, color: C.label3 } }, hint) : null,
      );
    }

    function who(notes, key, hasValue) {
      const n = notes && notes[key];
      if (!n || !n.by) return hasValue ? '出生时带的' : '还没写';
      const d = n.at ? new Date(n.at) : null;
      const md = d && !Number.isNaN(d.getTime()) ? `${d.getMonth() + 1}月${d.getDate()}日` : '';
      return `${n.by === 'self' ? '她自己写的' : '你改的'}${md ? ' · ' + md : ''}`;
    }

    function IdentityTab({ draft, setDraft }) {
      const set = (key) => (v) => setDraft((d) => ({ ...d, [key]: v }));
      const [open, setOpen] = useState({});
      const notes = draft.notes || {};
      const toggle = (key) => setOpen((o) => ({ ...o, [key]: !o[key] }));

      const selfText = [
        { key: 'tagline', label: '一句话', rows: 1, placeholder: '她怎么介绍自己' },
        { key: 'persona', label: '性格', rows: 4, placeholder: '安静、好奇、不急着讨好' },
        { key: 'worldview', label: '来历与世界', rows: 3, placeholder: '她住在哪、怎么理解自己' },
        { key: 'tone', label: '说话方式', rows: 2, placeholder: '短句。不用力卖萌，也不端着。' },
        { key: 'taboo', label: '雷区', rows: 2, placeholder: '碰到了会真的不高兴的事' },
      ];
      const selfList = [
        { key: 'catchphrases', label: '口头禅', placeholder: '比如：先跑起来再说' },
        { key: 'likes', label: '喜欢', placeholder: '比如：下雨天、热汤面' },
        { key: 'dislikes', label: '不喜欢', placeholder: '比如：被催' },
      ];

      const emptyHint = (key) =>
        h('div', { style: { fontSize: 12.5, color: C.label3, lineHeight: 1.7, fontStyle: 'italic' } }, '还没写。等她经历够了，会自己填上。');

      const block = (label, key, body, plain, hasValue) =>
        h(
          'div',
          {
            key,
            style: {
              padding: '11px 0',
              borderTop: `1px solid ${C.border2}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 12.5, fontWeight: 600, color: C.label1 } }, label),
            h('span', { style: { fontSize: 11, color: C.label3 } }, who(notes, key, hasValue)),
            h('span', { style: { flex: 1 } }),
            h(
              'button',
              {
                type: 'button',
                onClick: () => toggle(key),
                style: {
                  height: 22,
                  padding: '0 8px',
                  fontSize: 11.5,
                  color: open[key] ? C.label2 : C.accent,
                  background: open[key] ? C.bg2 : 'transparent',
                  border: `1px solid ${open[key] ? C.border1 : 'transparent'}`,
                  borderRadius: 999,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                },
              },
              open[key] ? '收起' : '改',
            ),
          ),
          plain && !open[key] ? h('div', { style: { fontSize: 12.5, color: C.label2, lineHeight: 1.75, whiteSpace: 'pre-wrap' } }, plain) : body,
        );

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h(
          Card,
          null,
          cardTitle('你给她的', '这三样是你定的，她不会自己改'),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 } },
            h(Field, { label: '名字', hint: '她在这台电脑上的名字' }, h(Input, { value: draft.name, onChange: set('name') })),
            h(Field, { label: '怎么称呼你', hint: '默认「主人」' }, h(Input, { value: draft.userCall, onChange: set('userCall') })),
          ),
          h(
            'div',
            { style: { marginTop: 12 } },
            h(
              Field,
              { label: '性别', hint: '影响她的自称与分寸' },
              h(Select, {
                value: draft.gender,
                onChange: set('gender'),
                options: [
                  { value: 'female', label: '女' },
                  { value: 'male', label: '男' },
                  { value: 'other', label: '不明确，让她自己决定' },
                ],
              }),
            ),
          ),
        ),
        h(
          Card,
          null,
          cardTitle('她自己写的', '不用你教——她经历够了会自己写；这里只看，想动手也能改'),
          selfText.map((f) =>
            block(
              f.label,
              f.key,
              open[f.key]
                ? f.rows === 1
                  ? h(Input, { value: draft[f.key], onChange: set(f.key), placeholder: f.placeholder })
                  : h(TextArea, { rows: f.rows, value: draft[f.key], onChange: set(f.key), placeholder: f.placeholder })
                : emptyHint(f.key),
              String(draft[f.key] || '').trim(),
              Boolean(String(draft[f.key] || '').trim()),
            ),
          ),
          selfList.map((f) =>
            block(
              f.label,
              f.key,
              open[f.key] || (draft[f.key] || []).length
                ? h(ChipEditor, {
                    items: draft[f.key] || [],
                    placeholder: f.placeholder,
                    onChange: set(f.key),
                  })
                : emptyHint(f.key),
              (draft[f.key] || []).length ? null : null,
              (draft[f.key] || []).length > 0,
            ),
          ),
          h(
            'div',
            { style: { marginTop: 10, fontSize: 11.5, color: C.label3, lineHeight: 1.7 } },
            '空白不是缺陷，是她还没长到那儿。她改的会标「她自己写的」，你改的会标「你改的」。',
          ),
        ),
      );
    }

    // ---------------- 记忆页 ----------------

    function MemoryTab({ character, reload, toast }) {
      const [query, setQuery] = useState('');
      const [kind, setKind] = useState('事实');
      const [text, setText] = useState('');
      const [busy, setBusy] = useState(false);

      const memories = character.memories || [];
      const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = q
          ? memories.filter(
              (m) =>
                m.text.toLowerCase().includes(q) ||
                (m.tags || []).some((t) => String(t).toLowerCase().includes(q)),
            )
          : memories;
        return [...list].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
      }, [memories, query]);

      const act = async (body, okText) => {
        setBusy(true);
        try {
          await api(body);
          await reload();
          toast(okText);
        } catch (e) {
          toast('失败：' + e.message);
        } finally {
          setBusy(false);
        }
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h(
          Card,
          { style: { padding: '14px 16px' } },
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'flex-start' } },
            h(
              'div',
              { style: { flex: 1 } },
              h(TextArea, {
                rows: 2,
                value: text,
                placeholder: '她该记住的一件事……写具体点：谁、什么时候、原话怎么说',
                onChange: setText,
              }),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' } },
            h(Select, {
              value: kind,
              onChange: setKind,
              options: KINDS.map((k) => ({ value: k, label: k })),
            }),
            h('div', { style: { flex: 1 } }),
            h(
              Button,
              {
                kind: 'primary',
                disabled: busy || !text.trim(),
                onClick: async () => {
                  const v = text.trim();
                  if (!v) return;
                  setText('');
                  await act({ action: 'addMemory', text: v, kind }, '记住了');
                },
              },
              '记住',
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center' } },
          h(
            'div',
            { style: { flex: 1 } },
            h(Input, { value: query, placeholder: '搜内容或标签', onChange: setQuery }),
          ),
          h('span', { style: { fontSize: 11.5, color: C.label3, whiteSpace: 'nowrap' } }, `${shown.length} / ${memories.length}`),
        ),
        shown.length === 0
          ? h(
              Card,
              { style: { padding: '26px 18px', textAlign: 'center', color: C.label3, fontSize: 12.5 } },
              memories.length ? '没有匹配的。' : '还什么都没记。她可以慢慢来。',
            )
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
              shown.map((m) =>
                h(
                  'div',
                  {
                    key: m.id,
                    style: {
                      display: 'flex',
                      gap: 10,
                      alignItems: 'flex-start',
                      padding: '10px 12px',
                      background: C.bg1,
                      border: `1px solid ${m.pinned ? C.accent : C.border1}`,
                      borderRadius: C.radiusMd,
                      boxShadow: C.shadow1,
                    },
                  },
                  h(
                    'span',
                    {
                      style: {
                        flex: '0 0 auto',
                        marginTop: 1,
                        padding: '1px 7px',
                        fontSize: 11,
                        fontWeight: 600,
                        color: KIND_COLOR[m.kind] || C.label2,
                        background: 'rgba(0,0,0,.035)',
                        border: `1px solid ${C.border1}`,
                        borderRadius: 999,
                      },
                    },
                    m.kind,
                  ),
                  h(
                    'div',
                    { style: { flex: 1, minWidth: 0 } },
                    h('div', { style: { fontSize: 13, lineHeight: 1.6, color: C.label1, wordBreak: 'break-word' } }, m.text),
                    (m.tags || []).length
                      ? h(
                          'div',
                          { style: { marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' } },
                          m.tags.map((t, i) =>
                            h('span', { key: t + i, style: { fontSize: 11, color: C.label3 } }, '#' + t),
                          ),
                        )
                      : null,
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: 4, flex: '0 0 auto' } },
                    h(
                      Button,
                      {
                        size: 'sm',
                        kind: 'ghost',
                        title: m.pinned ? '取消钉住' : '钉住（每轮都在提示里）',
                        onClick: () => act({ action: 'updateMemory', mid: m.id, pinned: !m.pinned }, m.pinned ? '已取消钉住' : '已钉住'),
                      },
                      m.pinned ? '★' : '☆',
                    ),
                    h(
                      Button,
                      { size: 'sm', kind: 'danger', title: '删掉', onClick: () => act({ action: 'deleteMemory', mid: m.id }, '删掉了') },
                      '×',
                    ),
                  ),
                ),
              ),
            ),
      );
    }

    // ---------------- 里程碑页 ----------------

    function MilestoneTab({ character, reload, toast }) {
      const [text, setText] = useState('');
      const [busy, setBusy] = useState(false);
      const list = character.milestones || [];

      const act = async (body, okText) => {
        setBusy(true);
        try {
          await api(body);
          await reload();
          toast(okText);
        } catch (e) {
          toast('失败：' + e.message);
        } finally {
          setBusy(false);
        }
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(
          Card,
          { style: { padding: '14px 16px' } },
          h(Field, { label: '记一个节点', hint: '第一次吵架、一起熬的夜、约好的事' }, h(Input, { value: text, onChange: setText, placeholder: '比如：第一次一起熬夜' })),
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 10 } },
            h(
              Button,
              {
                kind: 'primary',
                disabled: busy || !text.trim(),
                onClick: async () => {
                  const v = text.trim();
                  if (!v) return;
                  setText('');
                  await act({ action: 'addMilestone', text: v }, '记下了');
                },
              },
              '记下',
            ),
          ),
        ),
        list.length === 0
          ? h(Card, { style: { padding: '24px 18px', textAlign: 'center', color: C.label3, fontSize: 12.5 } }, '还没有节点。日子长着呢。')
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
              list.map((k) =>
                h(
                  'div',
                  {
                    key: k.id,
                    style: {
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: '10px 12px',
                      background: C.bg1,
                      border: `1px solid ${C.border1}`,
                      borderRadius: C.radiusMd,
                    },
                  },
                  h('span', { style: { width: 6, height: 6, borderRadius: 999, background: C.accent, flex: '0 0 auto' } }),
                  h('div', { style: { flex: 1, fontSize: 13, color: C.label1 } }, k.text),
                  h(
                    'span',
                    { style: { fontSize: 11, color: C.label3, fontFamily: C.mono } },
                    String(k.at || '').slice(0, 10),
                  ),
                  h(
                    Button,
                    { size: 'sm', kind: 'danger', onClick: () => act({ action: 'deleteMilestone', kid: k.id }, '删掉了') },
                    '×',
                  ),
                ),
              ),
            ),
      );
    }

    // ---------------- 主面板 ----------------

    function Panel() {
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [state, setState] = useState(null);
      const [draft, setDraft] = useState(null);
      const [tab, setTab] = useState('identity');
      const [toastText, setToastText] = useState('');
      const timer = useRef(null);

      const toast = useCallback((t) => {
        setToastText(t);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setToastText(''), 2200);
      }, []);

      const load = useCallback(async () => {
        try {
          const json = await api(null);
          setState(json.state);
          setDraft((prev) => {
            if (prev && prev._for === json.state.activeId) return prev;
            const c = json.state.characters[json.state.activeId];
            return c ? { ...c, _for: json.state.activeId } : prev;
          });
          setError('');
        } catch (e) {
          report('load', e);
          setError(e.message);
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        load();
        return () => {
          if (timer.current) clearTimeout(timer.current);
        };
      }, [load]);

      const character = state ? state.characters[state.activeId] : null;

      if (loading) {
        return h('div', { style: { padding: '26px 22px', fontSize: 12.5, color: C.label3 } }, '正在读她的档案……');
      }

      if (error) {
        return h(
          'div',
          { style: { padding: '20px 22px' } },
          h(
            'div',
            {
              style: {
                padding: '12px 14px',
                fontSize: 12.5,
                color: C.danger,
                background: 'rgba(217,72,72,.06)',
                border: '1px solid rgba(217,72,72,.24)',
                borderRadius: C.radiusMd,
                fontFamily: C.mono,
                whiteSpace: 'pre-wrap',
              },
            },
            '面板没能读到数据：' + error,
          ),
          h('div', { style: { marginTop: 10 } }, h(Button, { onClick: load }, '重试')),
        );
      }

      if (!character || !draft) {
        return h('div', { style: { padding: '26px 22px', fontSize: 12.5, color: C.label3 } }, '还没有角色。');
      }

      const ALL_KEYS = [...FIELDS.map((f) => f.key), ...LIST_FIELDS.map((f) => f.key), 'gender'];
      const changed = ALL_KEYS.filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(character[k]));
      const dirty = changed.length > 0;

      const save = async () => {
        // 只提交真正改过的字段：没动过的不会被标成「你改的」
        const patch = {};
        for (const k of changed) patch[k] = draft[k] ?? (LIST_FIELDS.some((f) => f.key === k) ? [] : '');
        try {
          const json = await api({ action: 'saveProfile', patch });
          setState(json.state);
          const c = json.state.characters[json.state.activeId];
          setDraft({ ...c, _for: json.state.activeId });
          toast('已保存');
        } catch (e) {
          report('save', e);
          toast('保存失败：' + e.message);
        }
      };

      const memories = character.memories || [];

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            padding: '18px 22px 28px',
            maxWidth: 860,
            margin: '0 auto',
            boxSizing: 'border-box',
            color: C.label1,
          },
        },
        // 头部
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '14px 16px',
              background: `linear-gradient(180deg, ${C.bg1}, ${C.bg2})`,
              border: `1px solid ${C.border1}`,
              borderRadius: C.radiusMd,
              boxShadow: C.shadow1,
            },
          },
          h(Avatar, { name: character.name, gender: character.gender, size: 46 }),
          h(
            'div',
            { style: { flex: 1, minWidth: 0 } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('span', { style: { fontSize: 16, fontWeight: 600, letterSpacing: 0.2 } }, character.name || '未命名'),
              h(
                'span',
                {
                  style: {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '1px 8px',
                    fontSize: 11,
                    color: C.success,
                    background: 'rgba(47,158,99,.10)',
                    border: '1px solid rgba(47,158,99,.22)',
                    borderRadius: 999,
                  },
                },
                h('span', { style: { width: 5, height: 5, borderRadius: 999, background: C.success } }),
                '在岗',
              ),
            ),
            h(
              'div',
              {
                style: {
                  marginTop: 3,
                  fontSize: 12,
                  color: C.label2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              },
              character.tagline || '还没写一句话。',
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 8, flex: '0 0 auto' } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 } },
              h('span', { style: { fontSize: 11, color: C.label3 } }, `记忆 ${memories.length} · 节点 ${(character.milestones || []).length}`),
              h('span', { style: { fontSize: 11, color: C.label3, fontFamily: C.mono } }, character.id),
            ),
            h(Button, { kind: dirty ? 'primary' : 'ghost', disabled: !dirty, onClick: save }, dirty ? '保存' : '已保存'),
          ),
        ),

        // 标签
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h(Tabs, {
            value: tab,
            onChange: setTab,
            tabs: [
              { value: 'identity', label: '身份与性格' },
              { value: 'memory', label: `记忆库 ${memories.length}` },
              { value: 'milestone', label: '共同经历' },
            ],
          }),
          h('div', { style: { flex: 1 } }),
          h(
            'span',
            { style: { fontSize: 11.5, color: C.label3 } },
            '改动在下一轮对话生效',
          ),
        ),

        tab === 'identity' ? h(IdentityTab, { draft, setDraft }) : null,
        tab === 'memory' ? h(MemoryTab, { character, reload: load, toast }) : null,
        tab === 'milestone' ? h(MilestoneTab, { character, reload: load, toast }) : null,

        h(Toast, { text: toastText }),

        h(
          'div',
          { style: { fontSize: 11, color: C.label3, fontFamily: C.mono, wordBreak: 'break-all', marginTop: 2 } },
          '账本：' + (state && state.path ? state.path : ''),
        ),
      );
    }

    // ---------------- 错误边界 ----------------

    class Boundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      componentDidCatch(error) {
        report('render', error);
      }
      render() {
        if (this.state.error) {
          return h(
            'div',
            {
              style: {
                margin: 16,
                padding: '12px 14px',
                fontSize: 12,
                fontFamily: 'ui-monospace, monospace',
                whiteSpace: 'pre-wrap',
                color: C.danger,
                background: 'rgba(217,72,72,.06)',
                border: '1px solid rgba(217,72,72,.24)',
                borderRadius: C.radiusMd,
              },
            },
            '伴灵面板出错了：\n' + String(this.state.error && this.state.error.message),
          );
        }
        return this.props.children;
      }
    }

    const SafePanel = () => h(Boundary, null, h(Panel, null));

    function Icon({ size }) {
      const s = size || 18;
      return h('img', {
        src: '/banling/icon.png',
        alt: '伴灵',
        width: s,
        height: s,
        draggable: false,
        style: {
          display: 'block',
          width: s,
          height: s,
          borderRadius: Math.round(s * 0.28),
          objectFit: 'cover',
          userSelect: 'none',
        },
      });
    }

    // ---------------- 注册 ----------------

    const panelProps = () => ({});

    function apply(ctx, config) {
      try {
        fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'clientBoot',
            at: new Date().toISOString(),
            stage: 'apply',
            href: typeof location !== 'undefined' ? location.href : '',
            ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          }),
        }).catch(() => {});
      } catch (e) {
        /* ignore */
      }

      const safe = (fn) => {
        try {
          fn();
        } catch (e) {
          report('mount', e);
        }
      };

      safe(() =>
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            { name: 'settings.section', id: 'dsh-banling', order: 60, label: () => '伴灵', inject: panelProps },
            SafePanel,
          ),
        ),
      );
      safe(() =>
        ctx.slots.inject('settings.section.icon', () =>
          ctx.slots.register(
            { name: 'settings.section.icon', id: 'dsh-banling', order: 60, label: () => '伴灵' },
            Icon,
          ),
        ),
      );
      safe(() =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            { name: 'plugins.bundle.config', key: 'dsh-banling', label: () => '伴灵', inject: panelProps },
            SafePanel,
          ),
        ),
      );
    }

    const module = { exports: {} };
    module.exports = { apply, inject: ['slots'], __esModule: true };
    return module.exports;
  },
});
