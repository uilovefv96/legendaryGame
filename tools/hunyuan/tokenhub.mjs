import { check, MiB } from './assets.mjs';

// 不打印服务端正文、签名 URL 或 fetch 原始异常，避免把鉴权信息带入日志。
async function receive(fetcher, url, options, limit, timeout) {
  let response;
  try {
    response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  } catch { throw new Error('连接失败或超时'); }
  check(response.ok, `请求失败：HTTP ${response.status}`);
  check(Number(response.headers.get('content-length')) <= limit, '响应超过大小限制');
  let size = 0;
  const chunks = [];
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw new Error();
      chunks.push(chunk);
    }
  } catch { throw new Error('读取中断或响应超过大小限制'); }
  return Buffer.concat(chunks);
}

export function tokenHub(key, fetcher = fetch) {
  check(typeof key === 'string' && /^\S+$/.test(key), '请在本机设置 TOKENHUB_API_KEY');
  async function post(action, payload) {
    const bytes = await receive(fetcher, `https://tokenhub.tencentmaas.com/v1/api/3d/${action}`, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, MiB, 60000);
    try { return JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error('接口响应不是有效 JSON'); }
  }
  return {
    submit: body => post('submit', body),
    query: (model, id) => post('query', { model, id }),
    download(link, limit) {
      let url;
      try { url = new URL(link); } catch { throw new Error('缺少有效下载地址'); }
      check(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /\.(myqcloud\.com|tencentcos\.cn|tencentcos\.com|tencentmaas\.com)$/.test(url.hostname),
        '下载来源不在腾讯域名白名单，请先核对');
      // COS 下载使用返回的临时链接，不能附带 TokenHub 密钥。
      return receive(fetcher, url, {}, limit, 180000);
    },
  };
}
