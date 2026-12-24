import { resolve4 } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import sharp from "sharp";
import { checkURL, metadata, publicAddress } from "./metadata";
import { supabase } from "@/lib/supabaseClient";
export const runtime = "nodejs";
// Validate every hop and pin the connection to the checked IPv4 address.
async function read(
  url: URL,
  image: boolean,
  signal: AbortSignal,
  hops = 0,
): Promise<{ bytes: Buffer; url: URL }> {
  checkURL(url);
  if (hops > 3) throw Error();
  const addresses = await resolve4(url.hostname);
  if (!addresses.length || !addresses.every(publicAddress)) throw Error();
  const client = url.protocol === "https:" ? https : http;
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    client
      .get(
        url,
        {
          signal,
          agent: false,
          family: 4,
          lookup: (_host, _opts, done) => done(null, addresses[0], 4),
          headers: {
            "User-Agent": "Familytool/1.0 (bookmark preview)",
            "Accept-Encoding": "identity",
            Accept: image ? "image/*" : "text/html",
          },
        },
        resolve,
      )
      .on("error", reject);
  });
  try {
    if (
      [301, 302, 303, 307, 308].includes(res.statusCode || 0) &&
      res.headers.location
    )
      return read(new URL(res.headers.location, url), image, signal, hops + 1);
    const type = (res.headers["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (
      res.statusCode !== 200 ||
      !(image
        ? /^image\/(png|jpeg|webp|avif|gif)$/.test(type)
        : type === "text/html")
    )
      throw Error();
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of res) {
      size += chunk.length;
      if (size > (image ? 3500000 : 400000)) {
        if (image) throw Error();
        break;
      }
      chunks.push(chunk);
      if (!image && chunk.toString().toLowerCase().includes("</head>")) break;
    }
    return { bytes: Buffer.concat(chunks), url };
  } finally {
    res.destroy();
  }
}
export async function POST(req: Request) {
  if (
    req.headers.get("content-type") !== "application/json" ||
    Number(req.headers.get("content-length")) > 10000
  )
    return new Response(null, { status: 400 });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const signal = AbortSignal.timeout(8000);
  try {
    const page = await read(new URL((await req.json()).url), false, signal);
    const { title, description, image } = metadata(
      page.bytes.toString(),
      page.url,
    );
    let cover = null;
    if (image)
      try {
        const { bytes } = await read(image, true, signal);
        const compressed = await sharp(bytes, { limitInputPixels: 16000000 })
          .rotate()
          .resize(640, 360, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 74 })
          .toBuffer();
        if (compressed.length < 115000)
          cover = "data:image/webp;base64," + compressed.toString("base64");
      } catch {
        /* Keep the title even when an image host blocks previews. */
      }
    return Response.json({ title, description, cover });
  } catch {
    return Response.json({ cover: null });
  }
}
