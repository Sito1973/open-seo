import { expect, it } from "vitest";
import {
  parseFacebookPage,
  parseInstagramUsername,
  parseTiktokUsername,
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
  [parseFacebookPage, "facebook.com/p/El-Asador-6150000001/", "6150000001"],
])("%o reads %s as %s", (parse, input, handle) => {
  expect(parse(input)).toBe(handle);
});

it.each([
  [parseInstagramUsername, "https://www.instagram.com/p/DeTUk4sDSp/"],
  [parseTiktokUsername, "https://vm.tiktok.com/ZM123/"],
  [parseFacebookPage, "https://www.facebook.com/share/1AbCdEf/"],
  [parseFacebookPage, "https://www.facebook.com/profile.php"],
  [parseFacebookPage, "El Asador de la Doce"],
])("%o refuses %s, which does not name an account", (parse, input) => {
  expect(() => parse(input)).toThrow(/is not a/);
});
