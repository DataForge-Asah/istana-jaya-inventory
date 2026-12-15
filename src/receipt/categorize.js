// Saran otomatis kategori barang dari faktur:
// 1) "rule"  : kata kunci pada nama barang
// 2) "stock" : kemiripan nama dengan barang yang sudah ada di stok
// 3) "ai"    : tebakan kategori dari Gemini

import { findCandidates, normalizeText } from './matchItems';

export const PROPOSED_CATEGORIES = [
  'Stop Kontak & Steker',
  'Kabel',
  'MCB/Pengaman',
  'Lainnya',
];

const RULES = [
  ['Lem', [/\bLEM\b/, /\bGLUE\b/, /\bRUGLUE\b/]],
  ['Kuas', [/\bKUAS\b/, /\bROLLER\b/, /\bROL CAT\b/]],
  ['Meteran', [/\bMETERAN\b/, /\bMETER GULUNG\b/]],
  ['Kran Air', [/\bKRAN\b/, /\bKERAN\b/, /\bFAUCET\b/]],
  ['Bola Lampu', [/\bBOLA LAMPU\b/, /\bLAMPU\b/, /\bBOHLAM\b/, /\bLED\b/]],
  ['MCB/Pengaman', [/\bMCB\b/, /\bMCCB\b/, /\bSEKRING\b/, /\bSIKRING\b/, /\bPENGAMAN\b/, /\bELCB\b/]],
  ['Kabel', [/\bKABEL\b/, /\bKBL\b/, /\bNYM\b/, /\bNYA\b/, /\bNYYHY\b/, /\bKABEL ROL\b/]],
  ['Stop Kontak & Steker', [/\bSK\b/, /\bSTOP KONTAK\b/, /\bSTEKER\b/, /\bSTECKER\b/, /\bCOLOKAN\b/, /\bTERMINAL\b/]],
  ['Pipa', [/\bPIPA\b/, /\bPVC\b/]],
  ['Cat', [/\bCAT\b/, /\bPLAMUR\b/, /\bTHINNER\b/, /\bPELITUR\b/]],
];

function byRule(name) {
  const text = normalizeText(name);
  let best = null;
  for (const [category, patterns] of RULES) {
    for (const re of patterns) {
      const match = re.exec(text);
      if (match && (best === null || match.index < best.index)) {
        best = { category, index: match.index };
      }
    }
  }
  return best ? best.category : '';
}

function byStock(item, stockItems) {
  const [top] = findCandidates(item, stockItems, { limit: 1, min: 0.6 });
  return top?.item?.category || top?.item?.kategori || '';
}

function matchAllowedCategory(candidateName, availableNames) {
  if (!candidateName) return '';
  const exact = availableNames.find((name) => name.toLowerCase() === candidateName.toLowerCase());
  return exact || '';
}

export function suggestCategory(item, stockItems = [], dbCategoryNames = []) {
  const allowed = [...new Set([...dbCategoryNames, ...PROPOSED_CATEGORIES])];

  const rule = matchAllowedCategory(byRule(item?.name), allowed);
  if (rule) return { category: rule, source: 'rule' };

  const fromStock = matchAllowedCategory(byStock(item, stockItems), allowed);
  if (fromStock) return { category: fromStock, source: 'stock' };

  const fromAi = matchAllowedCategory(item?.category, allowed);
  if (fromAi) return { category: fromAi, source: 'ai' };

  return { category: '', source: '' };
}
