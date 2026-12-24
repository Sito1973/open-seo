import { AppError } from "@/server/lib/errors";

// Public social profiles as people write them (a handle, "@handle" or a URL)
// read into the one name each network uses in its addresses.

const RESERVED_INSTAGRAM_PATHS = new Set([
  "_u",
  "about",
  "accounts",
  "channel",
  "direct",
  "explore",
  "locations",
  "p",
  "popular",
  "reel",
  "reels",
  "s",
  "share",
  "stories",
  "topics",
  "tv",
  "web",
]);

/**
 * An Instagram handle from "handle", "@handle" or a profile URL. Handles are
 * 1-30 letters, digits, dots and underscores, and never case-sensitive.
 */
export function parseInstagramUsername(input: string): string {
  const trimmed = input.trim();
  const fromUrl = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)/i.exec(
    trimmed,
  )?.[1];
  const username = (fromUrl ?? trimmed).replace(/^@/, "").toLowerCase();
  if (
    !/^[a-z0-9._]{1,30}$/.test(username) ||
    (fromUrl && RESERVED_INSTAGRAM_PATHS.has(username))
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed.slice(0, 80)}" is not an Instagram handle. Pass the handle (example_restaurant), with or without @, or the profile URL. search_instagram_accounts finds a business's handle.`,
    );
  }
  return username;
}

export const instagramProfileUrl = (username: string) =>
  `https://www.instagram.com/${username}/`;

/**
 * A TikTok handle from "handle", "@handle" or a profile URL. Handles are 2-24
 * letters, digits, dots and underscores, and never case-sensitive.
 */
export function parseTiktokUsername(input: string): string {
  const trimmed = input.trim();
  const fromUrl =
    /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([^/?#]+)/i.exec(
      trimmed,
    )?.[1];
  const username = (fromUrl ?? trimmed).replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{2,24}$/.test(username)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed.slice(0, 80)}" is not a TikTok handle. Pass the handle (elasador.co), with or without @, or the profile URL (https://www.tiktok.com/@elasador.co).`,
    );
  }
  return username;
}

// First path segments that are Facebook sections, not a page's own name.
const RESERVED_FACEBOOK_PATHS = new Set([
  "ads",
  "business",
  "dialog",
  "events",
  "groups",
  "hashtag",
  "login",
  "marketplace",
  "media",
  "p",
  "pages",
  "people",
  "photo",
  "photos",
  "places",
  "plugins",
  "public",
  "reel",
  "reels",
  "search",
  "share",
  "sharer",
  "stories",
  "tr",
  "videos",
  "watch",
]);

const FACEBOOK_HOST = /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:facebook|fb)\.com\//i;

// A page without a name of its own is known by the number in its address:
// /people/Name/123, /p/Name-123, /pages/Name/123,
// /pages/category/Restaurant/Name-123 or the older /Name-123.
const FACEBOOK_PAGE_NUMBER =
  /^(?:pg?\/|people\/[^/]+\/|pages\/(?:category\/)?[^/]+\/)?(?:[^/]*-)?(\d{6,})(?:\/|$)/i;

/** The page that the part of a Facebook address after its host names, if any. */
function facebookPageIn(address: string): string | undefined {
  if (/^(?:permalink|photo|profile|story)\.php/i.test(address)) {
    return /[?&]id=(\d+)/.exec(address)?.[1];
  }
  const path = address.replace(/[?#].*$/s, "");
  const [first, second] = path.split("/");
  return (
    FACEBOOK_PAGE_NUMBER.exec(path)?.[1] ??
    (first.toLowerCase() === "pg" ? second : first.replace(/^@/, ""))
  );
}

/**
 * A Facebook page's name in its address, or its numeric id when it has none,
 * from "name", "@name", the id or a page URL (facebook.com/name,
 * /profile.php?id=123, /people/Name/123, /p/Name-123,
 * /pages/category/Restaurant/Name-123).
 */
export function parseFacebookPage(input: string): string {
  const trimmed = input.trim();
  const page = facebookPageIn(
    trimmed.replace(FACEBOOK_HOST, ""),
  )?.toLowerCase();
  if (
    !page ||
    // Another site's address, or a network's own, would read as a page's name.
    (!FACEBOOK_HOST.test(trimmed) &&
      (trimmed.includes("/") || isSocialNetwork(trimmed))) ||
    !/^[a-z0-9.-]{2,75}$/.test(page) ||
    page.endsWith(".php") ||
    RESERVED_FACEBOOK_PATHS.has(page)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed.slice(0, 80)}" is not a Facebook page. Pass the page's URL (https://www.facebook.com/elasador.co), the name in that URL, or its numeric id. A share link does not say which page it is: open it and copy the page's own address.`,
    );
  }
  return page;
}

export const tiktokProfileUrl = (username: string) =>
  `https://www.tiktok.com/@${username}`;

export const facebookPageUrl = (page: string) =>
  /^\d+$/.test(page)
    ? `https://www.facebook.com/profile.php?id=${page}`
    : `https://www.facebook.com/${page}`;

// Captures the network and what follows its host.
const NETWORK_ADDRESS =
  /^(?:https?:\/\/)?(?:[\w-]+\.)*(instagram|facebook|fb|tiktok)\.com(?:$|[:?#]|\/(.*))/i;

/** Whether an address is on a social network, whose domain every business there shares. */
export const isSocialNetwork = (address: string) =>
  NETWORK_ADDRESS.test(address.trim());

/**
 * A business's profile as competitors without a website are stored:
 * instagram.com/elasador, facebook.com/elasador (or the page's number) or
 * tiktok.com/@elasador. A post under a profile's address reads as that profile.
 * Null for any other address, and for one on a network that names no account.
 */
export function socialProfile(address: string): string | null {
  const [, network, path] = NETWORK_ADDRESS.exec(address.trim()) ?? [];
  // Without a path, the parsers would take "instagram.com" itself for a handle.
  if (!path) return null;
  try {
    switch (network.toLowerCase()) {
      case "instagram":
        return `instagram.com/${parseInstagramUsername(address)}`;
      case "facebook":
      case "fb":
        return `facebook.com/${parseFacebookPage(address)}`;
      default:
        return `tiktok.com/@${parseTiktokUsername(address)}`;
    }
  } catch {
    return null;
  }
}
