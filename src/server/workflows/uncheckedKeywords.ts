/** Keeps a partial run's message readable on a large tracker. */
const UNCHECKED_KEYWORDS_SHOWN = 10;

/** Names a partial run's unchecked keywords, so users see which ones failed. */
export function describeUnchecked(
  keywords: Array<{ id: string; keyword: string }>,
  devices: Array<"desktop" | "mobile">,
  snapshots: Array<{ trackingKeywordId: string; device: string }>,
) {
  const checked = new Set(
    snapshots.map((s) => `${s.trackingKeywordId}:${s.device}`),
  );
  const unchecked = keywords.flatMap((kw) => {
    const missing = devices.filter((d) => !checked.has(`${kw.id}:${d}`));
    if (missing.length === 0) return [];
    // Name the device only when the other one got a result.
    return missing.length < devices.length
      ? [`"${kw.keyword}" (${missing[0]})`]
      : [`"${kw.keyword}"`];
  });
  if (unchecked.length === 0) return "";
  const shown = unchecked.slice(0, UNCHECKED_KEYWORDS_SHOWN).join(", ");
  const more = unchecked.length - UNCHECKED_KEYWORDS_SHOWN;
  return `Not checked: ${shown}${more > 0 ? ` and ${more} more` : ""}.`;
}
