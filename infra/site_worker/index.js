// The site's one script. `POST /report` takes a report from a desktop (report_relay) and hands it to
// the Discord webhook kept as the secret DISCORD_REPORT_WEBHOOK; every other path is the static site.

const MAX_BODY = 9 << 20;
const MAX_TEXT = 4000;
const MAX_IMAGES = 10;
const MAX_DEVICE = 1000;
const KINDS = {
  bug: { title: "🐞 버그 제보", color: 0xe5484d },
  idea: { title: "💡 개선 건의", color: 0x3e9b4f },
};

const answer = (status) => new Response(null, { status });

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/report") return env.ASSETS.fetch(request);
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const { success } = await env.REPORT_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" });
    if (!success) return answer(429);
    if (!(Number(request.headers.get("Content-Length")) <= MAX_BODY)) return answer(413);

    let form, payload;
    try {
      form = await request.formData();
      payload = JSON.parse(String(form.get("payload")));
    } catch {
      return answer(400);
    }
    const kind = KINDS[payload?.kind];
    const text = typeof payload?.text === "string" ? payload.text : "";
    const version = typeof payload?.version === "string" ? payload.version : "";
    const device = typeof payload?.device === "string" ? payload.device : null;
    const images = [];
    for (let at = 0; at < MAX_IMAGES; at++) {
      const file = form.get(`image${at}`);
      if (!(file instanceof File)) break;
      if (!file.type.startsWith("image/")) return answer(400);
      images.push(file);
    }
    if (!kind || text.length > MAX_TEXT || version.length > 64 || (!text.trim() && !images.length)) return answer(400);

    const fields = [{ name: "버전", value: version || "?", inline: true }];
    if (device) fields.push({ name: "기기", value: "```\n" + device.replaceAll("`", "'").slice(0, MAX_DEVICE) + "\n```" });
    const out = new FormData();
    out.set("payload_json", JSON.stringify({
      username: "DliteLoom",
      allowed_mentions: { parse: [] },
      embeds: [{ title: kind.title, description: text || "(글 없음)", color: kind.color, fields, timestamp: new Date().toISOString() }],
      attachments: images.map((file, id) => ({ id, filename: file.name })),
    }));
    images.forEach((file, at) => out.set(`files[${at}]`, file, file.name));
    const sent = await fetch(env.DISCORD_REPORT_WEBHOOK, { method: "POST", body: out });
    return answer(sent.ok ? 204 : sent.status === 429 ? 429 : 502);
  },
};
