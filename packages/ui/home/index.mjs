import { getHomeCopy, homeCopy, resolveHomeLanguage, resolveSiteName } from './content.mjs';

export { brandDefaults, brandImage, customBrandImage, userAvatar } from './brand.mjs';
export { DEFAULT_SITE_NAME } from './content.mjs';
export { getHomeCopy, homeCopy, resolveHomeLanguage, resolveSiteName };

const shapes = {
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chat: '<path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M7 9h8M7 13h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
  video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4Z"/>',
  music: '<path d="M10 17V5l10-2v12M10 9l10-2"/><ellipse cx="6.5" cy="18" rx="3.5" ry="3"/><ellipse cx="16.5" cy="16" rx="3.5" ry="3"/>',
  audio: '<path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4"/>',
  modeling: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 10v10M3 7l9 5 9-5M7.5 4.5l9 5V14"/>',
  projects: '<path d="M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6Z"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8H7a3 3 0 1 1 3-3Zm0 0h5a3 3 0 1 0-3-3Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  nodes: '<rect x="2" y="3" width="6" height="6" rx="1"/><rect x="16" y="15" width="6" height="6" rx="1"/><path d="M8 6h5v12h3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
};

export function icon(name) {
  return `<svg class="om-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name] || shapes.image}</svg>`;
}

const mark = url => `<img class="om-mark" src="${escapeHtml(url)}" width="32" height="32" alt="" aria-hidden="true">`;
const defaultLogo = '/logo.svg?v=orbit-2';
export const brandMark = mark(defaultLogo);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

const lines = text => escapeHtml(text).replaceAll('\n', '<br>');
const arrow = icon('arrow');
const link = (path, text, classes = 'om-text-link') => `<a class="${classes}" href="${escapeHtml(path)}" data-app-link>${escapeHtml(text)}${arrow}</a>`;
const wave = () => `<div class="om-wave" aria-hidden="true">${Array.from({ length: 42 }, (_, i) => `<i style="--h:${18 + ((i * 17 + i * i * 7) % 70)}%;--i:${i}"></i>`).join('')}</div>`;

export function renderHeader(language = 'zh-CN', siteName = '') {
  const c = getHomeCopy(language, siteName);
  const brand = escapeHtml(c.siteName);
  return `<a class="om-skip" href="#om-main">${c.skip}</a><header class="om-header"><div class="om-header-inner">
    <a class="om-brand" href="#om-main" aria-label="${brand}">${brandMark}<span>${brand}</span></a>
    <nav class="om-nav" aria-label="${brand}"><a href="#om-tools">${c.nav[0]}</a><a href="#om-canvas">${c.nav[1]}</a><a href="#om-scenes">${c.nav[2]}</a><a href="/explore" data-app-link>${c.nav[3]}</a></nav>
    <div class="om-header-actions"><button class="om-language" type="button" data-language aria-label="${c.language}">${icon('globe')}<span>${language === 'en-US' ? '中文' : 'EN'}</span></button>${link('/projects', c.enter, 'om-button om-button-small')}<button class="om-menu" type="button" data-menu aria-label="${c.menu}" aria-expanded="false" aria-controls="om-mobile-nav">${icon('menu')}</button></div>
    <nav class="om-mobile-nav" id="om-mobile-nav" aria-label="${brand}" hidden><a href="#om-tools">${c.nav[0]}</a><a href="#om-canvas">${c.nav[1]}</a><a href="#om-scenes">${c.nav[2]}</a><a href="/explore" data-app-link>${c.nav[3]}</a></nav>
  </div></header>`;
}

function renderToolVisual(tool, c, imageUrl, marks) {
  const image = `<img src="${imageUrl}" alt="${escapeHtml(c.prompt)}" loading="lazy" width="1536" height="1024">`;
  if (tool.id === 'chat') return `<div class="om-chat-art"><div class="om-chat-question">${escapeHtml(tool.prompt)}</div><div class="om-chat-answer">${marks.robot}<div><b>${escapeHtml(c.siteName)}</b><p>${escapeHtml(tool.answer)}</p><div class="om-chat-lines" aria-hidden="true"><i></i><i></i><i></i></div></div></div><div class="om-chat-input">${icon('chat')}<span>${escapeHtml(c.connected)}</span>${arrow}</div></div>`;
  if (tool.id === 'music' || tool.id === 'audio') return `<div class="om-sound-art om-sound-art-${tool.id}"><div class="om-record" aria-hidden="true"><div>${marks.logo}</div></div><span class="om-art-label">${escapeHtml(tool.label)}</span>${wave()}<p>${escapeHtml(tool.prompt)}</p></div>`;
  if (tool.id === 'modeling') return `<div class="om-model-art"><div class="om-model-grid"></div><div class="om-polyhedron" aria-hidden="true">${Array.from({length: 4}, (_, i) => `<i style="--face:${i}"></i>`).join('')}</div><span class="om-axis" aria-hidden="true">X <i>Y</i> Z</span><span class="om-art-label">3D / PERSPECTIVE</span></div>`;
  return `<div class="om-image-art ${tool.id === 'video' ? 'om-video-art' : ''}">${image}<span class="om-art-label">${escapeHtml(tool.label)}</span>${tool.id === 'video' ? '<div class="om-film-timeline" aria-hidden="true"><span>00:00</span><i></i><i></i><i></i><i></i><i></i><span>00:05</span></div>' : ''}<div class="om-image-prompt">${icon(tool.id)}<span>${escapeHtml(tool.prompt)}</span></div></div>`;
}

export function renderHome({
  language = 'zh-CN', siteName = '', imageUrl = './home/assets/flower-bloom.jpg',
  logoUrl = defaultLogo, robotUrl = '/robot-avatar.svg',
} = {}) {
  const marks = { logo: mark(logoUrl), robot: mark(robotUrl) };
  const c = getHomeCopy(language, siteName);
  const brand = escapeHtml(c.siteName);
  const photo = escapeHtml(imageUrl);
  return `<main id="om-main" tabindex="-1">
    <section class="om-hero om-container" aria-labelledby="om-hero-title">
      <div class="om-hero-copy"><p class="om-eyebrow"><span class="om-status-dot"></span>${c.eyebrow}</p><h1 id="om-hero-title">${c.headline[0]}<br><em>${c.headline[1]}</em></h1><p class="om-intro">${lines(c.intro)}</p><div class="om-hero-actions">${link('/image', c.start, 'om-button om-button-primary')}<a href="#om-tools" class="om-button om-button-outline">${c.discover}${arrow}</a></div><p class="om-hero-note">${icon('nodes')}${c.heroNote}</p></div>
      <div class="om-hero-art"><div class="om-art-grid" aria-hidden="true"></div><div class="om-art-caption"><span class="om-status-dot"></span>${c.preview}<span>01 — 06</span></div><div class="om-bloom-card"><div class="om-card-top"><span>${icon('image')}${c.visualType}</span><span>✦</span></div><img class="om-hero-image" src="${photo}" alt="${escapeHtml(c.prompt)}" width="1536" height="1024" fetchpriority="high"><div class="om-bloom-caption"><span>${c.visual}</span><span>01 / FLOWER STUDIES</span></div></div><div class="om-prompt-float"><span class="om-float-icon">✦</span><div><small>PROMPT</small><p>${c.prompt}</p></div></div><div class="om-music-float"><span class="om-float-top">${icon('music')}${c.soundType}<span>♪</span></span>${wave()}<p>${c.sound}</p></div><div class="om-canvas-float">${icon('nodes')}${c.connected}<span>↗</span></div></div>
    </section>
    <div class="om-capabilities om-container"><p>${c.capabilities}</p><div>${c.tools.map(tool => `<a href="#om-tools" data-tool-shortcut="${tool.id}">${icon(tool.id)}<span>${tool.name}</span></a>`).join('')}<a href="#om-canvas">${icon('nodes')}<span>${c.nav[1]}</span></a></div></div>
    <section class="om-section om-container" id="om-tools" aria-labelledby="om-tools-title"><div class="om-section-heading"><p class="om-eyebrow">${c.toolsEyebrow}</p><h2 id="om-tools-title">${c.toolsTitle}</h2><p>${c.toolsIntro}</p></div><div class="om-tools-tabs" role="tablist" aria-label="${c.nav[0]}">${c.tools.map(tool => `<button type="button" role="tab" id="om-tab-${tool.id}" aria-controls="om-panel-${tool.id}" aria-selected="${tool.id === 'image'}" tabindex="${tool.id === 'image' ? 0 : -1}" data-tool="${tool.id}">${icon(tool.id)}${tool.name}</button>`).join('')}</div><div class="om-tools-panels">${c.tools.map(tool => `<div class="om-tool-panel" id="om-panel-${tool.id}" role="tabpanel" tabindex="0" aria-labelledby="om-tab-${tool.id}" ${tool.id === 'image' ? '' : 'hidden'}><div class="om-tool-copy"><span class="om-eyebrow">${tool.label}</span><h3>${tool.title}</h3><p>${tool.description}</p><ul>${tool.points.map(point => `<li>${icon('check')}${point}</li>`).join('')}</ul>${link(tool.path, c.toolAction, 'om-button om-button-outline')}</div><div class="om-tool-visual">${renderToolVisual(tool, c, photo, marks)}<span class="om-demo-note">${c.preview}</span></div></div>`).join('')}</div><p class="om-availability">${c.available}</p></section>
    <section class="om-canvas-section" id="om-canvas" aria-labelledby="om-canvas-title"><div class="om-container om-canvas-layout"><div class="om-canvas-copy"><p class="om-eyebrow">${c.canvasEyebrow}</p><h2 id="om-canvas-title">${c.canvasTitle[0]}<br><em>${c.canvasTitle[1]}</em></h2><p>${c.canvasIntro}</p><ul>${c.canvasPoints.map(point => `<li>${icon('check')}${point}</li>`).join('')}</ul>${link('/projects', c.canvasAction, 'om-button om-button-primary')}</div><div class="om-canvas-demo"><div class="om-canvas-toolbar">${icon('nodes')}<span>${c.canvasLabel}</span><span class="om-avatars" aria-hidden="true"><i>J</i><i>M</i><i>+</i></span></div><div class="om-canvas-board"><svg class="om-connections" viewBox="0 0 620 400" preserveAspectRatio="none" aria-hidden="true"><path d="M155 190 C200 190 170 160 225 160M395 160C445 160 400 80 460 80M395 160C445 160 405 305 455 305"/><circle cx="155" cy="190" r="4"/><circle cx="225" cy="160" r="4"/><circle cx="395" cy="160" r="4"/><circle cx="460" cy="80" r="4"/><circle cx="455" cy="305" r="4"/></svg><div class="om-node om-note-node"><span>${icon('chat')}${c.nodeText}</span><p>${lines(c.nodeTextBody)}</p><i>✦ AMBER GARDEN</i></div><div class="om-node om-image-node"><span>${icon('image')}${c.nodeImage}</span><img src="${photo}" alt="${escapeHtml(c.visual)}" loading="lazy" width="1536" height="1024"><small>01 / VISUAL STUDY</small></div><div class="om-node om-video-node"><span>${icon('video')}${c.nodeVideo}</span><img src="${photo}" alt="" loading="lazy" width="1536" height="1024"><div class="om-mini-film" aria-hidden="true">▸ ━━━━━━━</div></div><div class="om-node om-audio-node"><span>${icon('music')}${c.nodeMusic}</span>${wave()}</div><span class="om-canvas-cursor" aria-hidden="true">↖ ${brand}</span></div><div class="om-canvas-bottom"><span>${c.canvasCaption}</span><span>− &nbsp; 100% &nbsp; ＋</span></div></div></div></section>
    <section class="om-section om-container" id="om-scenes" aria-labelledby="om-scenes-title"><div class="om-section-heading"><p class="om-eyebrow">${c.scenesEyebrow}</p><h2 id="om-scenes-title">${c.scenesTitle}</h2></div><div class="om-scenes">${c.scenes.map((scene, i) => `<a class="om-scene om-scene-${i}" href="${scene.link}" data-app-link><div class="om-scene-visual" aria-hidden="true">${i === 0 ? '<div class="om-poster"><span>FLOWER<br>STUDIES.</span><i>FORM / 001</i></div><div class="om-poster-disc"></div>' : i === 1 ? `<div class="om-scene-film"><img src="${photo}" alt="" loading="lazy" width="1536" height="1024"><span>THE AMBER GARDEN</span><i>SCENE 01 &nbsp; / &nbsp; TAKE 01</i></div>` : `<div class="om-scene-record"><span>FEEL<br>THE FORM.</span>${wave()}<i>SOUND STUDY / 03</i></div>`}</div><div class="om-scene-copy"><span class="om-eyebrow">0${i + 1} / ${scene.tags}</span><h3>${scene.name}${arrow}</h3><p>${scene.desc}</p></div></a>`).join('')}</div></section>
    <section class="om-section om-workspace-section om-container" aria-labelledby="om-workspace-title"><div class="om-section-heading"><p class="om-eyebrow">${c.workspaceEyebrow}</p><h2 id="om-workspace-title">${c.workspaceTitle}</h2><p>${c.workspaceIntro}</p></div><div class="om-workspace-grid">${c.workspace.map(item => `<article>${icon(item.icon)}<h3>${item.title}</h3><p>${item.text}</p>${link(item.link, item.action)}</article>`).join('')}</div><div class="om-open-source"><span class="om-code-mark" aria-hidden="true">{ ✦ }</span><div><h3>${c.openTitle}</h3><p>${c.openText}</p><a class="om-text-link" href="https://github.com/modelsell/OpenFlower" target="_blank" rel="noopener noreferrer">${escapeHtml(c.sourceLink)}${arrow}</a></div><div class="om-open-tags">${c.openTags.map(tag => `<span>${tag}</span>`).join('')}</div></div></section>
    <section class="om-faq om-container" aria-labelledby="om-faq-title"><h2 id="om-faq-title">${c.faqTitle}</h2><div>${c.faqs.map(([question, answer]) => `<details><summary>${question}<span aria-hidden="true">+</span></summary><p>${answer}</p></details>`).join('')}</div></section>
    <section class="om-final om-container"><span class="om-final-mark" aria-hidden="true">✦</span><p class="om-eyebrow">MAKE SOMETHING THAT'S YOU.</p><h2>${c.finalTitle}</h2><p>${c.finalIntro}</p>${link('/image', c.start, 'om-button om-button-primary')}</section>
  </main><footer class="om-footer om-container"><div><a class="om-brand" href="#om-main">${marks.logo}<span>${brand}</span></a><p>${c.footer}</p></div><nav aria-label="${brand}">${['/image', '/projects', '/user-center'].map((path, i) => link(path, c.footerLinks[i])).join('')}</nav><span>© ${new Date().getFullYear()} ${brand}</span></footer>`;
}

export function withInvite(path, search = '') {
  const params = new URLSearchParams(search);
  const code = params.get('inVitecode') || params.get('inviteCode');
  if (!code) return path;
  const destination = new URL(path, 'https://openflower.invalid');
  destination.searchParams.set('inVitecode', code);
  return destination.pathname + destination.search + destination.hash;
}

/** Enhance first-party rendered HTML; returns a cleanup function for SPA unmounts. */
export function mountHome(root, { navigate, onLanguageChange } = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  for (const anchor of root.querySelectorAll('a[data-app-link]')) {
    anchor.setAttribute('href', withInvite(anchor.getAttribute('href'), window.location.search));
  }

  function selectTool(id, focus = false) {
    for (const tab of root.querySelectorAll('[data-tool]')) {
      const active = tab.dataset.tool === id;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    }
    for (const panel of root.querySelectorAll('[role="tabpanel"]')) panel.hidden = panel.id !== `om-panel-${id}`;
  }

  function closeMenu() {
    const menu = root.querySelector('#om-mobile-nav');
    if (menu) menu.hidden = true;
    root.querySelector('[data-menu]')?.setAttribute('aria-expanded', 'false');
  }

  root.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest('a, button');
    if (!target) return;
    if (target.hasAttribute('data-tool')) selectTool(target.dataset.tool);
    if (target.hasAttribute('data-tool-shortcut')) selectTool(target.dataset.toolShortcut);
    if (target.hasAttribute('data-language')) onLanguageChange?.();
    if (target.hasAttribute('data-menu')) {
      const menu = root.querySelector('#om-mobile-nav');
      if (menu) {
        menu.hidden = !menu.hidden;
        target.setAttribute('aria-expanded', String(!menu.hidden));
      }
    }
    if (target.tagName === 'A') {
      closeMenu();
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = target.getAttribute('href');
      if (href?.startsWith('#')) {
        const section = root.querySelector(href);
        if (section) {
          event.preventDefault();
          section.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
          if (target.classList.contains('om-skip')) section.focus({ preventScroll: true });
        }
      } else if (target.hasAttribute('data-app-link') && navigate) {
        event.preventDefault();
        navigate(href);
      }
    }
  }, { signal });

  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      const wasOpen = root.querySelector('[data-menu]')?.getAttribute('aria-expanded') === 'true';
      closeMenu();
      if (wasOpen) root.querySelector('[data-menu]')?.focus();
    }
    if (!(event.target instanceof Element) || !event.target.matches('[data-tool]')) return;
    const tabs = [...root.querySelectorAll('[data-tool]')];
    const index = tabs.indexOf(event.target);
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (next !== undefined) { event.preventDefault(); selectTool(tabs[next].dataset.tool, true); }
  }, { signal });
  return () => controller.abort();
}
