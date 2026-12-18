// Included only on pages built with --web-module. Share the compiled code,
// never the instance, memory, input buffers or outstanding work.
function registerWebComponents(doc) {
  if (!globalThis.customElements || !Element.prototype.attachShadow) return;
  for (const template of doc.querySelectorAll('template[data-zan-module]')) {
    const tag = template.dataset.zanModule;
    const url = new URL(template.dataset.wasm, import.meta.url);
    let compiled;
    async function compile() {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${tag}: HTTP ${response.status}`);
      if (WebAssembly.compileStreaming && response.headers.get('content-type')?.toLowerCase() === 'application/wasm') {
        return WebAssembly.compileStreaming(response);
      }
      return WebAssembly.compile(await response.arrayBuffer());
    }
    if (customElements.get(tag)) {
      console.warn('Already registered WebComponent', tag);
      continue;
    }
    customElements.define(tag, class extends HTMLElement {
      connectedCallback() {
        if (this.session || this.visibility) return;
        if (!this.shadowRoot) this.attachShadow({mode: 'open'});
        this.shadowRoot.replaceChildren(doc.createElement('slot'));
        this.dataset.zan = 'idle';
        this.addEventListener('click', this.activate);
        const mode = this.getAttribute('loading');
        if (mode === 'manual') return;
        if (mode === 'lazy' && globalThis.IntersectionObserver) {
          this.visibility = new IntersectionObserver((entries, observer) => {
            if (this.visibility === observer && entries.some(entry => entry.isIntersecting)) this.load();
          });
          this.visibility.observe(this);
        } else this.load();
      }
      activate(event) {
        if (event.target.closest('[data-zan-load]')) this.load();
      }
      stopObserving() {
        this.visibility?.disconnect();
        this.visibility = null;
      }
      disconnectedCallback() {
        this.removeEventListener('click', this.activate);
        this.stopObserving();
        this.dispose();
      }
      dispose() {
        const session = this.session;
        if (!session) return;
        this.session = null;
        session.dead = true;
        for (const clean of session.cleanup) clean();
        this.shadowRoot.replaceChildren(doc.createElement('slot'));
        this.dataset.zan = 'idle';
        session.unmount?.();
      }
      async load() {
        if (!this.isConnected || this.session) return;
        this.stopObserving();
        this.dataset.zan = 'loading';
        const session = this.session = {
          dead: false, cleanup: [],
          emit: value => queueMicrotask(() => {
            if (!session.dead) this.dispatchEvent(new CustomEvent('message', {detail: value}));
          }),
          attach: (dispatch, render) => {
            const parameter = name => dispatch(0, name.slice(6) + '\n' + (this.getAttribute(name) ?? ''));
            for (const {name} of this.attributes) if (name.startsWith('param-')) parameter(name);
            dispatch(0, '+');
            session.unmount = () => dispatch(0, '-');
            const observer = new MutationObserver(records => {
              if (session.dead) return;
              const changed = new Set(records.map(r => r.attributeName).filter(n => n.startsWith('param-')));
              if (!changed.size) return;
              for (const name of changed) parameter(name);
              render();
            });
            observer.observe(this, {attributes: true});
            session.cleanup.push(() => observer.disconnect());
            render();
          },
        };
        try {
          if (!compiled) compiled = compile().catch(error => { compiled = undefined; throw error; });
          const module = await compiled;
          if (session.dead) return;
          this.shadowRoot.replaceChildren(template.content.cloneNode(true));
          await mount(this.shadowRoot, module, session);
          if (!session.dead) this.dataset.zan = 'ready';
        } catch (error) {
          if (session.dead) return;
          this.dispose();
          this.dataset.zan = 'error';
          console.warn('Zan Web component unavailable', tag, error);
        }
      }
    });
  }
}
