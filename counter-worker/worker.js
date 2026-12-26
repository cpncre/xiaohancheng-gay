/**
 * 小翰呈是gay · 自建见证计数 Worker（Cloudflare Workers + D1，可选方案）
 * ---------------------------------------------------------------------------
 * 什么时候用它：不想依赖第三方免费计数服务、想要自己的数据与防刷规则时。
 * 接口与 Abacus 保持一致，页面只改 COUNTER.api 即可切换。
 *
 * 部署步骤：
 * 1. Cloudflare 控制台 → Storage & Databases → D1 → 创建数据库（例：xhc-counter）
 * 2. 打开该数据库的 Console，执行：
 *      CREATE TABLE IF NOT EXISTS counters (
 *        name  TEXT PRIMARY KEY,
 *        value INTEGER NOT NULL DEFAULT 0
 *      );
 * 3. 创建 Worker → Settings → Bindings → D1 database，变量名填 DB，绑定上面的数据库
 * 4. 把本文件内容贴入 Worker 编辑器，Deploy
 * 5. 修改 index.html 里的 COUNTER 配置：
 *      api: 'https://<你的worker>.<你的子域>.workers.dev',
 *      live: false,   // Worker 版没有 SSE，页面会自动改为每 20 秒轮询
 * 6. （可选）给 Worker 绑定自定义域名；需要防刷可在 Cloudflare 加 Rate Limiting 规则
 *
 * 接口：
 *   GET /hit/:namespace/:key  → 原子 +1，返回 {"value": n}
 *   GET /get/:namespace/:key  → 只读，返回 {"value": n}；不存在返回 404 {"error":"Key not found"}
 *   namespace / key 规则与 Abacus 相同：3–64 位的字母、数字、_ - .
 */
export default {
  async fetch(request, env) {
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'Content-Type'
    };
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return json({ error: 'Method Not Allowed' }, 405);

    const { pathname } = new URL(request.url);
    const match = pathname.match(/^\/(hit|get)\/([A-Za-z0-9_.-]{3,64})\/([A-Za-z0-9_.-]{3,64})$/);
    if (!match) return json({ error: 'Not Found' }, 404);

    const action = match[1];
    const name = match[2] + ':' + match[3];

    try {
      if (action === 'hit') {
        const row = await env.DB.prepare(
          'INSERT INTO counters (name, value) VALUES (?, 1) ' +
          'ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value'
        ).bind(name).first();
        return json({ value: row.value });
      }
      const row = await env.DB.prepare('SELECT value FROM counters WHERE name = ?').bind(name).first();
      if (!row) return json({ error: 'Key not found' }, 404);
      return json({ value: row.value });
    } catch (e) {
      return json({ error: 'Counter unavailable' }, 500);
    }
  }
};
