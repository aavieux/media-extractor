// Media Extractor picker. Injected into the page by background.js.
// Hover highlights the image under the cursor; click opens the original in a new tab.
// Shift+click opens it and keeps picking. Esc stops.
(() => {
  // Injected a second time on the same page: that means "stop".
  if (window.__mediaExtractor) {
    window.__mediaExtractor.stop();
    return;
  }

  const IMG_EXT = /\.(jpe?g|jfif|png|gif|webp|avif|bmp|svg|tiff?|heic)(?=[?#]|$)/i;

  // Attributes sites use for the big version of an image (lightboxes, zoom plugins).
  const FULL_ATTRS = ['data-original', 'data-full', 'data-full-src', 'data-fullsrc', 'data-full-url', 'data-large',
    'data-large-src', 'data-large-file', 'data-orig', 'data-orig-file', 'data-hi-res', 'data-hires', 'data-highres',
    'data-zoom-image', 'data-zoom-src', 'data-zoom'];
  // Attributes lazy-loading scripts use before they fill in src.
  const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-lazy', 'data-url'];
  const SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset'];

  const abs = (u) => {
    if (!u) return null;
    try { return new URL(u.trim(), document.baseURI).href; } catch { return null; }
  };
  // Tiny data: URLs are almost always 1x1 placeholders left by lazy loaders.
  const isPlaceholder = (u) => u.startsWith('data:') && u.length < 1000;

  // ---------- Finding the image ----------

  // "a.jpg 400w, b.jpg 1200w" -> [{url, score}]. Split on ", " so commas inside
  // URLs (common on image CDNs) survive.
  function parseSrcset(srcset, baseWidth) {
    if (!srcset) return [];
    return srcset.split(/,\s+/).map((part) => {
      const [url, d = '1x'] = part.trim().split(/\s+/);
      const n = parseFloat(d) || 1;
      return { url: abs(url), score: d.endsWith('w') ? n : n * baseWidth };
    }).filter((c) => c.url);
  }

  function bestFromImg(img) {
    const width = img.naturalWidth || img.width || 1;
    const cands = [];

    // A link around the image that points to an image file is usually the full-size original.
    const link = img.closest('a[href]');
    if (link && IMG_EXT.test(link.href)) cands.push({ url: link.href, score: Infinity });

    for (const a of FULL_ATTRS) {
      const u = abs(img.getAttribute(a));
      if (u) cands.push({ url: u, score: 1e9 });
    }
    cands.push(...parseSrcset(img.getAttribute('srcset'), width));
    for (const a of SRCSET_ATTRS) cands.push(...parseSrcset(img.getAttribute(a), width));
    const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null;
    if (picture) {
      for (const s of picture.querySelectorAll('source')) {
        cands.push(...parseSrcset(s.getAttribute('srcset') || s.getAttribute('data-srcset'), width));
      }
    }
    for (const a of LAZY_ATTRS) {
      const u = abs(img.getAttribute(a));
      if (u) cands.push({ url: u, score: width });
    }
    if (img.currentSrc || img.src) cands.push({ url: img.currentSrc || img.src, score: width });

    return pickBest(cands);
  }

  function pickBest(cands) {
    const real = cands.filter((c) => c.url && !isPlaceholder(c.url));
    const pool = real.length ? real : cands.filter((c) => c.url);
    let best = null;
    for (const c of pool) if (!best || c.score > best.score) best = c;
    return best?.url || null;
  }

  function fromBackground(el) {
    for (const pseudo of [null, '::before', '::after']) {
      const bg = getComputedStyle(el, pseudo).backgroundImage;
      if (!bg || bg === 'none') continue;
      const urls = [...bg.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((m) => abs(m[2])).filter(Boolean);
      const real = urls.filter((u) => !isPlaceholder(u));
      if (real.length) return real[real.length - 1]; // image-set() usually lists the largest last
    }
    return null;
  }

  // The image an element itself shows, if any.
  function mediaOf(el) {
    switch (el.tagName) {
      case 'IMG': return bestFromImg(el);
      case 'PICTURE': { const img = el.querySelector('img'); return img ? bestFromImg(img) : null; }
      case 'VIDEO': return abs(el.getAttribute('poster'));
      case 'image': return abs(el.href?.baseVal || el.getAttribute('href') || el.getAttribute('xlink:href'));
      case 'CANVAS':
        try { return el.width && el.height ? el.toDataURL('image/png') : null; } catch { return null; } // tainted canvas
      case 'INPUT': return el.type === 'image' ? abs(el.src) : null;
    }
    return fromBackground(el);
  }

  // elementsFromPoint, also looking inside open shadow roots (web components).
  function elementsAt(x, y) {
    const out = [];
    const walk = (root) => {
      for (const el of root.elementsFromPoint(x, y)) {
        if (out.includes(el) || el === host) continue;
        if (el.shadowRoot && el.shadowRoot !== root) walk(el.shadowRoot);
        out.push(el);
      }
    };
    walk(document);
    return out;
  }

  const contains = (r, x, y) => r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

  function findAt(x, y) {
    const stack = elementsAt(x, y);
    // 1. Top to bottom through everything under the cursor. This sees through
    //    transparent overlays that sites put over photos to stop saving.
    for (const el of stack) {
      if (el === document.documentElement || el === document.body) continue;
      const url = mediaOf(el);
      if (url) return { el, url };
    }
    // 2. Images that ignore the mouse (pointer-events: none) never show up in
    //    the stack, so look inside the hovered elements for one under the cursor.
    for (const el of stack.slice(0, 8)) {
      for (const m of el.querySelectorAll('img, picture, video[poster], svg image, canvas')) {
        if (!contains(m.getBoundingClientRect(), x, y)) continue;
        const url = mediaOf(m);
        if (url) return { el: m, url };
      }
    }
    return null;
  }

  // ---------- Getting the original size ----------

  // Many sites serve a resized copy whose URL says so. These rules undo that.
  // Each guess is only used if it actually loads.
  function upgrades(url) {
    const out = [];
    let u;
    try { u = new URL(url); } catch { return out; }
    const h = u.hostname;

    if (h === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) {
      u.searchParams.set('name', 'orig'); out.push(u.href);
    } else if (h === 'i.pinimg.com') {
      out.push(url.replace(/\/\d+x\d*\//, '/originals/'));
    } else if (h === 'preview.redd.it' || h === 'external-preview.redd.it') {
      if (h === 'preview.redd.it') out.push(`https://i.redd.it${u.pathname}`);
    } else if (/(^|\.)googleusercontent\.com$/.test(h) && !u.search) {
      out.push(url.replace(/=[\w-]+$/, '=s0'));
    } else if (h === 'cdn.shopify.com' || u.pathname.includes('/cdn/shop/')) {
      const v = new URL(url.replace(/_(\d+x\d*|\d*x\d+)(@\dx)?(?=\.\w+(\?|$))/, ''));
      ['width', 'height', 'crop'].forEach((p) => v.searchParams.delete(p));
      out.push(v.href);
    }
    // WordPress and many CMSs: photo-300x200.jpg is a resized copy of photo.jpg.
    const sized = url.replace(/-\d{2,5}x\d{2,5}(\.(?:jpe?g|png|gif|webp|avif))(?=[?#]|$)/i, '$1');
    if (sized !== url) out.push(sized);

    return [...new Set(out)].filter((x) => x !== url);
  }

  const loads = (url) => new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve(false), 4000);
    img.onload = () => { clearTimeout(t); resolve(img.naturalWidth > 0); };
    img.onerror = () => { clearTimeout(t); resolve(false); };
    img.src = url;
  });

  async function original(url) {
    for (const guess of upgrades(url)) if (await loads(guess)) return guess;
    return url;
  }

  async function open(url) {
    if (url.startsWith('blob:')) {
      // blob: URLs only work inside this page, so turn it into data first.
      const blob = await (await fetch(url)).blob();
      url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    }
    if (url.startsWith('data:')) return chrome.runtime.sendMessage({ type: 'open-data', url });
    chrome.runtime.sendMessage({ type: 'open', url: await original(url) });
  }

  // ---------- The on-screen picker ----------

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `<style>
    .box{position:fixed;border:3px solid #2347E8;background:rgba(35,71,232,.12);box-shadow:0 0 0 1px #fff;display:none;transition:all .06s}
    .tip{position:fixed;max-width:340px;padding:6px 10px;background:#12192B;color:#fff;font:600 12px/1.35 system-ui,sans-serif;
         border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:none}
    .tip small{display:block;font-weight:400;opacity:.75}
  </style><div class="box"></div><div class="tip"></div>`;
  const box = shadow.querySelector('.box');
  const tip = shadow.querySelector('.tip');
  const cursor = document.createElement('style');
  cursor.textContent = '*{cursor:crosshair!important}';

  let found = null;
  let mouse = null;
  let frame = 0;

  function label(url) {
    if (url.startsWith('data:')) return 'Embedded image';
    try {
      const u = new URL(url);
      return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname);
    } catch { return url; }
  }

  function render() {
    frame = 0;
    if (!mouse) return;
    const { x, y } = mouse;
    found = findAt(x, y);
    if (found) {
      const r = found.el.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width}px`, height: `${r.height}px` });
      const img = found.el.tagName === 'IMG' ? found.el : null;
      const size = img?.naturalWidth ? `${img.naturalWidth}×${img.naturalHeight} shown · ` : '';
      tip.innerHTML = '';
      tip.append(label(found.url));
      const s = document.createElement('small');
      s.textContent = `${size}Click to open · Shift+click keeps picking · Esc to stop`;
      tip.append(s);
    } else {
      box.style.display = 'none';
      tip.textContent = 'No image here';
    }
    tip.style.display = 'block';
    const tx = Math.min(x + 16, innerWidth - tip.offsetWidth - 8);
    const ty = y + 20 + tip.offsetHeight > innerHeight ? y - tip.offsetHeight - 12 : y + 20;
    Object.assign(tip.style, { left: `${Math.max(8, tx)}px`, top: `${ty}px` });
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
  const onMove = (e) => { mouse = { x: e.clientX, y: e.clientY }; schedule(); };

  // Swallow presses so the page doesn't follow links or open its own lightbox.
  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const onClick = (e) => {
    block(e);
    mouse = { x: e.clientX, y: e.clientY };
    const hit = findAt(mouse.x, mouse.y);
    if (!hit) return;
    open(hit.url).catch((err) => console.warn('Media Extractor:', err));
    if (!e.shiftKey) stop();
  };
  const onKey = (e) => { if (e.key === 'Escape') { block(e); stop(); } };

  const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick', 'contextmenu'];

  function start() {
    document.documentElement.append(host);
    (document.head || document.documentElement).append(cursor);
    addEventListener('mousemove', onMove, true);
    addEventListener('scroll', schedule, true);
    addEventListener('click', onClick, true);
    addEventListener('keydown', onKey, true);
    PRESS.forEach((t) => addEventListener(t, block, true));
    chrome.runtime.sendMessage({ type: 'state', active: true });
  }

  function stop() {
    host.remove();
    cursor.remove();
    removeEventListener('mousemove', onMove, true);
    removeEventListener('scroll', schedule, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    PRESS.forEach((t) => removeEventListener(t, block, true));
    if (frame) cancelAnimationFrame(frame);
    delete window.__mediaExtractor;
    chrome.runtime.sendMessage({ type: 'state', active: false });
  }

  window.__mediaExtractor = { stop, findAt, upgrades };
  start();
})();
