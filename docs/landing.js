(() => {
  'use strict';

  const html = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ========================================================================
     1. Scroll Progress + Sticky Nav + Sliding Nav Pill
     ======================================================================== */
  const scrollBar = document.getElementById('scrollProgress');
  const navShell = document.getElementById('navShell');
  const navLinks = document.getElementById('navLinks');
  const navPill = document.getElementById('navPill');
  const navAnchors = navLinks ? Array.from(navLinks.querySelectorAll('a')) : [];
  let activeNavAnchor = navAnchors[0] || null;

  function moveNavPill(el) {
    if (!navPill || !navLinks || !el) return;
    const parent = navLinks.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    navPill.style.width = `${r.width}px`;
    navPill.style.transform = `translate3d(${r.left - parent.left}px, 0, 0)`;
    navPill.style.opacity = '1';
  }

  navAnchors.forEach((a) => {
    a.addEventListener('pointerenter', () => moveNavPill(a));
  });
  if (navLinks) {
    navLinks.addEventListener('pointerleave', () => {
      if (activeNavAnchor) moveNavPill(activeNavAnchor);
      else if (navPill) navPill.style.opacity = '0';
    });
  }

  function onScroll() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    if (scrollBar) scrollBar.style.transform = `scaleX(${p})`;
    if (navShell) navShell.classList.toggle('is-scrolled', window.scrollY > 24);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const sectionIds = ['showcase', 'features', 'themes', 'shortcuts', 'install'];
  const secObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const match = navAnchors.find((a) => a.dataset.nav === entry.target.id);
        if (!match) return;
        navAnchors.forEach((a) => a.classList.toggle('is-active', a === match));
        activeNavAnchor = match;
        moveNavPill(match);
      });
    },
    { rootMargin: '-38% 0px -52% 0px', threshold: 0 }
  );
  sectionIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) secObserver.observe(el);
  });

  /* ========================================================================
     2. Ambient Cursor Aura + Spotlight Cards + Magnetic Buttons
     ======================================================================== */
  const ambientGlow = document.getElementById('ambientGlow');
  if (!reducedMotion) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (ambientGlow) {
          ambientGlow.style.setProperty('--gx', `${e.clientX}px`);
          ambientGlow.style.setProperty('--gy', `${e.clientY}px`);
        }
      },
      { passive: true }
    );

    document.querySelectorAll('.spotlight').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
    });

    document.querySelectorAll('.magnetic').forEach((btn) => {
      btn.addEventListener('pointermove', (e) => {
        const r = btn.getBoundingClientRect();
        const dx = ((e.clientX - r.left) / r.width - 0.5) * 9;
        const dy = ((e.clientY - r.top) / r.height - 0.5) * 6;
        btn.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
      });
      btn.addEventListener('pointerleave', () => {
        btn.style.transform = '';
      });
    });
  }

  /* ========================================================================
     3. Scroll Reveal & Metric Counter Animation
     ======================================================================== */
  const reveals = document.querySelectorAll('.reveal');
  const revObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        entry.target.querySelectorAll?.('[data-count]').forEach(animateCounter);
        revObserver.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -36px 0px' }
  );
  reveals.forEach((el) => revObserver.observe(el));

  function animateCounter(el) {
    if (el.dataset.counted) return;
    el.dataset.counted = '1';
    const target = Number(el.dataset.count);
    const suffix = el.dataset.suffix || '';
    if (reducedMotion || target === 0) {
      el.textContent = `${target}${suffix}`;
      return;
    }
    const dur = 820;
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = `${Math.round(target * eased)}${suffix}`;
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ========================================================================
     4. Live 5-Theme Switcher (Exact Margin tokens.css Palettes)
     ======================================================================== */
  let currentTheme = 'dark';
  const themeButtons = document.querySelectorAll('[data-theme]');

  function isLightTheme(theme) {
    return theme === 'light' || theme === 'classic';
  }

  function applyTheme(theme) {
    currentTheme = theme;
    html.setAttribute('data-mg-theme', theme);
    themeButtons.forEach((btn) => {
      const match = btn.dataset.theme === theme;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-checked', String(match));
    });
    // Sync active stage screenshot variant (light vs dark)
    const activeTab = document.querySelector('#stageTabs [aria-selected="true"]');
    if (activeTab) syncStageTab(activeTab, false);
  }

  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
  });

  /* ========================================================================
     5. Hero 3D Tilt Browser Stage & Sliding Tab Pill
     ======================================================================== */
  const stageTabs = document.getElementById('stageTabs');
  const stageTabPill = document.getElementById('stageTabPill');
  const stageButtons = stageTabs ? Array.from(stageTabs.querySelectorAll('button[role="tab"]')) : [];
  const stageImg = document.getElementById('stageImg');
  const stageUrl = document.getElementById('stageUrl');
  const stageCaption = document.getElementById('stageCaption');
  const browserFrame = document.getElementById('browserFrame');

  function moveStagePill(btn) {
    if (!stageTabPill || !stageTabs || !btn) return;
    const parent = stageTabs.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    if (!r.width) return;
    stageTabPill.style.width = `${r.width}px`;
    stageTabPill.style.transform = `translate3d(${r.left - parent.left}px, 0, 0)`;
  }

  function syncStageTab(btn, animate = true) {
    stageButtons.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    moveStagePill(btn);
    const shot = isLightTheme(currentTheme) ? btn.dataset.shotLight : btn.dataset.shotDark;
    const nextSrc = `screenshots/${shot}`;
    if (stageUrl) stageUrl.textContent = btn.dataset.url || 'news.ycombinator.com';
    if (stageCaption) stageCaption.textContent = btn.dataset.caption || '';
    if (!stageImg || stageImg.getAttribute('src') === nextSrc) return;

    if (!animate || reducedMotion) {
      stageImg.src = nextSrc;
      return;
    }
    stageImg.classList.add('is-swapping');
    window.setTimeout(() => {
      stageImg.src = nextSrc;
      stageImg.onload = () => stageImg.classList.remove('is-swapping');
      window.setTimeout(() => stageImg.classList.remove('is-swapping'), 120);
    }, 150);
  }

  stageButtons.forEach((btn) => btn.addEventListener('click', () => syncStageTab(btn, true)));
  window.addEventListener('resize', () => {
    const cur = stageButtons.find((b) => b.getAttribute('aria-selected') === 'true');
    if (cur) moveStagePill(cur);
    if (activeNavAnchor) moveNavPill(activeNavAnchor);
    moveSegThumb();
  });
  requestAnimationFrame(() => {
    if (stageButtons[0]) moveStagePill(stageButtons[0]);
  });

  if (browserFrame && !reducedMotion) {
    browserFrame.addEventListener('pointermove', (e) => {
      const r = browserFrame.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      const rx = (0.5 - py) * 4.5;
      const ry = (px - 0.5) * 5.5;
      browserFrame.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
      browserFrame.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      browserFrame.style.setProperty('--sx', `${(px * 100).toFixed(1)}%`);
      browserFrame.style.setProperty('--sy', `${(py * 100).toFixed(1)}%`);
    });
    browserFrame.addEventListener('pointerleave', () => {
      browserFrame.style.setProperty('--rx', '0deg');
      browserFrame.style.setProperty('--ry', '0deg');
    });
  }

  /* ========================================================================
     6. Live Interactive Thread Playground (Card 1)
     ======================================================================== */
  const threadData = [
    {
      id: 'c1',
      author: 'p4bl0',
      op: true,
      age: '2 hours ago',
      text: 'The hardest part of reading long Hacker News threads is losing track of which depth you are on once a branch nests past level 4. Hover any colored line on the left — then click it to fold the entire subtree.',
      children: [
        {
          id: 'c2',
          author: 'skittleson',
          age: '1 hour ago',
          isNew: true,
          text: 'Agreed. Capping indentation at six levels with a clear "replying to…" badge keeps deep technical subthreads readable even on a laptop screen.',
          children: [
            {
              id: 'c3',
              author: 'schoen',
              age: '41 minutes ago',
              quote: 'keeps deep technical subthreads readable even on a laptop screen.',
              text: 'And because collapsed branches remember their state locally, coming back to a thread an hour later lets you jump straight to new replies with n.',
              children: [
                {
                  id: 'c4',
                  author: 'otterley',
                  age: '18 minutes ago',
                  isNew: true,
                  text: 'Switch the rail toggle above between Rainbow, Accent, and Mono — all three use the exact tokens from Margin’s stylesheet.',
                  children: [],
                },
              ],
            },
          ],
        },
        {
          id: 'c5',
          author: 'derhuerst',
          age: '52 minutes ago',
          text: 'Pro tip: hit Shift+L in any thread to pull out every paper, repo, and Wiki link people cited in the discussion.',
          children: [],
        },
      ],
    },
  ];

  function countDescendants(node) {
    return node.children.reduce((sum, ch) => sum + 1 + countDescendants(ch), 0);
  }

  function renderThreadNode(node, depth = 0) {
    const el = document.createElement('div');
    el.className = 't-node';
    el.dataset.depth = String(Math.min(depth, 3));

    const totalReplies = countDescendants(node);
    const previewLabel = totalReplies > 0
      ? `${node.text.slice(0, 72)}…`
      : node.text;

    el.innerHTML = `
      <div class="t-row">
        <button type="button" class="t-rail-btn" aria-label="Collapse thread by ${node.author}" title="Click rail to collapse branch">
          <span class="t-rail-line"></span>
        </button>
        <div class="t-body">
          <div class="t-meta">
            <span class="t-author">${node.author}</span>
            ${node.op ? '<span class="t-op">OP</span>' : ''}
            <span>${node.age}</span>
            ${node.isNew ? '<span class="t-new">new</span>' : ''}
            <button type="button" class="t-fold-btn" aria-expanded="true">[–]</button>
            ${totalReplies > 0 ? `<span class="t-reply-count" hidden>+${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}</span>` : ''}
          </div>
          <div class="t-text">
            ${node.quote ? `<blockquote>${node.quote}</blockquote>` : ''}
            <p>${node.text}</p>
          </div>
          <div class="t-preview">${previewLabel}</div>
        </div>
      </div>
    `;

    const railBtn = el.querySelector('.t-rail-btn');
    const foldBtn = el.querySelector('.t-fold-btn');
    const preview = el.querySelector('.t-preview');
    const countPill = el.querySelector('.t-reply-count');

    function toggle() {
      const collapsed = el.classList.toggle('is-collapsed');
      foldBtn.textContent = collapsed ? '[+]' : '[–]';
      foldBtn.setAttribute('aria-expanded', String(!collapsed));
      if (countPill) countPill.hidden = !collapsed;
    }

    railBtn.addEventListener('click', toggle);
    foldBtn.addEventListener('click', toggle);
    preview.addEventListener('click', toggle);
    railBtn.addEventListener('pointerenter', () => el.classList.add('is-hot'));
    railBtn.addEventListener('pointerleave', () => el.classList.remove('is-hot'));

    if (node.children.length) {
      const wrap = document.createElement('div');
      wrap.className = 't-children';
      const inner = document.createElement('div');
      node.children.forEach((ch) => inner.appendChild(renderThreadNode(ch, depth + 1)));
      wrap.appendChild(inner);
      el.appendChild(wrap);
    }
    return el;
  }

  const demoThread = document.getElementById('demoThread');
  if (demoThread) {
    threadData.forEach((root) => demoThread.appendChild(renderThreadNode(root, 0)));
  }

  const railSeg = document.getElementById('railSeg');
  const railButtons = railSeg ? Array.from(railSeg.querySelectorAll('button')) : [];
  function moveSegThumb() {
    if (!railSeg) return;
    const thumb = railSeg.querySelector('.seg-thumb');
    const active = railButtons.find((b) => b.getAttribute('aria-checked') === 'true');
    if (!thumb || !active) return;
    const pr = railSeg.getBoundingClientRect();
    const br = active.getBoundingClientRect();
    thumb.style.width = `${br.width}px`;
    thumb.style.transform = `translate3d(${br.left - pr.left}px, 0, 0)`;
  }
  railButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      railButtons.forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
      html.setAttribute('data-mg-lines', btn.dataset.lines);
      moveSegThumb();
    });
  });
  requestAnimationFrame(moveSegThumb);

  /* ========================================================================
     7. Live Links Digest (Card 2)
     ======================================================================== */
  const linkItems = [
    { kind: 'code', title: 'voidwright07/margin — extension source', host: 'github.com', count: 4 },
    { kind: 'paper', title: 'SQLite WAL-mode concurrency benchmarks (PDF)', host: 'arxiv.org', count: 3 },
    { kind: 'wiki', title: 'Kremen v. Cohen — domain property precedent', host: 'en.wikipedia.org', count: 2 },
    { kind: 'code', title: 'Preact 11 signals & lightweight DOM diffing', host: 'github.com', count: 2 },
    { kind: 'archive', title: 'Original 2007 Hacker News design archive', host: 'web.archive.org', count: 1 },
  ];
  const linksList = document.getElementById('linksList');
  const linkChips = document.querySelectorAll('#linkChips .chip');
  let activeLinkKind = 'all';

  function renderLinks(kind) {
    if (!linksList) return;
    activeLinkKind = kind;
    const filtered = kind === 'all' ? linkItems : linkItems.filter((i) => i.kind === kind);
    linksList.innerHTML = filtered
      .map(
        (item, idx) => `
        <li class="link-item" style="animation-delay:${idx * 35}ms">
          <div class="link-info">
            <div class="link-title">${item.title}</div>
            <div class="link-host">${item.host}</div>
          </div>
          <span class="link-badge">×${item.count}</span>
        </li>`
      )
      .join('');
  }
  renderLinks('all');

  linkChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      linkChips.forEach((c) => {
        c.classList.toggle('is-active', c === chip);
        c.setAttribute('aria-checked', String(c === chip));
      });
      renderLinks(chip.dataset.kind);
    });
  });

  const copyMdBtn = document.getElementById('copyMdBtn');
  if (copyMdBtn) {
    copyMdBtn.addEventListener('click', () => {
      const items = activeLinkKind === 'all' ? linkItems : linkItems.filter((i) => i.kind === activeLinkKind);
      const md = items.map((i) => `- [${i.title}](https://${i.host}) (cited ${i.count}×)`).join('\n');
      navigator.clipboard?.writeText(md).catch(() => {});
      copyMdBtn.classList.add('is-copied');
      const label = copyMdBtn.querySelector('span');
      if (label) label.textContent = 'Copied MD!';
      window.setTimeout(() => {
        copyMdBtn.classList.remove('is-copied');
        if (label) label.textContent = 'Copy MD';
      }, 1500);
    });
  }

  /* ========================================================================
     8. Live Rich Composer & Preview (Card 3)
     ======================================================================== */
  const compInput = document.getElementById('composerInput');
  const compPreview = document.getElementById('composerPreview');
  const compTabs = document.querySelectorAll('[data-comp-tab]');
  const draftStatus = document.getElementById('draftStatus');

  function escapeHtml(s) {
    return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function renderHnPreview(raw) {
    const blocks = raw.split(/\n{2,}/);
    return blocks
      .map((block) => {
        if (/^ {2,}/.test(block)) {
          return `<pre><code>${escapeHtml(block.replace(/^ {2}/gm, ''))}</code></pre>`;
        }
        if (/^>/.test(block.trim())) {
          return `<blockquote>${escapeHtml(block.replace(/^>\s?/gm, ''))}</blockquote>`;
        }
        const safe = escapeHtml(block).replace(/\*([^*]+)\*/g, '<em>$1</em>');
        return `<p style="margin:0 0 8px">${safe.replace(/\n/g, '<br>')}</p>`;
      })
      .join('');
  }

  compTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const isPrev = tab.dataset.compTab === 'preview';
      compTabs.forEach((t) => {
        t.classList.toggle('is-active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      if (compInput) compInput.hidden = isPrev;
      if (compPreview) {
        compPreview.hidden = !isPrev;
        if (isPrev && compInput) compPreview.innerHTML = renderHnPreview(compInput.value);
      }
    });
  });

  document.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!compInput) return;
      const start = compInput.selectionStart;
      const end = compInput.selectionEnd;
      const sel = compInput.value.slice(start, end) || 'snippet';
      let insert = sel;
      if (btn.dataset.fmt === 'italic') insert = `*${sel}*`;
      if (btn.dataset.fmt === 'code') insert = `\n  ${sel}\n`;
      if (btn.dataset.fmt === 'quote') insert = `> ${sel}`;
      compInput.value = compInput.value.slice(0, start) + insert + compInput.value.slice(end);
      compInput.focus();
      if (compPreview && !compPreview.hidden) compPreview.innerHTML = renderHnPreview(compInput.value);
      if (draftStatus) {
        draftStatus.textContent = 'Saved just now';
        window.setTimeout(() => (draftStatus.textContent = 'Draft saved locally'), 1200);
      }
    });
  });

  if (compInput) {
    compInput.addEventListener('input', () => {
      if (draftStatus) draftStatus.textContent = 'Draft saved locally';
    });
  }

  /* ========================================================================
     9. Live Reply Inbox (Card 4)
     ======================================================================== */
  const initialInbox = [
    { id: 1, author: 'alice', time: '5m ago', body: 'Switching to WAL mode cut our p99 read latency in half — thanks for the pointer!', read: false },
    { id: 2, author: 'bob', time: '2h ago', body: 'Did you benchmark NVMe vs network-attached storage with those settings?', read: false },
  ];
  let inboxState = initialInbox.map((i) => ({ ...i }));
  const inboxList = document.getElementById('inboxList');
  const unreadBadge = document.getElementById('unreadBadge');
  const inboxBell = document.getElementById('inboxBell');
  const inboxReset = document.getElementById('inboxReset');

  function renderInbox() {
    if (!inboxList) return;
    const unread = inboxState.filter((i) => !i.read).length;
    if (unreadBadge) {
      unreadBadge.textContent = String(unread);
      unreadBadge.classList.toggle('is-zero', unread === 0);
    }
    if (inboxReset) inboxReset.hidden = unread > 0;

    inboxList.innerHTML = inboxState
      .map(
        (item) => `
        <li class="inbox-item ${item.read ? 'is-read' : ''}">
          <div class="inbox-meta">
            <strong>${item.author}</strong>
            <span>${item.time}</span>
          </div>
          <div class="inbox-body">${item.body}</div>
          <button type="button" class="inbox-mark" data-inbox-id="${item.id}">
            ${item.read ? 'Marked read ✓' : 'Mark read'}
          </button>
        </li>`
      )
      .join('');

    inboxList.querySelectorAll('[data-inbox-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.inboxId);
        const item = inboxState.find((i) => i.id === id);
        if (!item || item.read) return;
        item.read = true;
        if (inboxBell) {
          inboxBell.classList.remove('is-ringing');
          void inboxBell.offsetWidth;
          inboxBell.classList.add('is-ringing');
        }
        renderInbox();
      });
    });
  }
  renderInbox();

  if (inboxReset) {
    inboxReset.addEventListener('click', () => {
      inboxState = initialInbox.map((i) => ({ ...i }));
      renderInbox();
    });
  }

  /* ========================================================================
     10. Typography & Density Preview (Card 6)
     ======================================================================== */
  const typoPreview = document.getElementById('typoPreview');
  document.querySelectorAll('#fontSeg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#fontSeg button').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-checked', String(b === btn));
      });
      if (typoPreview) typoPreview.dataset.font = btn.dataset.font;
    });
  });
  document.querySelectorAll('#viewSeg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#viewSeg button').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-checked', String(b === btn));
      });
      if (typoPreview) typoPreview.dataset.view = btn.dataset.view;
    });
  });

  /* ========================================================================
     11. Mechanical Keyboard Shortcut Deck (Reacts to Real Keypresses!)
     ======================================================================== */
  const kbdReadoutText = document.getElementById('kbdReadoutText');
  const keycaps = Array.from(document.querySelectorAll('.keycap'));

  function pulseKeycap(cap) {
    cap.classList.add('is-pressed');
    if (kbdReadoutText) {
      kbdReadoutText.textContent = `${cap.querySelector('.key-top').textContent} — ${cap.dataset.desc}`;
    }
    window.setTimeout(() => cap.classList.remove('is-pressed'), 260);
  }

  keycaps.forEach((cap) => {
    cap.addEventListener('click', () => pulseKeycap(cap));
  });

  /* ========================================================================
     12. Real Interactive Command Palette Modal (Ctrl+K / Cmd+K)
     ======================================================================== */
  const palBackdrop = document.getElementById('palBackdrop');
  const palInput = document.getElementById('palInput');
  const palList = document.getElementById('palList');
  let palIndex = 0;

  const paletteCommands = [
    { label: 'Theme → Light', sub: 'Neutral paper (#ffffff) & HN orange', kbd: 'Light', run: () => applyTheme('light') },
    { label: 'Theme → Classic HN', sub: 'Iconic beige paper (#f6f6ef)', kbd: 'Classic', run: () => applyTheme('classic') },
    { label: 'Theme → Slate', sub: 'Blue-gray dusk (#1d2330)', kbd: 'Slate', run: () => applyTheme('slate') },
    { label: 'Theme → Dark', sub: 'Neutral charcoal (#131417)', kbd: 'Dark', run: () => applyTheme('dark') },
    { label: 'Theme → Black (OLED)', sub: 'True OLED black (#000000)', kbd: 'Black', run: () => applyTheme('black') },
    { label: 'Jump to Interactive Playground', sub: 'Live threads, links digest, composer & inbox', kbd: 'Section', run: () => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' }) },
    { label: 'Jump to Keyboard Shortcuts', sub: 'Interactive mechanical shortcut deck', kbd: 'Section', run: () => document.getElementById('shortcuts')?.scrollIntoView({ behavior: 'smooth' }) },
    { label: 'Jump to Install Margin 0.3.0', sub: 'Chrome, Edge, Brave, Firefox · MIT', kbd: 'Install', run: () => document.getElementById('install')?.scrollIntoView({ behavior: 'smooth' }) },
    { label: 'Open GitHub Repository', sub: 'github.com/voidwright07/margin', kbd: '↗', run: () => window.open('https://github.com/voidwright07/margin', '_blank', 'noopener') },
  ];

  function filteredCommands() {
    const q = (palInput?.value || '').trim().toLowerCase();
    if (!q) return paletteCommands;
    return paletteCommands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)
    );
  }

  function renderPalette() {
    if (!palList) return;
    const cmds = filteredCommands();
    if (palIndex >= cmds.length) palIndex = Math.max(0, cmds.length - 1);
    if (!cmds.length) {
      palList.innerHTML = '<li class="pal-item"><div><strong>No matching commands</strong><span>Try "light", "classic", "slate", or "install"</span></div></li>';
      return;
    }
    palList.innerHTML = cmds
      .map(
        (c, i) => `
        <li class="pal-item ${i === palIndex ? 'is-selected' : ''}" data-pal-idx="${i}" role="option" aria-selected="${i === palIndex}">
          <div>
            <strong>${c.label}</strong>
            <span>${c.sub}</span>
          </div>
          <kbd>${c.kbd}</kbd>
        </li>`
      )
      .join('');

    palList.querySelectorAll('[data-pal-idx]').forEach((li) => {
      li.addEventListener('pointerenter', () => {
        palIndex = Number(li.dataset.palIdx);
        palList.querySelectorAll('.pal-item').forEach((n, idx) => n.classList.toggle('is-selected', idx === palIndex));
      });
      li.addEventListener('click', () => runPaletteCmd(Number(li.dataset.palIdx)));
    });
  }

  function runPaletteCmd(idx) {
    const cmds = filteredCommands();
    const cmd = cmds[idx];
    closePalette();
    if (cmd) cmd.run();
  }

  function openPalette() {
    if (!palBackdrop) return;
    palBackdrop.hidden = false;
    palIndex = 0;
    if (palInput) {
      palInput.value = '';
      palInput.focus();
    }
    renderPalette();
  }

  function closePalette() {
    if (!palBackdrop) return;
    palBackdrop.hidden = true;
  }

  document.getElementById('openPaletteBtn')?.addEventListener('click', openPalette);
  document.getElementById('heroPaletteBtn')?.addEventListener('click', openPalette);
  document.getElementById('miniPaletteTrigger')?.addEventListener('click', openPalette);

  document.querySelectorAll('[data-quick-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.quickCmd;
      if (cmd === 'theme-light') applyTheme('light');
      if (cmd === 'theme-classic') applyTheme('classic');
      if (cmd === 'open-palette') openPalette();
    });
  });

  if (palBackdrop) {
    palBackdrop.addEventListener('click', (e) => {
      if (e.target === palBackdrop) closePalette();
    });
  }
  if (palInput) {
    palInput.addEventListener('input', () => {
      palIndex = 0;
      renderPalette();
    });
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (palBackdrop && !palBackdrop.hidden) closePalette();
      else openPalette();
      return;
    }
    if (palBackdrop && !palBackdrop.hidden) {
      const cmds = filteredCommands();
      if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        palIndex = (palIndex + 1) % Math.max(1, cmds.length);
        renderPalette();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        palIndex = (palIndex - 1 + Math.max(1, cmds.length)) % Math.max(1, cmds.length);
        renderPalette();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runPaletteCmd(palIndex);
      }
      return;
    }

    // Light up keyboard deck when user presses matching keys outside inputs
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const cap = keycaps.find((c) => c.dataset.key === key);
    if (cap) pulseKeycap(cap);
  });

  // Typewriter cycling hints on the mini palette card
  const tw = document.getElementById('paletteTypewriter');
  if (tw && !reducedMotion) {
    const phrases = [
      'Try yesterday, @dang, site:lwn.net…',
      'Type "classic" to switch HN theme…',
      'Jump to Shift+L Links Digest…',
      'Press Ctrl+K anywhere on this page…',
    ];
    let idx = 0;
    window.setInterval(() => {
      idx = (idx + 1) % phrases.length;
      tw.style.opacity = '0';
      window.setTimeout(() => {
        tw.textContent = phrases[idx];
        tw.style.opacity = '1';
      }, 180);
    }, 3400);
    tw.style.transition = 'opacity 0.2s ease';
  }

  /* ========================================================================
     13. Copy Build Command
     ======================================================================== */
  const copyBuildBtn = document.getElementById('copyBuildBtn');
  const buildCmd = document.getElementById('buildCmd');
  if (copyBuildBtn && buildCmd) {
    copyBuildBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(buildCmd.textContent.trim()).catch(() => {});
      copyBuildBtn.textContent = 'Copied!';
      window.setTimeout(() => (copyBuildBtn.textContent = 'Copy'), 1500);
    });
  }
})();
