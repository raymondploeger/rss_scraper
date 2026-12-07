import http from "node:http";
import https from "node:https";
import net from "node:net";

export const IMAGE_PROXY_HOSTS = new Set(["news.notafilia.pl", "dam.mediacorp.sg", "www.dam.mediacorp.sg"]);
const SAFE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const MAX_URL_LENGTH = 8192;

const ipv4Deny = new net.BlockList();
for (const [first, last] of [["0.0.0.0","0.255.255.255"],["10.0.0.0","10.255.255.255"],["100.64.0.0","100.127.255.255"],["127.0.0.0","127.255.255.255"],["169.254.0.0","169.254.255.255"],["172.16.0.0","172.31.255.255"],["192.0.0.0","192.0.0.255"],["192.0.2.0","192.0.2.255"],["192.88.99.0","192.88.99.255"],["192.168.0.0","192.168.255.255"],["198.18.0.0","198.19.255.255"],["198.51.100.0","198.51.100.255"],["203.0.113.0","203.0.113.255"],["224.0.0.0","255.255.255.255"]]) ipv4Deny.addRange(first, last);
ipv4Deny.addAddress("168.63.129.16");
// Permit only native global-unicast 2000::/3, excluding documented/special ranges.
const ipv6Deny = new net.BlockList();
for (const [address, prefix] of [["::",3],["4000::",2],["8000::",1],["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20],["::ffff:0:0",96]]) ipv6Deny.addSubnet(address, prefix, "ipv6");

class ImageProxyError extends Error { constructor(status, code, message = "Image unavailable.") { super(message); this.status = status; this.code = code; } }
const timeoutError = () => new ImageProxyError(504, "timeout");
const destroy = (upstream) => { try { upstream?.abort?.(); } catch {} try { upstream?.body?.destroy?.(); } catch {} };

function isPublicIp(address, family) {
  if ((family !== 4 && family !== 6) || typeof address !== "string" || net.isIP(address) !== family) return false;
  return family === 4 ? !ipv4Deny.check(address, "ipv4") : !ipv6Deny.check(address, "ipv6");
}
function validateTarget(value) {
  if (typeof value !== "string" || !value || value.length > MAX_URL_LENGTH) throw new ImageProxyError(400, "invalid_url", "Invalid image URL.");
  let url; try { url = new URL(value); } catch { throw new ImageProxyError(400, "invalid_url", "Invalid image URL."); }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.port) throw new ImageProxyError(400, "invalid_url", "Invalid image URL.");
  if (!IMAGE_PROXY_HOSTS.has(url.hostname.toLowerCase())) throw new ImageProxyError(403, "host_not_allowed", "Image host is not allowed.");
  return url;
}
function withAbort(promise, signal) {
  if (signal.aborted) return Promise.reject(timeoutError());
  return new Promise((resolve, reject) => {
    const abort = () => reject(timeoutError());
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
function typeOf(headers) { return String(headers?.["content-type"] || headers?.["Content-Type"] || "").split(";", 1)[0].trim().toLowerCase(); }
function hasSignature(type, body) {
  if (type === "image/png") return body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (type === "image/gif") return body.subarray(0,6).equals(Buffer.from("GIF87a")) || body.subarray(0,6).equals(Buffer.from("GIF89a"));
  if (type === "image/jpeg") return body.length >= 3 && body[0] === 255 && body[1] === 216 && body[2] === 255;
  if (type === "image/webp") return body.subarray(0,4).equals(Buffer.from("RIFF")) && body.subarray(8,12).equals(Buffer.from("WEBP"));
  if (body.length < 16 || !body.subarray(4,8).equals(Buffer.from("ftyp"))) return false;
  const size = body.readUInt32BE(0);
  if (size < 16 || size > body.length || (size - 16) % 4 !== 0) return false;
  if (/^(avif|avis)$/.test(body.subarray(8, 12).toString("ascii"))) return true;
  for (let offset = 16; offset < size; offset += 4) {
    if (/^(avif|avis)$/.test(body.subarray(offset, offset + 4).toString("ascii"))) return true;
  }
  return false;
}
async function nativeTransport({ url, lookup, signal, headers }) {
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    let response;
    const request = client.request({ protocol:url.protocol, hostname:url.hostname, port:url.port || undefined, path:`${url.pathname}${url.search}`, method:"GET", headers, lookup, agent:false, servername:url.hostname, rejectUnauthorized:true, signal }, (incoming) => {
      response = incoming; resolve({ statusCode:incoming.statusCode, headers:incoming.headers, body:incoming, abort:() => { incoming.destroy(); request.destroy(); } });
    });
    request.once("error", reject);
    const abort = () => { response?.destroy(); request.destroy(); };
    signal.addEventListener("abort", abort, { once:true });
    request.once("close", () => signal.removeEventListener("abort", abort));
    request.end();
  });
}

export function createImageProxy(options = {}) {
  const dnsLookup = options.dnsLookup || ((hostname, lookupOptions) => import("node:dns").then(({ promises }) => promises.lookup(hostname, lookupOptions)));
  const transport = options.transport || nativeTransport;
  const now = options.now || Date.now, maxBytes = options.maxBytes || 4 * 1024 * 1024, timeoutMs = options.timeoutMs || 10_000;
  const maxRedirects = options.maxRedirects ?? 5, maxActive = options.maxActive || 8, requestBudget = options.requestBudget || 120, budgetWindowMs = options.budgetWindowMs || 60_000;
  let active = 0, budget = { started:now(), count:0 };
  const dnsJobs = new Map();
  function finishDns(host, job, error, records) {
    if (dnsJobs.get(host) === job) dnsJobs.delete(host);
    for (const waiter of job.waiters) {
      waiter.signal.removeEventListener("abort", waiter.abort);
      error ? waiter.reject(error) : waiter.resolve(records);
    }
    job.waiters.clear();
  }
  function joinDns(host, signal) {
    return new Promise((resolve, reject) => {
      let job = dnsJobs.get(host);
      if (!job) {
        job = { waiters: new Set() };
        dnsJobs.set(host, job);
        Promise.resolve().then(() => dnsLookup(host, { all:true, verbatim:true })).then(
          (records) => finishDns(host, job, null, records),
          (error) => finishDns(host, job, error),
        );
      }
      const waiter = { signal, resolve, reject, abort: null };
      waiter.abort = () => {
        if (!job.waiters.delete(waiter)) return;
        signal.removeEventListener("abort", waiter.abort);
        reject(timeoutError());
      };
      job.waiters.add(waiter);
      if (signal.aborted) waiter.abort(); else signal.addEventListener("abort", waiter.abort, { once:true });
    });
  }
  async function resolve(url, signal) {
    let records; try { records = await joinDns(url.hostname, signal); } catch (error) { if (error instanceof ImageProxyError) throw error; throw new ImageProxyError(502, "dns_failed"); }
    if (!Array.isArray(records) || !records.length || records.some((record) => !record || !isPublicIp(record.address, record.family))) throw new ImageProxyError(502, "unsafe_destination");
    return records.find(({family}) => family === 4) || records[0];
  }
  async function readBody(body, length, signal) {
    if (length !== undefined && (!/^\d+$/.test(String(length)) || Number(length) > maxBytes)) throw new ImageProxyError(413, "image_too_large");
    const chunks = []; let size = 0;
    const abort = () => destroy({body}); signal.addEventListener("abort", abort, {once:true});
    try { await withAbort((async () => { for await (const chunk of body) { if (signal.aborted) throw timeoutError(); const bytes = Buffer.from(chunk); if ((size += bytes.length) > maxBytes) throw new ImageProxyError(413, "image_too_large"); chunks.push(bytes); } })(), signal); return Buffer.concat(chunks,size); }
    catch (error) { destroy({body}); throw error; } finally { signal.removeEventListener("abort", abort); }
  }
  return { async fetch(value, { signal: clientSignal } = {}) {
    if (clientSignal?.aborted) throw timeoutError();
    let url = validateTarget(value); const stamp = now(); if (stamp - budget.started >= budgetWindowMs) budget = {started:stamp,count:0};
    if (budget.count >= requestBudget) throw new ImageProxyError(429,"request_budget","Image service is busy.");
    if (active >= maxActive) throw new ImageProxyError(503,"concurrency","Image service is busy.");
    budget.count++; active++; const controller = new AbortController(); let current;
    const abort = () => { controller.abort(); destroy(current); }; const deadline = setTimeout(abort, timeoutMs); clientSignal?.addEventListener("abort", abort, {once:true});
    try {
      for (let hop=0; hop<=maxRedirects; hop++) {
        const destination = await resolve(url,controller.signal);
        const lookup = (_host, lookupOptions, callback) => { const done = typeof lookupOptions === "function" ? lookupOptions : callback, all = typeof lookupOptions === "object" && lookupOptions?.all; done(null, all ? [{address:destination.address,family:destination.family}] : destination.address, all ? undefined : destination.family); };
        const pending = Promise.resolve(transport({url,lookup,signal:controller.signal,headers:{"User-Agent":"RSS Monitor Dashboard/2.0",Accept:"image/avif,image/webp,image/apng,image/*,*/*;q=0.8","Accept-Encoding":"identity"}}));
        pending.then((late) => { if (controller.signal.aborted) destroy(late); }, () => {});
        current = await withAbort(pending,controller.signal);
        const status = Number(current.statusCode), headers = current.headers || {};
        if ([301,302,303,307,308].includes(status)) { const location = headers.location || headers.Location; destroy(current); current = undefined; if (!location || hop === maxRedirects) throw new ImageProxyError(502,"redirect_failed"); url = validateTarget(new URL(location,url).toString()); continue; }
        if (status < 200 || status >= 300) throw new ImageProxyError(502,"upstream_status");
        if (String(headers["content-encoding"] || headers["Content-Encoding"] || "identity").toLowerCase() !== "identity") throw new ImageProxyError(502,"unsupported_encoding");
        const type = typeOf(headers); if (!SAFE_TYPES.has(type)) throw new ImageProxyError(415,"unsafe_content");
        const length = Object.hasOwn(headers,"content-length") ? headers["content-length"] : headers["Content-Length"];
        const body = await readBody(current.body,length,controller.signal); if (!hasSignature(type,body)) throw new ImageProxyError(415,"content_mismatch"); current = undefined; return {body,contentType:type};
      }
      throw new ImageProxyError(502,"redirect_failed");
    } catch (error) { destroy(current); if (controller.signal.aborted && !(error instanceof ImageProxyError)) throw timeoutError(); throw error instanceof ImageProxyError ? error : new ImageProxyError(502,"upstream_failed"); }
    finally { clearTimeout(deadline); clientSignal?.removeEventListener("abort",abort); active--; }
  } };
}
export { ImageProxyError };
