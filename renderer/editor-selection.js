/* Selection geometry comes from the visible syntax rows. The textarea still
   handles hit testing, selection direction, clipboard and editing history. */
(() => {
  'use strict';

  function boundary(row, column) {
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let text;
    while ((text = walker.nextNode())) {
      if (column <= text.length) return [text, column];
      column -= text.length;
    }
    return [row, 0];
  }

  class EditorSelection {
    constructor(editor) {
      this.editor = editor;
      this.layer = document.createElement('div');
      this.layer.className = 'editor-selection-layer';
      this.layer.setAttribute('aria-hidden', 'true');
      this.tip = document.createElement('i');
      this.layer.append(this.tip);
      editor.scroller.append(this.layer);
      this.bands = new Map();
      this.motion = matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)');
      this.motion.addEventListener('change', () => { this.reset(); editor.schedule(); });
      const t = editor.textarea;
      for (const name of ['blur', 'compositionstart']) t.addEventListener(name, () => this.reset());
      t.addEventListener('compositionend', () => editor.schedule());
      window.addEventListener('blur', () => this.reset());
      window.addEventListener('focus', () => editor.schedule());
      this.reset();
    }

    reset() {
      this.last = null;
      this.editor.textarea.classList.remove('paint-selection');
      this.layer.hidden = true;
      this.layer.replaceChildren(this.tip);
      this.bands.clear();
    }

    paint(focus, first, last, width, height, layoutChanged) {
      const e = this.editor, t = e.textarea;
      if (document.activeElement !== t || !document.hasFocus() || e.completions.composing ||
          !this.motion.matches || document.documentElement.dataset.motion !== 'on' || !width || !height) {
        if (this.last) this.reset();
        return;
      }

      const old = this.last, start = t.selectionStart, end = t.selectionEnd;
      const forward = t.selectionDirection !== 'backward';
      const scrollX = t.scrollLeft, scrollY = t.scrollTop;
      const stableView = old && !layoutChanged && old.scrollX === scrollX && old.scrollY === scrollY &&
        old.width === width && old.height === height;
      if (stableView && old.start === start && old.end === end && old.forward === forward &&
          old.revision === e.revision) return;

      const view = t.getBoundingClientRect();
      const boxes = new Map();
      let tip = null;
      const range = new Range();
      const row = e.nodes.get(focus.line)?.code;
      if (row) {
        range.setStart(...boundary(row, focus.column));
        range.collapse(true);
        const r = range.getBoundingClientRect();
        const b = r.height ? r : row.getBoundingClientRect();
        tip = { x: b.left - view.left, y: b.top - view.top + (r.height ? 0 : (e.lineHeight - e.options.fontSize) / 2),
          height: r.height || e.options.fontSize };
      }

      if (start !== end) {
        const from = forward ? e.model.locate(start, true) : focus;
        const to = forward ? focus : e.model.locate(end, true);
        for (let line = Math.max(first, from.line); line <= Math.min(last, to.line); line++) {
          const node = e.nodes.get(line).code;
          const a = line === from.line ? from.column : 0;
          const b = line === to.line ? to.column : e.model.row(line).text.length;
          range.setStart(...boundary(node, a));
          range.setEnd(...boundary(node, b));
          const rowTop = node.getBoundingClientRect().top;
          function add(rect, extra = 0) {
            const visual = Math.floor((rect.top + rect.height / 2 - rowTop) / e.lineHeight);
            const y = rowTop - view.top + visual * e.lineHeight;
            if (y >= height || y + e.lineHeight <= 0) return;
            const key = line + '/' + visual;
            const x = rect.left - view.left, right = rect.right - view.left + extra;
            const box = boxes.get(key);
            if (box) { box.x = Math.min(x, box.x); box.right = Math.max(right, box.right); }
            else boxes.set(key, { x, right, y });
          }
          if (a !== b) for (const rect of range.getClientRects()) if (rect.width) add(rect);
          if (line < to.line) {
            range.collapse(false);
            const r = range.getBoundingClientRect();
            if (r.height) add(r, e.options.fontSize / 2);
            else {
              const empty = node.getBoundingClientRect();
              add({ top: empty.top, height: e.lineHeight, left: empty.left, right: empty.left }, e.options.fontSize / 2);
            }
          }
        }
      }

      this.layer.style.width = width + 'px';
      this.layer.style.height = height + 'px';
      this.layer.hidden = false;
      t.classList.add('paint-selection');
      this.layer.classList.toggle('moving', Boolean(stableView));
      this.tip.hidden = !tip;
      if (tip) {
        this.tip.style.transitionDuration = stableView && old.hasTip ? '' : '0ms';
        this.tip.style.transform = 'translate(' + tip.x + 'px,' + tip.y + 'px)';
        this.tip.style.height = tip.height + 'px';
      }

      for (const [key, band] of this.bands) {
        if (boxes.has(key)) continue;
        this.bands.delete(key);
        if (stableView) {
          const exit = band.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 85 });
          exit.onfinish = () => band.remove();
        } else band.remove();
      }
      for (const [key, { x, right, y }] of boxes) {
        let band = this.bands.get(key);
        if (!band) {
          band = document.createElement('b');
          this.layer.append(band);
          this.bands.set(key, band);
          if (stableView) {
            band.style.transformOrigin = forward ? 'left' : 'right';
            band.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
              { duration: 95, easing: 'ease-out' });
          }
        }
        band.style.left = x + 'px';
        band.style.width = Math.max(0, right - x) + 'px';
        band.style.top = y + 'px';
      }
      this.last = { start, end, forward, width, height, scrollX, scrollY, revision: e.revision, hasTip: Boolean(tip) };
    }
  }

  window.EditorSelection = EditorSelection;
})();
