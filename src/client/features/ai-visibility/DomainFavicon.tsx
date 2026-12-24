/** A site's favicon, or a social profile's network's, from Google's public favicon service. */
export function DomainFavicon({ domain }: { domain: string }) {
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain.split("/")[0])}&sz=32`}
      alt=""
      className="size-4 shrink-0 rounded"
      loading="lazy"
    />
  );
}
