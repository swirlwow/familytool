import { Parser } from "htmlparser2";
import ipaddr from "ipaddr.js";
export function publicAddress(ip: string) {
  if (!ipaddr.IPv4.isValid(ip)) return false;
  const a = ipaddr.IPv4.parse(ip);
  return (
    a.range() === "unicast" &&
    !a.match(ipaddr.IPv4.parse("192.0.0.0"), 24) &&
    !a.match(ipaddr.IPv4.parse("168.63.129.16"), 32)
  );
}
export function checkURL(u: URL) {
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !u.hostname.includes(".") ||
    u.href.length > 4096
  )
    throw Error("unsupported");
}
export function metadata(html: string, base: URL) {
  let title = "",
    reading = false;
  const fields: Record<string, string> = Object.create(null);
  const parser = new Parser({
    onopentag(name, a) {
      if (name === "title") reading = true;
      if (name === "meta" && a.content) {
        const k = (a.property || a.name || "").toLowerCase();
        fields[k] ||= a.content.trim();
      }
    },
    ontext(s) {
      if (reading) title += s;
    },
    onclosetag(name) {
      if (name === "title") reading = false;
    },
  });
  parser.end(html);
  const src =
    fields["og:image:secure_url"] ||
    fields["og:image"] ||
    fields["twitter:image"] ||
    fields["twitter:image:src"];
  let image: URL | undefined;
  if (src)
    try {
      image = new URL(src, base);
    } catch {}
  return {
    title: (fields["og:title"] || title).trim().slice(0, 180),
    description: (fields["og:description"] || fields.description || "").slice(
      0,
      400,
    ),
    image,
  };
}
