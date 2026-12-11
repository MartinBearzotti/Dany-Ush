// Vercel serverless: reels de TikTok sin RSS.app (automático + respaldo manual con miniaturas frescas)
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const HEAD = { "User-Agent": UA, "Accept-Language": "es-AR,es;q=0.9" };

// SI NO CARGAN SOLOS, pegá acá los links de los reels entre comillas y con coma al final:
const VIDEOS_MANUALES = [
  // "https://www.tiktok.com/@dany_ush_oficial/video/1234567890123456789",
  // "https://www.tiktok.com/@dany_ush_oficial/video/9876543210987654321",
];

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

async function leerPerfil(user) {
  let seguidores = null;
  const videos = [];
  try {
    const r = await fetch(`https://www.tiktok.com/@${user}`, {
      signal: AbortSignal.timeout(3500),
      headers: HEAD,
    });
    if (!r.ok) return { seguidores, videos };
    const html = await r.text();

    const match = html.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_HYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (match) {
      const json = JSON.parse(match[1]);
      const scope = json?.__DEFAULT_SCOPE__ || {};
      const ui = scope["webapp.user-detail"]?.userInfo;
      const n = Number(ui?.statsV2?.followerCount ?? ui?.stats?.followerCount);
      if (n > 0) seguidores = n;

      // Intenta leer la lista de videos si TikTok la incluyó en la página
      const lista = scope["webapp.user-detail"]?.itemList || Object.values(json?.ItemModule || {});
      for (const it of lista.slice(0, 12)) {
        const id = String(it?.id || "");
        if (!id) continue;
        const fecha = it?.createTime ? new Date(Number(it.createTime) * 1000).toUTCString() : "";
        const thumb = it?.video?.cover || it?.video?.originCover || it?.video?.dynamicCover || "";
        const vistas = Number(it?.statsV2?.playCount ?? it?.stats?.playCount);
        videos.push({
          id,
          titulo: it?.desc || "Reel de TikTok",
          fecha,
          thumb,
          ...(Number.isFinite(vistas) ? { vistas } : {}),
        });
      }
    }

    if (!seguidores) {
      const m = html.match(/"followerCount":\s*"?(\d+)/);
      if (m) seguidores = Number(m[1]);
    }
  } catch (_) {}
  return { seguidores, videos };
}

async function cargarManuales(links, user) {
  const ids = links
    .map((l) => (String(l).match(/\/video\/(\d+)/) || [])[1])
    .filter(Boolean);

  const resultados = await Promise.all(
    ids.map(async (id) => {
      const data = await pedirOembed(id, user);
      return {
        id,
        titulo: data?.title || "Reel de TikTok",
        fecha: "",
        thumb: data?.thumbnail_url || "",
      };
    })
  );
  return resultados;
}

export default async function handler(req, res) {
  const user = process.env.TIKTOK_USER || "dany_ush_oficial";
  const debug = new URL(req.url, "http://x").searchParams.has("debug");

  const perfil = await leerPerfil(user);
  let videos = perfil.videos;
  let fuente = videos.length ? "automatico" : "ninguno";

  // Si TikTok no entregó la lista automática, usa los links de VIDEOS_MANUALES
  if (!videos.length && VIDEOS_MANUALES.length) {
    videos = await cargarManuales(VIDEOS_MANUALES, user);
    fuente = "manual";
  }

  // Si algún video vino sin miniatura, la busca fresca con oEmbed
  await Promise.all(
    videos.map(async (v) => {
      if (!v.thumb) {
        const data = await pedirOembed(v.id, user);
        if (data?.thumbnail_url) v.thumb = data.thumbnail_url;
      }
    })
  );

  const out = { videos };
  if (perfil.seguidores) out.seguidores = perfil.seguidores;
  if (!videos.length) {
    out.aviso = "TikTok bloqueó la lista automática. Pegá los links en VIDEOS_MANUALES dentro de api/tiktok.js";
  }
  if (debug) {
    out.debug = {
      fuente,
      reels: videos.length,
      conMiniatura: videos.filter((v) => v.thumb).length,
    };
  }

  res.setHeader("Cache-Control", videos.length && !debug ? "s-maxage=300, stale-while-revalidate=600" : "no-store");
  res.status(200).json(out);
}
