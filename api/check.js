import http from "node:http";
import tls from "node:tls";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const BASE_HEADERS = {
  "User-Agent": BROWSER_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const ALLOWED_TIKTOK_HOST = /(^|\.)tiktok\.com$/i;

// Empirical byte-0 shard map from Snowflake videoID (fallback only)
const SHARD_CLUSTER_MAP = {
  0x02: { group: "EU", label: "Châu Âu / Anh (EU / UK)", cluster: "no1a" },
  0x16: { group: "EU", label: "Châu Âu / Anh (EU / UK)", cluster: "no1a" },
  0x17: { group: "EU", label: "Châu Âu / Anh (EU / UK)", cluster: "no1a" },
  0x01: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
  0x06: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
  0x07: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
  0x08: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
  0x12: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
  0x34: { group: "ASIA", label: "Châu Á (APAC)", cluster: "alisg" },
};

const COUNTRY_TO_GROUP = {
  // EU / EEA / UK
  GB: "EU", UK: "EU", FR: "EU", DE: "EU", ES: "EU", IT: "EU", NL: "EU", BE: "EU",
  PL: "EU", SE: "EU", NO: "EU", DK: "EU", FI: "EU", IE: "EU", PT: "EU", AT: "EU",
  CH: "EU", CZ: "EU", GR: "EU", HU: "EU", RO: "EU", BG: "EU", HR: "EU", SK: "EU",
  SI: "EU", LT: "EU", LV: "EU", EE: "EU", LU: "EU", MT: "EU", CY: "EU", IS: "EU",
  // Asia-Pacific
  VN: "ASIA", JP: "ASIA", KR: "ASIA", SG: "ASIA", TH: "ASIA", ID: "ASIA", PH: "ASIA",
  MY: "ASIA", TW: "ASIA", HK: "ASIA", AU: "ASIA", NZ: "ASIA", KH: "ASIA", LA: "ASIA",
  MM: "ASIA", IN: "ASIA", PK: "ASIA", BD: "ASIA",
  // US
  US: "US",
  // Americas / ROW
  MX: "AMERICAS", BR: "AMERICAS", CA: "AMERICAS", AR: "AMERICAS", CO: "AMERICAS",
  CL: "AMERICAS", PE: "AMERICAS", VE: "AMERICAS", EC: "AMERICAS",
};

export function decodeSnowflake(videoIdStr) {
  if (!/^\d{17,20}$/.test(videoIdStr)) return null;
  const idBig = BigInt(videoIdStr);
  const itemTs = Number(idBig >> 32n);
  const low32 = Number(idBig & 0xffffffffn);
  const lastByte = low32 & 0xff;
  const lastByteHex = "0x" + lastByte.toString(16).padStart(2, "0");
  const low32Hex = "0x" + (low32 >>> 0).toString(16).padStart(8, "0");
  const guessed = SHARD_CLUSTER_MAP[lastByte] || null;

  return {
    videoId: videoIdStr,
    itemTs,
    low32Hex,
    lastByte,
    lastByteHex,
    guessedRegion: guessed,
  };
}

export function classifyTosCluster(rawStrings) {
  const joined = rawStrings.filter(Boolean).join(" ");
  if (!joined) return null;

  const hits = new Set();
  const reSlash = /\/tos\/([a-z0-9-]+)\//gi;
  const reDash = /tos-([a-z0-9]+)((?:-[a-z0-9]+)+)/gi;

  let m;
  while ((m = reSlash.exec(joined)) !== null) {
    hits.add(m[1].toLowerCase());
  }
  while ((m = reDash.exec(joined)) !== null) {
    const base = m[1].toLowerCase();
    const rest = (m[2] || "").toLowerCase();
    if (rest.includes("-euttp")) {
      hits.add(`${base}-euttp`);
    } else {
      hits.add(base);
    }
  }

  const list = [...hits];
  if (list.length === 0) return null;

  // Priority order: EU (no1a / euttp) -> US (useast5 / useast8) -> ASIA (alisg / my*) -> AMERICAS (maliva / useast2a)
  for (const c of list) {
    if (c === "no1a" || c.startsWith("no1a") || c.includes("euttp") || c === "ie" || c.startsWith("eu")) {
      return {
        group: "EU",
        label: "Châu Âu / Anh (EU / UK)",
        detail: "Cụm lưu trữ no1a (EU/EEA/UK: GB, FR, DE, ES, IT...)",
        cluster: c,
        allClusters: list,
      };
    }
  }
  for (const c of list) {
    if (c === "useast5" || c === "useast8" || c.startsWith("useast5") || c.startsWith("useast8")) {
      return {
        group: "US",
        label: "Mỹ (US)",
        detail: `Cụm lưu trữ ${c} (Hoa Kỳ — Project Texas / Oracle US)`,
        cluster: c,
        allClusters: list,
      };
    }
  }
  for (const c of list) {
    if (c === "alisg" || c.startsWith("alisg") || /^my\d+/.test(c) || c === "sg") {
      return {
        group: "ASIA",
        label: "Châu Á (APAC)",
        detail: `Cụm lưu trữ ${c} (Singapore — VN, JP, KR, SG, SEA...)`,
        cluster: c,
        allClusters: list,
      };
    }
  }
  for (const c of list) {
    if (c === "maliva" || c.startsWith("maliva") || c.startsWith("useast2a")) {
      return {
        group: "AMERICAS",
        label: "Châu Mỹ / Quốc tế",
        detail: `Cụm lưu trữ ${c} (US-East / LatAm / MX / CA / Global)`,
        cluster: c,
        allClusters: list,
      };
    }
  }

  return {
    group: "UNKNOWN",
    label: `Cụm khác (${list[0]})`,
    detail: `Phát hiện cụm TOS: ${list.join(", ")}`,
    cluster: list[0],
    allClusters: list,
  };
}

function isAllowedTikTokUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return (u.protocol === "https:" || u.protocol === "http:") && ALLOWED_TIKTOK_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

export function parseInput(rawInput) {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return { error: "Vui lòng nhập link video TikTok hoặc Video ID." };

  // 1. Try to find any http(s) URL inside pasted text
  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    let urlStr = urlMatch[0].replace(/[),.;]+$/, "");
    if (!isAllowedTikTokUrl(urlStr)) {
      return { error: "Chỉ hỗ trợ link thuộc domain tiktok.com (hoặc dán thẳng 19 chữ số Video ID)." };
    }
    const idInUrl = urlStr.match(/\/(?:video|photo|v)\/(\d{17,20})/i);
    if (idInUrl) {
      return { videoId: idInUrl[1], url: urlStr, needsResolve: false };
    }
    // Short link (vt.tiktok.com, vm.tiktok.com, tiktok.com/t/...)
    return { videoId: null, url: urlStr, needsResolve: true };
  }

  // 2. Try to find a standalone 17-20 digit TikTok Video ID (e.g. "7724632749956418838 - ChanMio")
  const idMatch = trimmed.match(/\b(6\d{17,18}|7\d{18,19})\b/);
  if (idMatch) {
    return {
      videoId: idMatch[1],
      url: `https://www.tiktok.com/@/video/${idMatch[1]}`,
      needsResolve: false,
    };
  }

  return { error: "Không nhận diện được link TikTok hoặc Video ID hợp lệ." };
}

// Optional HTTP CONNECT proxy transport (only used when process.env.PROXY_URL is configured)
function fetchViaHttpProxy(targetUrl, headers, proxyUrlStr, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const target = new URL(targetUrl);
    const proxy = new URL(proxyUrlStr);
    const proxyPort = Number(proxy.port) || (proxy.protocol === "https:" ? 443 : 80);
    const targetPort = Number(target.port) || 443;

    const connectHeaders = { Host: `${target.hostname}:${targetPort}` };
    if (proxy.username || proxy.password) {
      const auth = Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
      ).toString("base64");
      connectHeaders["Proxy-Authorization"] = `Basic ${auth}`;
    }

    const connectReq = http.request({
      host: proxy.hostname,
      port: proxyPort,
      method: "CONNECT",
      path: `${target.hostname}:${targetPort}`,
      headers: connectHeaders,
      timeout: timeoutMs,
    });

    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`Proxy CONNECT failed: HTTP ${res.statusCode}`));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: target.hostname,
        ALPNProtocols: ["http/1.1"],
      });

      const reqPath = `${target.pathname}${target.search}`;
      const headerLines = [
        `GET ${reqPath} HTTP/1.1`,
        `Host: ${target.hostname}`,
        "Connection: close",
        "Accept-Encoding: identity",
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
        "",
        "",
      ].join("\r\n");

      const chunks = [];
      tlsSocket.setTimeout(timeoutMs, () => {
        tlsSocket.destroy();
        reject(new Error("Proxy TLS timeout"));
      });
      tlsSocket.on("error", reject);
      tlsSocket.on("data", (ch) => chunks.push(ch));
      tlsSocket.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const sep = raw.indexOf("\r\n\r\n");
        if (sep === -1) {
          reject(new Error("Invalid HTTP response via proxy"));
          return;
        }
        const head = raw.slice(0, sep);
        let body = raw.slice(sep + 4);
        const lines = head.split("\r\n");
        const status = parseInt((lines[0] || "").split(" ")[1] || "0", 10);
        const respHeaders = {};
        for (let i = 1; i < lines.length; i++) {
          const idx = lines[i].indexOf(":");
          if (idx > 0) {
            respHeaders[lines[i].slice(0, idx).trim().toLowerCase()] = lines[i].slice(idx + 1).trim();
          }
        }
        if ((respHeaders["transfer-encoding"] || "").toLowerCase().includes("chunked")) {
          body = decodeChunked(body);
        }
        resolve({ status, headers: respHeaders, text: body, url: targetUrl });
      });

      tlsSocket.write(headerLines);
    });

    connectReq.on("timeout", () => {
      connectReq.destroy();
      reject(new Error("Proxy CONNECT timeout"));
    });
    connectReq.on("error", reject);
    connectReq.end();
  });
}

function decodeChunked(str) {
  let out = "";
  let i = 0;
  while (i < str.length) {
    const crlf = str.indexOf("\r\n", i);
    if (crlf === -1) break;
    const size = parseInt(str.slice(i, crlf).trim(), 16);
    if (!size || Number.isNaN(size)) break;
    const start = crlf + 2;
    out += str.slice(start, start + size);
    i = start + size + 2;
  }
  return out;
}

async function httpGet(url, { redirect = "manual", timeoutMs = 8000 } = {}) {
  const proxyUrl = (process.env.PROXY_URL || "").trim();
  if (proxyUrl && url.startsWith("https://")) {
    return fetchViaHttpProxy(url, BASE_HEADERS, proxyUrl, timeoutMs);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: BASE_HEADERS,
      redirect,
      signal: controller.signal,
    });
    const text = redirect === "manual" && res.status >= 300 && res.status < 400 ? "" : await res.text();
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return { status: res.status, headers, text, url: res.url || url };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveShortLink(initialUrl) {
  let current = initialUrl;
  for (let hop = 0; hop < 5; hop++) {
    if (!isAllowedTikTokUrl(current)) {
      throw new Error("Redirect rời khỏi domain tiktok.com");
    }
    const directId = current.match(/\/(?:video|photo|v)\/(\d{17,20})/i);
    if (directId) return { videoId: directId[1], resolvedUrl: current };

    const res = await httpGet(current, { redirect: "manual", timeoutMs: 7000 });
    const loc = res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      continue;
    }
    // Check if canonical URL or video ID is inside HTML body
    const inBody = res.text.match(/\/(?:video|photo)\/(\d{17,20})/);
    if (inBody) return { videoId: inBody[1], resolvedUrl: current };
    break;
  }
  const finalMatch = current.match(/\/(?:video|photo|v)\/(\d{17,20})/i);
  if (finalMatch) return { videoId: finalMatch[1], resolvedUrl: current };
  return { videoId: null, resolvedUrl: current };
}

function extractUniversalData(html) {
  const marker = 'id="__UNIVERSAL_DATA_FOR_REHYDRATION__"';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf(">", idx);
  if (start === -1) return null;
  const end = html.indexOf("</script>", start + 1);
  if (end === -1) return null;
  try {
    return JSON.parse(html.slice(start + 1, end));
  } catch {
    return null;
  }
}

async function fetchTikTokVideoHtml(videoId) {
  let current = `https://www.tiktok.com/@/video/${videoId}`;
  for (let hop = 0; hop < 5; hop++) {
    if (!isAllowedTikTokUrl(current)) {
      throw new Error("Redirect không hợp lệ");
    }
    const res = await httpGet(current, { redirect: "manual", timeoutMs: 8000 });
    const loc = res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      continue;
    }
    return { ...res, finalUrl: current };
  }
  throw new Error("Quá nhiều redirect từ TikTok");
}

function collectMediaUrls(itemStruct) {
  const urls = [];
  const video = itemStruct?.video || {};
  for (const k of ["playAddr", "downloadAddr", "cover", "originCover", "dynamicCover"]) {
    if (typeof video[k] === "string" && video[k]) urls.push(video[k]);
  }
  if (Array.isArray(video.bitrateInfo)) {
    for (const b of video.bitrateInfo) {
      const list = b?.PlayAddr?.UrlList;
      if (Array.isArray(list)) urls.push(...list.filter((x) => typeof x === "string"));
    }
  }
  // Photo / slideshow posts
  const images = itemStruct?.imagePost?.images;
  if (Array.isArray(images)) {
    for (const img of images) {
      const list = img?.imageURL?.urlList;
      if (Array.isArray(list)) urls.push(...list.filter((x) => typeof x === "string"));
    }
  }
  return urls;
}

export async function inspectTikTokInput(rawInput) {
  const parsed = parseInput(rawInput);
  if (parsed.error) {
    return { ok: false, error: parsed.error };
  }

  let videoId = parsed.videoId;
  let resolvedUrl = parsed.url;

  if (parsed.needsResolve || !videoId) {
    try {
      const resolved = await resolveShortLink(parsed.url);
      videoId = resolved.videoId;
      resolvedUrl = resolved.resolvedUrl;
    } catch (err) {
      return { ok: false, error: `Không giải được link rút gọn: ${err.message}` };
    }
  }

  if (!videoId) {
    return { ok: false, error: "Không tìm thấy Video ID từ link đã nhập (kiểm tra lại link video)." };
  }

  const snowflake = decodeSnowflake(videoId);
  let warning = null;

  try {
    const page = await fetchTikTokVideoHtml(videoId);
    const data = extractUniversalData(page.text);
    const detail = data?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
    const item = detail?.itemInfo?.itemStruct;

    if (item && item.id) {
      const mediaUrls = collectMediaUrls(item);
      const tosInfo = classifyTosCluster(mediaUrls);
      const author = item.author || {};
      const createTime = Number(item.createTime) || null;
      const skewSeconds = createTime && snowflake ? snowflake.itemTs - createTime : null;
      const locationCreated = item.locationCreated || null;

      const finalRegion = tosInfo
        ? {
            group: tosInfo.group,
            label: tosInfo.label,
            detail: tosInfo.detail,
            cluster: tosInfo.cluster,
            allClusters: tosInfo.allClusters,
            confidence: "verified_tos",
          }
        : snowflake?.guessedRegion
        ? {
            group: snowflake.guessedRegion.group,
            label: snowflake.guessedRegion.label,
            detail: `Suy luận từ Snowflake shard ${snowflake.lastByteHex}`,
            cluster: snowflake.guessedRegion.cluster,
            allClusters: [],
            confidence: "snowflake_estimate",
          }
        : {
            group: "UNKNOWN",
            label: "Chưa xác định",
            detail: "Không tìm thấy cụm TOS trong metadata video",
            cluster: null,
            allClusters: [],
            confidence: "unknown",
          };

      const locGroup = locationCreated ? COUNTRY_TO_GROUP[locationCreated.toUpperCase()] || null : null;
      const proxyMismatch = Boolean(
        locGroup &&
          finalRegion.group &&
          finalRegion.group !== "UNKNOWN" &&
          locGroup !== finalRegion.group
      );

      const canonicalUrl = author.uniqueId
        ? `https://www.tiktok.com/@${author.uniqueId}/video/${videoId}`
        : `https://www.tiktok.com/@/video/${videoId}`;

      return {
        ok: true,
        source: tosInfo ? "tiktok_live" : "snowflake_fallback",
        videoId,
        canonicalUrl,
        region: finalRegion,
        locationCreated,
        proxyMismatch,
        author: {
          id: author.id || null,
          uniqueId: author.uniqueId || null,
          nickname: author.nickname || null,
        },
        timing: {
          createTime,
          itemTs: snowflake?.itemTs || null,
          skewSeconds,
        },
        snowflake,
        warning: null,
      };
    }

    const statusMsg = detail?.statusMsg || detail?.statusCode;
    warning = statusMsg
      ? `TikTok không trả metadata video (${statusMsg}) — đang dùng suy luận từ Snowflake Video ID.`
      : `TikTok trả trang không có metadata (HTTP ${page.status}) — đang dùng suy luận từ Snowflake Video ID.`;
  } catch (err) {
    warning = `Lỗi gọi TikTok (${err.message}) — đang dùng suy luận từ Snowflake Video ID.`;
  }

  // Fallback: pure Snowflake decoding
  const guessed = snowflake?.guessedRegion;
  return {
    ok: true,
    source: "snowflake_fallback",
    videoId,
    canonicalUrl: resolvedUrl || `https://www.tiktok.com/@/video/${videoId}`,
    region: guessed
      ? {
          group: guessed.group,
          label: guessed.label,
          detail: `Ước lượng từ Snowflake shard ${snowflake.lastByteHex} (${guessed.cluster})`,
          cluster: guessed.cluster,
          allClusters: [],
          confidence: "snowflake_estimate",
        }
      : {
          group: "UNKNOWN",
          label: `Chưa có trong bảng (${snowflake?.lastByteHex || "?"})`,
          detail: "Video đã bị xóa/ẩn hoặc TikTok chặn request, và shard này chưa có trong bảng offline.",
          cluster: null,
          allClusters: [],
          confidence: "unknown",
        },
    locationCreated: null,
    proxyMismatch: false,
    author: null,
    timing: {
      createTime: null,
      itemTs: snowflake?.itemTs || null,
      skewSeconds: null,
    },
    snowflake,
    warning,
  };
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
    return;
  }

  let input = "";
  if (req.method === "GET") {
    const raw =
      req.query?.input ??
      new URL(req.url || "/", "http://localhost").searchParams.get("input");
    input = Array.isArray(raw) ? raw[0] : raw || "";
  } else {
    const body = typeof req.body === "string" ? safeJson(req.body) : req.body;
    input = body?.input || "";
  }

  const result = await inspectTikTokInput(input);
  res.statusCode = result.ok ? 200 : 400;
  res.end(JSON.stringify(result));
}

function safeJson(str) {
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}
