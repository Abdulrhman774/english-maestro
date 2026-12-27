import { Node, mergeAttributes } from '@tiptap/core';
import mermaid from 'mermaid';

let mermaidInitialized = false;
let renderCounter = 0;

function ensureMermaidInit() {
  if (mermaidInitialized) return;
  mermaidInitialized = true;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'loose',
    fontFamily: 'Inter, Cairo, sans-serif',
  });
}

const DEFAULT_DIAGRAM = `flowchart TD
    A["Client (Browser / Mobile / API Consumer)"] -->|HTTP Request| B["Server (ASP.NET Core)"]
    B -->|HTTP Response| C["Client receives the Response"]`;

export const MermaidBlockNode = Node.create({
  name: 'mermaidBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      code: {
        default: DEFAULT_DIAGRAM,
        parseHTML: (el) => el.getAttribute('data-code') || el.textContent?.trim() || DEFAULT_DIAGRAM,
        renderHTML: (attrs) => ({ 'data-code': attrs['code'] || DEFAULT_DIAGRAM }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-mermaid-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-mermaid-block': 'true' })];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      ensureMermaidInit();

      const wrapper = document.createElement('div');
      wrapper.className = 'notion-mermaid-wrapper';
      wrapper.contentEditable = 'false';

      const bar = document.createElement('div');
      bar.className = 'notion-mermaid-bar';

      const title = document.createElement('span');
      title.className = 'notion-mermaid-title';
      title.textContent = '📊 Diagram (Mermaid)';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'notion-code-copy';
      toggleBtn.textContent = '✏️ Edit';

      bar.appendChild(title);
      bar.appendChild(toggleBtn);

      const preview = document.createElement('div');
      preview.className = 'notion-mermaid-preview';

      const textarea = document.createElement('textarea');
      textarea.className = 'notion-mermaid-editor';
      textarea.rows = 6;
      textarea.spellcheck = false;
      textarea.style.display = 'none';

      let currentCode = String(node.attrs['code'] || DEFAULT_DIAGRAM);
      textarea.value = currentCode;
      let editing = false;

      const renderSvg = async (code: string) => {
        const isLight =
          document.documentElement.getAttribute('data-theme') === 'light' ||
          document.documentElement.getAttribute('data-theme') === 'crimson-light';
        mermaid.initialize({
          startOnLoad: false,
          theme: isLight ? 'default' : 'dark',
          securityLevel: 'loose',
          fontFamily: 'Inter, Cairo, sans-serif',
        });

        try {
          const id = `mmd_${Date.now()}_${++renderCounter}`;
          const { svg } = await mermaid.render(id, code.trim() || DEFAULT_DIAGRAM);
          preview.innerHTML = svg;
        } catch (err) {
          preview.innerHTML = `<div class="mermaid-err">Diagram syntax error: ${(err as Error).message}</div>`;
        }
      };

      toggleBtn.addEventListener('click', () => {
        editing = !editing;
        if (editing) {
          textarea.value = currentCode;
          textarea.style.display = 'block';
          preview.style.display = 'none';
          toggleBtn.textContent = '👁️ Preview';
          textarea.focus();
        } else {
          currentCode = textarea.value;
          textarea.style.display = 'none';
          preview.style.display = 'flex';
          toggleBtn.textContent = '✏️ Edit';
          const pos = typeof getPos === 'function' ? getPos() : undefined;
          if (typeof pos === 'number') {
            editor.view.dispatch(
              editor.view.state.tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                code: currentCode,
              })
            );
          }
          renderSvg(currentCode);
        }
      });

      wrapper.appendChild(bar);
      wrapper.appendChild(preview);
      wrapper.appendChild(textarea);

      renderSvg(currentCode);

      return {
        dom: wrapper,
        ignoreMutation: () => true,
        stopEvent: (e) => e.target === textarea || e.target === toggleBtn,
      };
    };
  },
});
