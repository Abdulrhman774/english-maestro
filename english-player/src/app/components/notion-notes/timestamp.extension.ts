import { Node, mergeAttributes } from '@tiptap/core';

export const TimestampNode = Node.create({
  name: 'timestampChip',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      seconds: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute('data-seconds') || 0),
        renderHTML: (attrs) => ({ 'data-seconds': String(attrs['seconds'] ?? 0) }),
      },
      label: {
        default: '00:00',
        parseHTML: (el) => el.getAttribute('data-label') || el.textContent?.replace('⏱', '').trim() || '00:00',
        renderHTML: (attrs) => ({ 'data-label': attrs['label'] ?? '00:00' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-timestamp]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const label = HTMLAttributes['data-label'] || '00:00';
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-timestamp': 'true', contenteditable: 'false' }),
      `⏱ ${label}`,
    ];
  },
});
