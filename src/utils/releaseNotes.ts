export type ReleaseSectionKind = "added" | "changed" | "fixed" | "other";

export interface ReleaseNoteSection {
  heading: string | null;
  kind: ReleaseSectionKind;
  items: string[];
  paragraphs: string[];
}

function classifyHeading(heading: string): ReleaseSectionKind {
  const lower = heading.toLowerCase();
  if (
    lower.includes("dodano") ||
    lower.includes("added") ||
    lower.includes("nowo") ||
    lower.includes("new") ||
    lower.includes("feature")
  ) {
    return "added";
  }
  if (
    lower.includes("poprawiono") ||
    lower.includes("fixed") ||
    lower.includes("fix") ||
    lower.includes("bug")
  ) {
    return "fixed";
  }
  if (
    lower.includes("zmieniono") ||
    lower.includes("changed") ||
    lower.includes("improved")
  ) {
    return "changed";
  }
  return "other";
}

/**
 * Parses release notes Markdown into structured sections using ### headings and "- " bullets,
 * preserving plain text lines as paragraphs when no headings or bullets exist.
 */
export function parseReleaseNotes(markdown?: string): ReleaseNoteSection[] {
  if (!markdown || !markdown.trim()) {
    return [];
  }

  const lines = markdown.split(/\r?\n/);
  const sections: ReleaseNoteSection[] = [];
  let current: ReleaseNoteSection | null = null;

  const ensureSection = (): ReleaseNoteSection => {
    if (!current) {
      current = { heading: null, kind: "other", items: [], paragraphs: [] };
      sections.push(current);
    }
    return current;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      const heading = headingMatch[1].trim();
      current = {
        heading,
        kind: classifyHeading(heading),
        items: [],
        paragraphs: [],
      };
      sections.push(current);
      continue;
    }

    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      ensureSection().items.push(bulletMatch[1].trim());
      continue;
    }

    ensureSection().paragraphs.push(line);
  }

  return sections.filter(
    (section) =>
      Boolean(section.heading) ||
      section.items.length > 0 ||
      section.paragraphs.length > 0
  );
}

/**
 * Extracts a concise single-line summary from release notes Markdown for the compact toast.
 */
export function extractFirstNoteSummary(markdown?: string): string | null {
  const sections = parseReleaseNotes(markdown);
  for (const section of sections) {
    if (section.items.length > 0) {
      return section.items[0];
    }
    if (section.paragraphs.length > 0) {
      return section.paragraphs[0];
    }
  }
  return null;
}
