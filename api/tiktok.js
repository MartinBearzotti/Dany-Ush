// Vercel serverless: reels de TikTok sin RSS.app (links manuales + miniaturas frescas)
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const HEAD = { "User-Agent": UA, "Accept-Language": "es-AR,es;q=0.9" };

const VIDEOS_MANUALES = [
  "https://www.tiktok.com/@dany_ush_oficial/video/7712224869928209665?lang=es",
  "https://www.tiktok.com/@dany_ush_oficial/video/7715491049078033670?lang=es",
];

const limpiarUrl = (u) =>
  String(u || "")
    .replace(/\\u002F/g, "/")
    .replace(/\\u0026/g, "&")
    .replace(/&amp;/g, "&")
    .trim();

async function leerSeguidores(user) {
  try {
    const r = await fetch(`https://www.tiktok.com/@${user}`, {
      signal: AbortSignal.timeout(2500),
      headers: HEAD,
    });
    if (!r.ok) return null;
    const html = await r.text();
    const j = html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_HYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (j) {
      try {
        const ui = JSON.parse(j[1])?.__DEFAULT_SCOPE__?.["webapp.user-detail"]?.userInfo;
        const n = Number(ui?.statsV2?.followerCount ?? ui?.stats?.followerCount);
        if (n > 0) return n;
      } catch (_) {}
    }
    const m = html.match(/"followerCount":\s*"?(\d+)/);
    return m ? Number(m[1]) : null;
  } catch (_) {
    return null;
  }
}

async function pedirOembed(id, user) {
  try {
    const url = `https://www.tiktok.com/@${user}/video/${id}`;
    const r = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(4000),
      headers: HEAD,
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  }
}

async function buscarThumbRespaldo(id, user) {
  try {
    const r = await fetch(`https://www.tiktok.com/embed/v2/${id}`, {
      signal: AbortSignal.timeout(3500),
      headers: HEAD,
    });
    if (r.ok) {
      const t = await r.text();
      const m =
        t.match(/"(?:originCover|cover|dynamicCover)":"([^"]+)"/) ||
        t.match(/property="og:image" content="([^"]+)"/);
      if (m?.[1]) return limpiarUrl(m[1]);
    }
  } catch (_) {}

  try {
    const r = await fetch(`https://www.tiktok.com/@${user}/video/${id}`, {
      signal: AbortSignal.timeout(3500),
      headers: HEAD,
    });
    if (r.ok) {
      const t = await r.text();
      const m = t.match(/property="og:image" content="([^"]+)"/);
      if (m?.[1]) return limpiarUrl(m[1]);
    }
  } catch (_) {}

  return "";
}

export default async function handler(req, res) {
  const user = process.env.TIKTOK_USER || "dany_ush_oficial";
  const debug = new URL(req.url, "http://x").searchParams.has("debug");

  const ids = VIDEOS_MANUALES
    .map((l) => (String(l).match(/\/video\/(\d+)/) || [])[1])
    .filter(Boolean);

  const [seguidores, videos] = await Promise.all([
    leerSeguidores(user),
    Promise.all(
      ids.map(async (id, idx) => {
        const originalUrl = VIDEOS_MANUALES[idx];
        const data = await pedirOembed(id, user);
        let thumb = limpiarUrl(data?.thumbnail_url || "");
        if (!thumb) {
          thumb = await buscarThumbRespaldo(id, user);
        }
        return {
          id,
          titulo: data?.title || "Reel de TikTok",
          fecha: "",
          url: originalUrl,
          thumb,
        };
      })
    ),
  ]);

  const out = { videos };
  if (seguidores) out.seguidores = seguidores;
  if (!videos.length) {
    out.aviso = "No hay links configurados en VIDEOS_MANUALES";
  }
  if (debug) {
    out.debug = {
      fuente: "manual",
      reels: videos.length,
      conMiniatura: videos.filter((v) => v.thumb).length,
    };
  }

  res.setHeader("Cache-Control", videos.some((v) => v.thumb) && !debug ? "s-maxage=300, stale-while-revalidate=600" : "no-store");
  res.status(200).json(out);
}
