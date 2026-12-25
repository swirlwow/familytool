import { expect, it } from "vitest";
import { changed, filterRows, website, fromNote, blank } from "../src/app/library/model";
import {
  checkURL,
  metadata,
  publicAddress,
} from "../src/app/api/library/cover/metadata";
it("copies sticky text without changing the original", () => {
  const n = Object.freeze({
    id: "1",
    title: "學校",
    owner: "家庭",
    content: "買水彩",
  });
  const copy = fromNote(n);
  expect(copy).toMatchObject({
    title: n.title,
    body: n.content,
    source_note: n.id,
    tags: n.owner,
    id: "",
  });
  expect(filterRows([copy], 0, "便條紙", "水彩", 0)).toEqual([copy]);
});
it("keeps pinned, favourite and prompt filters independent", () => {
  const a = { ...blank, pin: true },
    b = { ...blank, folder: 2, fav: true, tags: "AI" };
  expect(filterRows([b, a], -1, "", "", 0)).toEqual([a, b]);
  expect(filterRows([b, a], 2, "", "ai", 1)).toEqual([b]);
  expect(filterRows([b, a], 2, "", "", 2)).toEqual([]);
});
it("normalizes bookmark hosts and restricts protocols", () => {
  expect(website("Example.org")).toBe("https://example.org/");
  expect(website("javascript:alert(1)")).toBeNull();
  expect(website("https://u:p@example.org")).toBeNull();
});
it("reads relative preview metadata and decodes entities", () => {
  const data = metadata(
    '<title>A &amp; B</title><meta content="/cover.jpg" property="og:image">',
    new URL("https://example.org/abc"),
  );
  expect(data.title).toBe("A & B");
  expect(data.image?.href).toBe("https://example.org/cover.jpg");
});
it("only permits public destinations for website and image downloads", () => {
  for (const ip of [
    "127.0.0.1",
    "169.254.169.254",
    "10.0.0.1",
    "100.64.0.1",
    "172.17.0.1",
    "192.168.1.1",
    "0.0.0.0",
    "::1",
    "168.63.129.16",
  ])
    expect(publicAddress(ip)).toBe(false);
  expect(publicAddress("1.1.1.1")).toBe(true);
  expect(() => checkURL(new URL("http://example.org:5000"))).toThrow();
});

it("detects unsaved input but ignores an emptied optional field", () => {
  const opened = { ...blank, title: "筆記", body: "原文" };
  expect(changed({ ...opened }, opened)).toBe(false);
  expect(changed({ ...opened, url: "" }, opened)).toBe(false);
  expect(changed({ ...opened, body: "原文加一段" }, opened)).toBe(true);
  expect(changed({ ...opened, folder: 1 }, opened)).toBe(true);
});
