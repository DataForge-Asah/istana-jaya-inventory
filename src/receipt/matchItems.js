// Pencocokan barang di faktur dengan barang yang sudah ada di database stok toko.

const STOP = new Set(['PCS', 'PC', 'BUAH', 'UNIT', 'DAN', 'DGN']);
const UNIT_RE = /(\d)\s+(W|A|V|MM|CM|M|KG|GR|L|X|INCH|IN)\b/g;

export function normalizeText(value = '') {
  return String(value)
    .toUpperCase()
    .replace(/S\/K/g, 'SK')
    .replace(/[^A-Z0-9./+\s-]/g, ' ')
    .replace(UNIT_RE, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalizeText(value)
    .split(/[\s/+]+/)
    .map((t) => t.replace(/-/g, '').replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !STOP.has(t));
}

const compact = (value) => normalizeText(value).replace(/[^A-Z0-9]/g, '');
const hasDigit = (token) => /\d/.test(token);

export function scoreOne(scanned, stockName) {
  const setA = new Set(tokens(scanned?.name || ''));
  const setB = new Set(tokens(stockName || ''));

  const mc = compact(scanned?.model_code || '');
  if (mc.length >= 4 && hasDigit(mc) && (setB.has(mc) || compact(stockName).includes(mc))) {
    return 0.95;
  }

  let inter = 0;
  setA.forEach((token) => {
    if (setB.has(token)) inter += 1;
  });
  if (inter === 0 || setA.size + setB.size === 0) return 0;

  let score = (2 * inter) / (setA.size + setB.size);

  const specA = [...setA].filter(hasDigit);
  const specB = [...setB].filter(hasDigit);
  if (specA.length && specB.length && !specA.some((token) => setB.has(token))) {
    score *= 0.35;
  }

  return score;
}

export function findCandidates(scanned, items = [], { limit = 3, min = 0.35 } = {}) {
  return items
    .map((item) => ({ item, score: scoreOne(scanned, item.name ?? item.nama_barang ?? '') }))
    .filter((candidate) => candidate.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function suggestDecision(candidates) {
  if (!candidates.length) return { type: 'new', code: '' };
  const [top, second] = candidates;
  if (top.score >= 0.8 && (!second || top.score - second.score >= 0.1)) {
    return { type: 'match', code: top.item.code ?? top.item.kode ?? '' };
  }
  return { type: '', code: '' };
}

export function searchStock(query, items = [], limit = 5) {
  const q = normalizeText(query);
  if (q.length < 2) return [];
  const byScore = findCandidates({ name: query, model_code: '' }, items, { limit, min: 0.2 }).map((c) => c.item);
  const bySubstring = items.filter((item) => {
    const nameMatch = normalizeText(item.name ?? item.nama_barang ?? '').includes(q);
    const codeMatch = normalizeText(item.code ?? item.kode ?? '').includes(q);
    return nameMatch || codeMatch;
  });
  const seen = new Set();
  return [...bySubstring, ...byScore]
    .filter((item) => {
      const code = item.code ?? item.kode ?? item.id;
      if (seen.has(code)) return false;
      seen.add(code);
      return true;
    })
    .slice(0, limit);
}
