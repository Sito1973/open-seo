import { expect, it } from "vitest";
import {
  parseFacebookPage,
  parseInstagramUsername,
  parseTiktokUsername,
  socialProfile,
} from "./socialHandles";

it.each([
  [parseInstagramUsername, "https://www.instagram.com/El_Asador/", "el_asador"],
  [parseTiktokUsername, "@el.asador", "el.asador"],
  [parseTiktokUsername, "https://www.tiktok.com/@ElAsador?lang=es", "elasador"],
  [parseFacebookPage, "https://m.facebook.com/ElAsador/?ref=x", "elasador"],
  // A page without a name of its own is known by its number.
  [parseFacebookPage, "facebook.com/profile.php?id=6150000001", "6150000001"],
  [parseFacebookPage, "profile.php?id=6150000001", "6150000001"],
  [
    parseFacebookPage,
    "facebook.com/people/El-Asador/6150000001/",
    "6150000001",
  ],
  // As the phone copies it.
  [
    parseFacebookPage,
    "https://www.facebook.com/p/El-Asador-6150000001/?mibextid=ZbWKwL",
    "6150000001",
  ],
  [
    parseFacebookPage,
    "facebook.com/pages/category/Steakhouse/El-Asador-6150000001/",
    "6150000001",
  ],
  [parseFacebookPage, "facebook.com/pg/ElAsador/about/", "elasador"],
  // The page's own number, not the phone in its name or the photo after it.
  [
    parseFacebookPage,
    "facebook.com/pages/Asados-3104567890/6150000001/photos/987654321",
    "6150000001",
  ],
])("%o reads %s as %s", (parse, input, handle) => {
  expect(parse(input)).toBe(handle);
});

it.each([
  [parseInstagramUsername, "https://www.instagram.com/p/DeTUk4sDSp/"],
  [parseTiktokUsername, "https://vm.tiktok.com/ZM123/"],
  [parseFacebookPage, "https://www.facebook.com/share/1AbCdEf/"],
  [parseFacebookPage, "https://www.facebook.com/profile.php"],
  [parseFacebookPage, "https://www.facebook.com/photo.php?fbid=1&set=a.1"],
  // Known only by a code that Facebook resolves.
  [parseFacebookPage, "https://www.facebook.com/people/El-Asador/pfbid02Ab/"],
  [parseFacebookPage, "instagram.com/elasador"],
  [parseFacebookPage, "facebook.com"],
  // This id is an ad's.
  [parseFacebookPage, "https://www.facebook.com/ads/library/?id=6150000001"],
  [parseFacebookPage, "El Asador de la Doce"],
])("%o refuses %s, which does not name an account", (parse, input) => {
  expect(() => parse(input)).toThrow(/is not a/);
});

it.each([
  // A post under the profile's address says whose it is.
  ["https://www.Instagram.com/ElAsador/reel/Abc/", "instagram.com/elasador"],
  ["m.facebook.com/profile.php?id=6150000001", "facebook.com/6150000001"],
  ["https://fb.com/ElAsador", "facebook.com/elasador"],
  ["tiktok.com/@ElAsador?lang=es", "tiktok.com/@elasador"],
  // What is stored reads back as itself.
  ["facebook.com/6150000001", "facebook.com/6150000001"],
  // Handles can hold dots, so the parsers alone take these hosts for accounts.
  ["instagram.com", null],
  ["https://www.facebook.com/", null],
  ["ads.tiktok.com", null],
  ["https://www.instagram.com/p/Abc/", null],
  ["https://www.instagram.com/popular/steakhouses/", null],
  ["elasador.co/instagram.com/elasador", null],
])("the social profile in %s is %s", (address, profile) => {
  expect(socialProfile(address)).toBe(profile);
});
