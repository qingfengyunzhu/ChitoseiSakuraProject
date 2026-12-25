/**
 * Shared Safe Markdown Renderer, Built-in Emoji Picker & Alias Alphabetical Sorter
 * Used by BBS (Posts & Replies), Contacts DM Chat, and Admin Console.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMarkdown(escaped: string): string {
  // Protect inline code spans first
  const codeSpans: string[] = [];
  let text = escaped.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeSpans.push(`<code class="md-inline-code">${code}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });

  // Safe links [label](https://... or http://...)
  text = text.replace(
    /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_m, label, url) =>
      `<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`,
  );

  // Bold + italic, bold, italic, strikethrough
  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  text = text.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

  // Restore inline code spans
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeSpans[Number(i)] || "");
  return text;
}

/**
 * Renders safe Markdown with full HTML-escaping first (zero XSS risk).
 * Preserves NGA-style `> 引用 #N ...` callout headers alongside standard Markdown.
 */
export function renderSafeMarkdown(rawText: string): string {
  const normalized = (rawText || "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block ```
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      out.push(`<pre class="md-code-block"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      out.push(`<hr class="md-hr" />`);
      i += 1;
      continue;
    }

    // Heading (# / ## / ###)
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = Math.min(3, hMatch[1].length);
      out.push(`<h${level + 2} class="md-h md-h${level}">${renderInlineMarkdown(escapeHtml(hMatch[2].trim()))}</h${level + 2}>`);
      i += 1;
      continue;
    }

    // Blockquote (`> `)
    if (line.startsWith("> ") || line === ">") {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith("> ") || lines[i] === ">")) {
        qLines.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      const joined = qLines.join("\n").trim();
      if (joined) {
        const match = joined.match(/^(引用\s*#\d+[^：:]*[：:])\s*([\s\S]*)$/);
        if (match) {
          const head = escapeHtml(match[1]);
          const body = renderInlineMarkdown(escapeHtml(match[2].trim())).replace(/\n/g, "<br />");
          out.push(
            `<blockquote class="nga-quote-block"><div class="nga-quote-head">${head}</div>${
              body ? `<p class="nga-quote-excerpt">${body}</p>` : ""
            }</blockquote>`,
          );
        } else {
          out.push(
            `<blockquote class="nga-quote-block"><p class="nga-quote-excerpt">${renderInlineMarkdown(
              escapeHtml(joined),
            ).replace(/\n/g, "<br />")}</p></blockquote>`,
          );
        }
      }
      continue;
    }

    // Unordered list (- / * / •)
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const txt = lines[i].replace(/^\s*[-*•]\s+/, "");
        items.push(`<li>${renderInlineMarkdown(escapeHtml(txt))}</li>`);
        i += 1;
      }
      out.push(`<ul class="md-list">${items.join("")}</ul>`);
      continue;
    }

    // Ordered list (1. ...)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const txt = lines[i].replace(/^\s*\d+\.\s+/, "");
        items.push(`<li>${renderInlineMarkdown(escapeHtml(txt))}</li>`);
        i += 1;
      }
      out.push(`<ol class="md-list md-olist">${items.join("")}</ol>`);
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Normal paragraph (group consecutive plain lines)
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^\s*(?:---|\*\*\*|___)\s*$/.test(lines[i]) &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !(lines[i].startsWith("> ") || lines[i] === ">") &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      pLines.push(renderInlineMarkdown(escapeHtml(lines[i])));
      i += 1;
    }
    if (pLines.length > 0) {
      out.push(`<div class="nga-floor-paragraph md-para">${pLines.join("<br />")}</div>`);
    }
  }

  return out.join("");
}

export const EMOJI_GROUPS: ReadonlyArray<{ label: string; items: readonly string[] }> = [
  {
    label: "表情",
    items: [
      "😀", "😄", "😆", "🥹", "😊", "🥰", "😍", "🤩",
      "😋", "😜", "🤔", "🫡", "😮", "😳", "🥺", "😭",
      "😤", "😡", "😱", "😴", "🤯", "🫠", "😎", "🥳",
    ],
  },
  {
    label: "手势",
    items: [
      "👍", "👎", "👏", "🙌", "🤝", "🙏", "✌️", "🤟",
      "🫶", "👌", "💪", "👋", "🎉", "✨", "🔥", "💯",
    ],
  },
  {
    label: "校园",
    items: [
      "🌸", "🏫", "📚", "✏️", "🎨", "📷", "🎸", "🎹",
      "🥁", "🎵", "☕", "🍵", "🍰", "🍙", "🍜", "⭐",
      "🌙", "☀️", "🌧️", "❄️", "🌈", "❤️", "💙", "💛",
    ],
  },
];

/** Inserts text at the current cursor / selection of a textarea (or wraps selection). */
export function insertIntoTextarea(
  ta: HTMLTextAreaElement,
  prefix: string,
  suffix = "",
  placeholder = "",
): void {
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end) || placeholder;
  const nextVal = ta.value.slice(0, start) + prefix + selected + suffix + ta.value.slice(end);
  ta.value = nextVal;
  const selStart = start + prefix.length;
  const selEnd = selStart + selected.length;
  ta.focus();
  ta.setSelectionRange(selStart, selEnd);
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Renders a reusable compact Markdown + Emoji toolbar HTML (emoji drawer is rendered inline separately) */
export function buildMdToolbarHtml(prefixId: string, includeMdButtons = true): string {
  return `
    <div class="md-toolbar" data-md-toolbar="${prefixId}">
      ${
        includeMdButtons
          ? `
        <button type="button" class="md-tb-btn" data-md-act="bold" title="加粗 (**文字**)"><b>B</b></button>
        <button type="button" class="md-tb-btn" data-md-act="italic" title="斜体 (*文字*)"><i>I</i></button>
        <button type="button" class="md-tb-btn" data-md-act="strike" title="删除线 (~~文字~~)"><s>S</s></button>
        <button type="button" class="md-tb-btn" data-md-act="code" title="行内代码 (\`代码\`)">&lt;/&gt;</button>
        <button type="button" class="md-tb-btn" data-md-act="quote" title="引用 (> 文字)">❝</button>
        <button type="button" class="md-tb-btn" data-md-act="list" title="无序列表 (- 项目)">•</button>
      `
          : ""
      }
      <button type="button" class="md-tb-btn md-emoji-trigger" data-emoji-toggle="${prefixId}" aria-expanded="false" title="展开/收起 Emoji 表情">😊 表情</button>
    </div>
  `;
}

/**
 * Renders an inline collapsible Emoji tray placed directly between textarea and image/action row
 * so it never clips on Web dialogs, Desktop client, or Mobile screens.
 */
export function buildEmojiDrawerHtml(prefixId: string): string {
  return `
    <div class="emoji-inline-drawer" data-emoji-pop="${prefixId}" hidden>
      ${EMOJI_GROUPS.map(
        (g) => `
        <div class="emoji-group-title">${g.label}</div>
        <div class="emoji-grid">
          ${g.items
            .map((em) => `<button type="button" class="emoji-cell" data-emoji-val="${em}">${em}</button>`)
            .join("")}
        </div>
      `,
      ).join("")}
    </div>
  `;
}

/** Wires a Markdown + inline Emoji drawer to a target textarea inside `scopeEl`. */
export function bindMdToolbar(
  scopeEl: HTMLElement,
  prefixId: string,
  textarea: HTMLTextAreaElement,
): void {
  const bar = scopeEl.querySelector<HTMLElement>(`[data-md-toolbar="${prefixId}"]`);
  if (!bar) return;

  bar.querySelectorAll<HTMLButtonElement>("[data-md-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.mdAct;
      if (act === "bold") insertIntoTextarea(textarea, "**", "**", "加粗文字");
      else if (act === "italic") insertIntoTextarea(textarea, "*", "*", "斜体文字");
      else if (act === "strike") insertIntoTextarea(textarea, "~~", "~~", "删除文字");
      else if (act === "code") insertIntoTextarea(textarea, "`", "`", "代码");
      else if (act === "quote") insertIntoTextarea(textarea, "\n> ", "", "引用内容");
      else if (act === "list") insertIntoTextarea(textarea, "\n- ", "", "列表项");
    });
  });

  const toggleBtn = bar.querySelector<HTMLButtonElement>(`[data-emoji-toggle="${prefixId}"]`);
  const drawer = scopeEl.querySelector<HTMLElement>(`[data-emoji-pop="${prefixId}"]`);
  if (!toggleBtn || !drawer) return;

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const nextOpen = drawer.hidden;
    drawer.hidden = !nextOpen;
    toggleBtn.classList.toggle("active", nextOpen);
    toggleBtn.setAttribute("aria-expanded", String(nextOpen));
  });

  drawer.querySelectorAll<HTMLButtonElement>("[data-emoji-val]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const val = btn.dataset.emojiVal || "";
      if (val) insertIntoTextarea(textarea, val);
    });
  });
}

const zhAlphaCollator = new Intl.Collator(["zh-Hans-CN-u-co-pinyin", "zh-CN", "en"], {
  sensitivity: "base",
  numeric: true,
});

/**
 * Sorts members by 群友别称 (fallback to nickname) in A–Z alphabetical/pinyin order.
 */
export function compareByAliasAlpha(
  aliasA: string | undefined,
  fallbackA: string,
  aliasB: string | undefined,
  fallbackB: string,
): number {
  const ka = (aliasA || "").trim() || (fallbackA || "").trim();
  const kb = (aliasB || "").trim() || (fallbackB || "").trim();
  const cmp = zhAlphaCollator.compare(ka, kb);
  if (cmp !== 0) return cmp;
  return zhAlphaCollator.compare(fallbackA || "", fallbackB || "");
}
