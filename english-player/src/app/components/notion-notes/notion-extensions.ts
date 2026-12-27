import { Node, mergeAttributes } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';

/**
 * Clickable Wiki-Link chip pointing to another Notion NotePage across any lecture.
 */
export const WikiLinkNode = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      pageId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-page-id') || '',
        renderHTML: (attrs) => ({ 'data-page-id': attrs['pageId'] || '' }),
      },
      lectureId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-lecture-id') || '',
        renderHTML: (attrs) => ({ 'data-lecture-id': attrs['lectureId'] || '' }),
      },
      title: {
        default: 'Linked Note',
        parseHTML: (el) => el.getAttribute('data-title') || el.textContent?.trim() || 'Linked Note',
        renderHTML: (attrs) => ({ 'data-title': attrs['title'] || 'Linked Note' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wiki-link]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const title = HTMLAttributes['data-title'] || 'Linked Note';
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-wiki-link': 'true', contenteditable: 'false' }),
      `🔗 ${title}`,
    ];
  },
});

/**
 * Collapsible Notion-style Toggle Block (great for Q&A and Active Recall).
 */
export const ToggleBlockNode = Node.create({
  name: 'toggleBlock',
  group: 'block',
  content: 'block+',

  addAttributes() {
    return {
      summary: {
        default: 'Toggle Question / Heading...',
        parseHTML: (el) => el.getAttribute('data-summary') || 'Toggle Question / Heading...',
        renderHTML: (attrs) => ({ 'data-summary': attrs['summary'] || 'Toggle Question / Heading...' }),
      },
      open: {
        default: true,
        parseHTML: (el) => el.getAttribute('data-open') !== 'false',
        renderHTML: (attrs) => ({ 'data-open': attrs['open'] ? 'true' : 'false' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-toggle-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-toggle-block': 'true' }), 0];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'notion-toggle-block';
      dom.setAttribute('data-toggle-block', 'true');
      dom.setAttribute('data-open', node.attrs['open'] ? 'true' : 'false');

      const header = document.createElement('div');
      header.className = 'notion-toggle-header';
      header.contentEditable = 'false';

      const arrow = document.createElement('button');
      arrow.type = 'button';
      arrow.className = 'notion-toggle-arrow';
      arrow.textContent = node.attrs['open'] ? '▾' : '▸';

      const summaryInput = document.createElement('input');
      summaryInput.type = 'text';
      summaryInput.className = 'notion-toggle-summary';
      summaryInput.dir = 'auto';
      summaryInput.value = node.attrs['summary'] || '';
      summaryInput.placeholder = 'Write a question or toggle heading...';

      const contentDOM = document.createElement('div');
      contentDOM.className = 'notion-toggle-content';
      contentDOM.style.display = node.attrs['open'] ? 'block' : 'none';

      let currentOpen = Boolean(node.attrs['open']);

      arrow.addEventListener('click', (e) => {
        e.preventDefault();
        currentOpen = !currentOpen;
        arrow.textContent = currentOpen ? '▾' : '▸';
        contentDOM.style.display = currentOpen ? 'block' : 'none';
        dom.setAttribute('data-open', currentOpen ? 'true' : 'false');
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number') {
          editor.view.dispatch(
            editor.view.state.tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              summary: summaryInput.value,
              open: currentOpen,
            })
          );
        }
      });

      summaryInput.addEventListener('input', () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number') {
          editor.view.dispatch(
            editor.view.state.tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              summary: summaryInput.value,
              open: currentOpen,
            })
          );
        }
      });

      header.appendChild(arrow);
      header.appendChild(summaryInput);
      dom.appendChild(header);
      dom.appendChild(contentDOM);

      return {
        dom,
        contentDOM,
        ignoreMutation: (mutation) =>
          mutation.target === summaryInput ||
          mutation.target === arrow ||
          mutation.target === header,
      };
    };
  },
});

const CODE_LANGUAGES = [
  'csharp',
  'typescript',
  'javascript',
  'json',
  'sql',
  'xml',
  'bash',
  'css',
  'plaintext',
];

/**
 * Enhanced CodeBlockLowlight with a Notion-style header bar (Language Selector + 1-click Copy).
 */
export const EnhancedCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'notion-code-wrapper';

      const bar = document.createElement('div');
      bar.className = 'notion-code-bar';
      bar.contentEditable = 'false';

      const langSelect = document.createElement('select');
      langSelect.className = 'notion-code-lang';
      for (const lang of CODE_LANGUAGES) {
        const opt = document.createElement('option');
        opt.value = lang;
        opt.textContent = lang.toUpperCase();
        langSelect.appendChild(opt);
      }
      langSelect.value = node.attrs['language'] || 'csharp';

      langSelect.addEventListener('change', () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number') {
          editor.view.dispatch(
            editor.view.state.tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              language: langSelect.value,
            })
          );
        }
      });

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'notion-code-copy';
      copyBtn.textContent = '📋 Copy';

      const pre = document.createElement('pre');
      const code = document.createElement('code');
      pre.appendChild(code);

      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(code.textContent || '');
          copyBtn.textContent = '✓ Copied!';
          setTimeout(() => (copyBtn.textContent = '📋 Copy'), 1600);
        } catch {
          copyBtn.textContent = 'Copy failed';
        }
      });

      bar.appendChild(langSelect);
      bar.appendChild(copyBtn);
      wrapper.appendChild(bar);
      wrapper.appendChild(pre);

      return {
        dom: wrapper,
        contentDOM: code,
        ignoreMutation: (mutation) => bar.contains(mutation.target),
      };
    };
  },
});
