import { sort } from "remeda";
import { isSocialNetwork, socialProfile } from "@/server/lib/socialHandles";
import type { AiBrand, AiSource } from "@/shared/ai-visibility";
import type { ParsedAiAnswer } from "../providers/dataforseoEvidence";

export function ownedAiDomain(hostname: string, owned: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  const domain = owned.toLowerCase().replace(/^www\./, "");
  return !!domain && (host === domain || host.endsWith(`.${domain}`));
}

/**
 * Whether a cited page is on a brand's website or, for a competitor known by
 * its social profile, is that profile or one of its posts.
 */
function ownedAiPage(
  { url, domain }: Pick<AiSource, "url" | "domain">,
  owned: string,
): boolean {
  return isSocialNetwork(owned)
    ? socialProfile(url) === owned
    : ownedAiDomain(domain, owned);
}

// How answers link a business's Google listing: Google's own viewer, Maps, or a
// search opened on it. The link holds Google's id of the listing, not its name,
// so only the title says whose it is.
const GOOGLE_LISTING_URL =
  /^https?:\/\/(?:www\.|maps\.)?google(?:\.[a-z]{2,3}){1,2}\/(?:searchviewer\b|maps\b|(?:search)?\?(?:.*&)?(?:kgmid|ludocid|cid)=)/i;

/** A name without case, accents, spaces or punctuation. "&" and "and" read as "y". */
function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&|\band\b/g, "y")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Whether a source is a brand's Google listing: its title is the brand's name,
 * alone or before a slogan, category or city ("El Asador | Steakhouse"). A name
 * found anywhere else in the title is another business. The text before every
 * separator counts, since a name can hold a comma itself.
 */
export function isGoogleListingOf(
  { url, title }: Pick<AiSource, "url" | "title">,
  brandName: string,
): boolean {
  const name = nameKey(brandName);
  if (!name || !title || !GOOGLE_LISTING_URL.test(url)) return false;
  return [...title.matchAll(/\s[|–-]\s|,|$/g)].some(
    (separator) => nameKey(title.slice(0, separator.index)) === name,
  );
}

/** Whether a source is a brand's own: a page of its own or its Google listing. */
export function ownedAiSource(
  source: Pick<AiSource, "url" | "domain" | "title">,
  brand: Pick<AiBrand, "name" | "domain">,
): boolean {
  return (
    ownedAiPage(source, brand.domain) || isGoogleListingOf(source, brand.name)
  );
}

export function aiMentionSpans(
  text: string,
  names: string[],
): { start: number; end: number }[] {
  // URLs/emails in captured prose are not textual brand mentions. Keep their
  // length so returned evidence offsets still address the original answer.
  const prose = text.replace(
    /(?:https?:\/\/|www\.)[^\s<>]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu,
    (value) => " ".repeat(value.length),
  );
  // Match canonically equivalent Unicode without losing original UTF-16 spans.
  let normalized = "";
  const starts: number[] = [],
    ends: number[] = [];
  let offset = 0;
  for (const character of prose) {
    const decomposed = character.normalize("NFD");
    normalized += decomposed;
    for (let i = 0; i < decomposed.length; i++) {
      starts.push(offset);
      ends.push(offset + character.length);
    }
    offset += character.length;
  }
  const found = new Map<string, { start: number; end: number }>();
  for (const name of new Set(
    names.map((n) => n.trim()).filter((n) => n.length >= 2),
  )) {
    const escaped = name
      .normalize("NFD")
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`,
      "giu",
    );
    for (const match of normalized.matchAll(pattern)) {
      const start = starts[match.index],
        end = ends[match.index + match[0].length - 1];
      found.set(`${start}:${end}`, { start, end });
    }
  }
  return sort(
    [...found.values()],
    (a, b) => a.start - b.start || b.end - a.end,
  ).filter(
    (span, i, all) =>
      !all
        .slice(0, i)
        .some((other) => other.start <= span.start && other.end >= span.end),
  );
}

/**
 * A brand is mentioned when its name or domain appears in the answer prose,
 * and cited when the answer cites a page of its own. A generic brand name
 * can count as a mention of something else; that is accepted for simplicity.
 */
export function matchAiBrand(
  answer: ParsedAiAnswer,
  brand: Pick<AiBrand, "name" | "domain">,
) {
  const spans = aiMentionSpans(answer.answerText, [brand.name, brand.domain]);
  return {
    mentioned: spans.length > 0,
    cited: answer.citations.some((citation) =>
      ownedAiPage(citation, brand.domain),
    ),
    firstMention: spans[0]?.start ?? null,
  };
}

/** Prompt cohorts must include diagnostics that name the brand only by URL. */
export function aiPromptIsBranded(
  prompt: string,
  brand: Pick<AiBrand, "name" | "domain">,
): boolean {
  if (aiMentionSpans(prompt, [brand.name]).length) return true;
  const domain = brand.domain
    .replace(/^www\./i, "")
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Domain labels must end here: openseo.so.evil.example is another site.
  return (
    !!domain &&
    new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}_-])${domain}(?![\\p{L}\\p{M}\\p{N}_.-])`,
      "iu",
    ).test(prompt)
  );
}
