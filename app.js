// AI 智慧穿搭顧問：網頁版（邏輯對應 Colab「AI穿搭顧問_Groq文字版」）
const API_BASE = 'https://api.groq.com/openai/v1';
const MAX_SIDE = 1536;
const KEY_STORAGE = 'groq_api_key';

// 依優先順序排列、已知支援圖片輸入的 Groq 模型（與筆記本相同）
const VISION_PREFERENCE = [
  'qwen/qwen3.8-27b',
  'qwen/qwen3.6-27b',
  'qwen/qwen3-vl-32b-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];

const $ = (id) => document.getElementById(id);
const photos = { front: null, side: null }; // 前處理後的 JPEG data URL
let lastReport = null;
let lastTitle = '';
let cachedModel = null;

// ---------- API Key ----------
$('apiKey').value = localStorage.getItem(KEY_STORAGE) || '';
$('toggleKey').addEventListener('click', () => {
  const show = $('apiKey').type === 'password';
  $('apiKey').type = show ? 'text' : 'password';
  $('toggleKey').textContent = show ? '隱藏' : '顯示';
});
function saveKey() {
  const key = $('apiKey').value.trim();
  if ($('rememberKey').checked && key) localStorage.setItem(KEY_STORAGE, key);
  else localStorage.removeItem(KEY_STORAGE);
}
$('apiKey').addEventListener('change', () => { cachedModel = null; saveKey(); });
$('rememberKey').addEventListener('change', saveKey);
$('modelOverride').addEventListener('change', () => { cachedModel = null; });

// ---------- 照片前處理：轉正方向、轉 JPEG、長邊縮到 1536 px ----------
async function preprocess(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('這個圖片格式瀏覽器讀不了（例如 iPhone 的 HEIC），請改用 JPG 或 PNG。');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

function bindPhoto(inputId, slot, dropId, imgId) {
  $(inputId).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    photos[slot] = null;
    $(dropId).classList.remove('has-img');
    if (!file) return;
    try {
      photos[slot] = await preprocess(file);
      $(imgId).src = photos[slot];
      $(dropId).classList.add('has-img');
      setStatus('');
    } catch (err) {
      e.target.value = '';
      setStatus(err.message, true);
    }
  });
}
bindPhoto('front', 'front', 'dropFront', 'prevFront');
bindPhoto('side', 'side', 'dropSide', 'prevSide');

function setStatus(msg, isError = false) {
  $('status').textContent = msg;
  $('status').classList.toggle('error', isError);
}

// ---------- Groq API ----------
async function groqFetch(path, key, body) {
  const res = await fetch(API_BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { msg = JSON.parse(text).error?.message || text; } catch {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return JSON.parse(text);
}

async function pickModel(key) {
  const override = $('modelOverride').value.trim();
  if (override) return override;
  if (cachedModel) return cachedModel;
  const data = await groqFetch('/models', key);
  const available = data.data.map((m) => m.id).sort();
  const picks = VISION_PREFERENCE.filter((m) => available.includes(m))
    .concat(available.filter((m) => /-vl|vision/i.test(m)));
  if (!picks.length) throw new Error('你的 Key 找不到支援圖片的模型，請在「進階設定」手動指定模型。可用模型：' + available.join(', '));
  cachedModel = picks[0];
  return cachedModel;
}

function buildUserPrompt(occasion, style, height, extra) {
  const lines = [`穿搭場合：${occasion}`, `風格偏好：${style}`];
  if (height) lines.push(`身高：約 ${height} 公分`);
  if (extra) lines.push(`其他需求：${extra}`);
  lines.push('請依照規則分析照片中的人物，並輸出完整報告。');
  return lines.join('\n');
}

// 簡易欄位檢查（取代筆記本的 pydantic 驗證）
function validateReport(r) {
  const need = (cond, field) => { if (!cond) throw new Error('欄位不完整：' + field); };
  const isArr = Array.isArray;
  need(r && typeof r === 'object', '整份報告');
  need(r.photo_check && isArr(r.photo_check.issues), 'photo_check');
  for (const k of ['head_to_body', 'shoulder_vs_hip', 'waist_definition', 'upper_vs_lower', 'legs'])
    need(r.proportions && typeof r.proportions[k] === 'string', 'proportions.' + k);
  need(r.body_shape && r.body_shape.shape && isArr(r.body_shape.evidence), 'body_shape');
  r.body_shape.confidence = Number(r.body_shape.confidence) || 0;
  for (const k of ['strengths', 'styling_principles', 'recommended_outfit', 'avoid_list', 'color_palette'])
    need(isArr(r[k]), k);
  for (const it of r.recommended_outfit) {
    for (const k of ['category', 'item', 'color', 'material', 'fit', 'reason', 'styling_tip']) need(typeof it[k] === 'string', 'recommended_outfit.' + k);
    if (!isArr(it.search_keywords)) it.search_keywords = [];
  }
  for (const a of r.avoid_list) for (const k of ['item', 'reason', 'alternative']) need(typeof a[k] === 'string', 'avoid_list.' + k);
  for (const k of ['occasion_note', 'outfit_look', 'backup_option']) need(typeof r[k] === 'string', k);
  return r;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function analyze({ key, images, occasion, style, height, extra, temperature, reasoning }, retries = 4) {
  const model = await pickModel(key);
  const content = [];
  images.forEach((url, i) => {
    content.push({ type: 'text', text: `【${i === 0 ? '正面照' : '側面照'}】` });
    content.push({ type: 'image_url', image_url: { url } });
  });
  content.push({ type: 'text', text: buildUserPrompt(occasion, style, height, extra) });

  const body = {
    model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content }],
    temperature,
    max_completion_tokens: 8000,
    response_format: { type: 'json_object' },
  };
  if (model.startsWith('qwen/qwen3.')) {
    body.reasoning_effort = reasoning;
    if (reasoning !== 'none') body.reasoning_format = 'hidden';
  }

  for (let attempt = 0; attempt < retries; attempt++) {
    const t0 = performance.now();
    try {
      setStatus(attempt ? `第 ${attempt + 1} 次嘗試中…（模型：${model}）` : `AI 分析中，大約需要 10~30 秒…（模型：${model}）`);
      const resp = await groqFetch('/chat/completions', key, body);
      let raw = resp.choices[0].message.content || '';
      raw = raw.replace(/^```(?:json)?\s*|\s*```$/g, '');
      const report = validateReport(JSON.parse(raw));
      return { report, secs: ((performance.now() - t0) / 1000).toFixed(1), model };
    } catch (err) {
      const last = attempt === retries - 1;
      if (err.status === 401) throw new Error('API Key 無效，請確認是否複製完整（開頭是 gsk_）。');
      const retryable = !err.status || [429, 500, 502, 503].includes(err.status) || /json_validate_failed|over capacity|rate_limit/i.test(err.message);
      if (last || (err.status && !retryable)) throw err;
      if (err instanceof SyntaxError || err.message.startsWith('欄位不完整')) {
        setStatus('🔁 模型輸出的 JSON 不完整，重新產生一次…');
        continue;
      }
      if (err instanceof TypeError) throw new Error('連不到 Groq（網路問題或被瀏覽器擋下）：' + err.message);
      const wait = 15 * (attempt + 1);
      for (let s = wait; s > 0; s--) {
        setStatus(`⏳ 伺服器忙碌或超過免費額度的頻率限制，${s} 秒後重試…`);
        await sleep(1000);
      }
    }
  }
}

// ---------- 顯示報告 ----------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function shopLink(keyword) {
  return el('a', { href: 'https://www.google.com/search?tbm=shop&q=' + encodeURIComponent(keyword), target: '_blank', rel: 'noopener' }, '🔍 ' + keyword);
}

function renderReport(r) {
  const s = r.body_shape;
  const out = [];
  const pc = r.photo_check;
  if (!pc.usable || !pc.is_full_body) out.push(el('div', { class: 'notice' }, '⚠️ 照片可能不適合分析：' + (pc.issues.join('、') || '請換一張從頭到腳完整入鏡的照片')));
  else if (pc.issues.length) out.push(el('div', { class: 'notice' }, 'ℹ️ 判斷時已考慮：' + pc.issues.join('、')));

  const p = r.proportions;
  out.push(
    el('h3', {}, '📏 身形比例分析'),
    el('p', {}, el('span', { class: 'shape-badge' }, s.shape), el('span', { class: 'confidence' }, `信心 ${Math.round(s.confidence * 100)}%`)),
    el('ul', {}, s.evidence.map((e) => el('li', {}, e))),
    el('table', { class: 'prop-table' },
      [['頭身比', p.head_to_body], ['肩臀比', p.shoulder_vs_hip], ['腰線', p.waist_definition], ['上下身', p.upper_vs_lower], ['腿部', p.legs]]
        .map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))),
    el('h3', {}, '✨ 可以強調的優點'),
    el('ul', {}, r.strengths.map((x) => el('li', {}, x))),
    el('h3', {}, '🧭 修飾原則'),
    el('ul', {}, r.styling_principles.map((x) => el('li', {}, x))),
    el('h3', {}, '👗 推薦穿搭（整套）'),
    el('div', { class: 'items' }, r.recommended_outfit.map((x) =>
      el('div', { class: 'item' },
        el('h4', {}, el('span', { class: 'cat' }, x.category), x.item),
        el('dl', {},
          el('dt', {}, '顏色'), el('dd', {}, x.color),
          el('dt', {}, '材質'), el('dd', {}, x.material),
          el('dt', {}, '版型'), el('dd', {}, x.fit),
          el('dt', {}, '為什麼適合'), el('dd', {}, x.reason),
          el('dt', {}, '穿法'), el('dd', {}, x.styling_tip),
          x.search_keywords.length ? [el('dt', {}, '搜尋關鍵字'), el('dd', { class: 'tags' }, x.search_keywords.map(shopLink))] : null,
        )))),
    el('h3', {}, '🪞 穿上後的樣子'),
    el('div', { class: 'look' }, el('p', { style: 'margin:0' }, r.outfit_look),
      el('div', { class: 'palette' }, '🎨 配色：', r.color_palette.map((c) => el('span', {}, c)))),
    el('h3', {}, '🔄 替代方案'),
    el('p', {}, r.backup_option),
    el('h3', {}, '⚠️ 避雷指南'),
    el('table', { class: 'avoid-table' },
      el('tr', {}, el('th', {}, '避開'), el('th', {}, '原因'), el('th', {}, '改穿')),
      r.avoid_list.map((a) => el('tr', {}, el('td', {}, a.item), el('td', {}, a.reason), el('td', {}, a.alternative)))),
    el('h3', {}, '📍 場合提醒'),
    el('p', {}, r.occasion_note),
  );
  $('report').replaceChildren(...out);
}

// 與筆記本 to_markdown() 相同格式，供下載
function toMarkdown(r, title = '') {
  const s = r.body_shape;
  const out = [title ? `### ${title}` : ''];
  if (!r.photo_check.usable || !r.photo_check.is_full_body) out.push('> ⚠️ 照片可能不適合分析：' + r.photo_check.issues.join('、'));
  else if (r.photo_check.issues.length) out.push('> ℹ️ 判斷時已考慮：' + r.photo_check.issues.join('、'));
  out.push('#### 📏 身形比例分析',
    `- **身形判斷：${s.shape}**（信心 ${Math.round(s.confidence * 100)}%）`,
    ...s.evidence.map((e) => `  - ${e}`),
    `- 頭身比：${r.proportions.head_to_body}`,
    `- 肩臀比：${r.proportions.shoulder_vs_hip}`,
    `- 腰線：${r.proportions.waist_definition}`,
    `- 上下身：${r.proportions.upper_vs_lower}`,
    `- 腿部：${r.proportions.legs}`,
    '#### ✨ 可以強調的優點', ...r.strengths.map((x) => `- ${x}`),
    '#### 🧭 修飾原則', ...r.styling_principles.map((x) => `- ${x}`),
    '#### 👗 推薦穿搭（整套）',
    ...r.recommended_outfit.map((x) => `- **【${x.category}】${x.item}**\n  - 顏色：${x.color}｜材質：${x.material}\n  - 版型：${x.fit}\n  - 為什麼適合：${x.reason}\n  - 穿法：${x.styling_tip}\n  - 🔍 搜尋關鍵字：${x.search_keywords.join('、')}`),
    '#### 🪞 穿上後的樣子', r.outfit_look,
    '🎨 配色：' + r.color_palette.join('　'),
    '#### 🔄 替代方案', r.backup_option,
    '#### ⚠️ 避雷指南', '| 避開 | 原因 | 改穿 |', '|---|---|---|',
    ...r.avoid_list.map((a) => `| ${a.item} | ${a.reason} | ${a.alternative} |`),
    `#### 📍 場合提醒\n${r.occasion_note}`);
  return out.join('\n');
}

function showReport(report, title) {
  lastReport = report;
  lastTitle = title;
  $('resultTitle').textContent = title;
  renderReport(report);
  $('result').classList.remove('hidden');
  $('result').scrollIntoView({ behavior: 'smooth' });
}

// ---------- 事件 ----------
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = $('apiKey').value.trim();
  if (!key) { setStatus('請先在上方貼上 Groq API Key。', true); $('apiKey').focus(); return; }
  if (!photos.front) { setStatus('請先上傳正面全身照。', true); return; }
  saveKey();
  const occasion = $('occasion').value;
  const style = $('style').value;
  $('submit').disabled = true;
  try {
    const { report, secs } = await analyze({
      key,
      images: [photos.front, photos.side].filter(Boolean),
      occasion, style,
      height: Number($('height').value) || null,
      extra: $('extra').value.trim(),
      temperature: Number($('temperature').value) || 0.4,
      reasoning: $('reasoning').value,
    });
    setStatus(`✅ 完成，用了 ${secs} 秒`);
    showReport(report, `${occasion}｜${style}`);
  } catch (err) {
    setStatus('❌ 分析失敗：' + err.message, true);
  } finally {
    $('submit').disabled = false;
  }
});

$('demo').addEventListener('click', () => {
  setStatus('這是示意範例（梨形＋正式面試＋簡約俐落），不是 AI 實際分析的結果。');
  showReport(SAMPLE_REPORT, '範例報告｜正式面試｜簡約俐落');
});

$('download').addEventListener('click', () => {
  if (!lastReport) return;
  const blob = new Blob([toMarkdown(lastReport, lastTitle)], { type: 'text/markdown;charset=utf-8' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `穿搭報告_${lastTitle.replace(/[｜|\s]/g, '_')}.md` });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
});

$('print').addEventListener('click', () => window.print());
