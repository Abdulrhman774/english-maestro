import { marked } from 'marked';

/**
 * Detects whether pasted plain text contains Markdown structure
 * (such as ChatGPT responses with headings, GFM tables, fenced code, lists, or dividers).
 */
export function looksLikeMarkdown(text: string): boolean {
  if (!text || text.trim().length < 3) return false;
  if (/^#[\w-]+\s*\{/m.test(text.trim())) return false;
  return (
    /^#{1,6}\s+.+/m.test(text) ||
    /```[\s\S]*?```/.test(text) ||
    /^\|.+\|\s*\n\|[\s:|-]+\|/m.test(text) ||
    /^\s*[-*+]\s+.+/m.test(text) ||
    /^\s*\d+\.\s+.+/m.test(text) ||
    /^\s*>\s+.+/m.test(text) ||
    /\*\*[^*\n]+\*\*/.test(text)
  );
}

/**
 * Checks whether pasted HTML comes from a rich web app (like ChatGPT) containing
 * inline <style> tags, <svg> icons, or UI <button> elements that TipTap would mangle.
 */
export function needsHtmlCleanup(html: string): boolean {
  if (!html) return false;
  return /<svg\b|<style\b|<button\b|chatgpt-mermaid/i.test(html);
}

/**
 * Cleans rich HTML pasted from ChatGPT / browsers by stripping
 * <style>, <script>, <svg>, and UI <button> ("Copy code") elements.
 */
export function cleanPastedHtml(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.querySelectorAll('style, script, svg, button, noscript').forEach((el) => el.remove());
  return doc.body.innerHTML;
}

/**
 * Converts ChatGPT / GitHub-Flavored Markdown (headings, tables, code blocks, lists, dividers)
 * into clean HTML ready for TipTap WYSIWYG insertion.
 */
export function markdownToTipTapHtml(md: string): string {
  return marked.parse(md, {
    gfm: true,
    breaks: false,
    async: false,
  }) as string;
}
