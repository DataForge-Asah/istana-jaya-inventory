import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowDownRight, ArrowLeft, ArrowUpRight, Check, Search } from 'lucide-react';
import { checkDuplicateReceipt, receiveReceiptStock } from '../api';
import { PROPOSED_CATEGORIES, suggestCategory } from './categorize';
import { findCandidates, searchStock, suggestDecision } from './matchItems';

const SOURCE_LABEL = {
  rule: 'dari nama barang',
  stock: 'dari barang mirip di stok',
  ai: 'tebakan AI',
};

function formatCurrency(value) {
  return new Intl.NumberFormat('id-ID').format(Number(value || 0));
}

function buildRows(items, candidates, stock, dbCategoryNames, isOutgoing) {
  return items.map((item, index) => {
    const guess = suggestCategory(item, stock, dbCategoryNames);
    const suggested = suggestDecision(candidates[index]);
    return {
      id: index,
      skip: false,
      qty: String(item.qty || ''),
      unit: item.unit || 'PCS',
      // Untuk struk keluar toko (OUT), jangan pilih otomatis "new" karena harus mencocokkan barang stok toko.
      decision: isOutgoing && suggested.type === 'new' ? { type: '', code: '' } : suggested,
      newName: item.name,
      category: guess.category,
      categorySource: guess.source,
      sellingPrice: '0',
      extra: [],
      query: '',
    };
  });
}

function CategorySelect({ value, onChange, dbCategories }) {
  const existingNames = new Set(dbCategories.map((c) => c.name.toLowerCase()));
  const unaddedProposed = PROPOSED_CATEGORIES.filter((name) => !existingNames.has(name.toLowerCase()));

  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pilih kategori…</option>
      {dbCategories.length > 0 && (
        <optgroup label="Kategori toko (database)">
          {dbCategories.map((c) => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
        </optgroup>
      )}
      {unaddedProposed.length > 0 && (
        <optgroup label="Usulan baru (otomatis didaftarkan jika dipilih)">
          {unaddedProposed.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export default function ReviewItems({ data, stock, categories, image, onBack, onDone }) {
  const dbCategoryNames = useMemo(() => categories.map((c) => c.name), [categories]);

  const [head, setHead] = useState({
    doc_type: data.doc_type,
    supplier: data.supplier,
    invoice_number: data.invoice_number,
    date: data.date,
  });

  const isOutgoing = head.doc_type === 'penjualan';
  const isIncoming = head.doc_type === 'pembelian_supplier';
  const direction = isOutgoing ? 'OUT' : 'IN';

  const candidates = useMemo(
    () => data.items.map((item) => findCandidates(item, stock)),
    [data, stock]
  );

  const byCode = useMemo(() => new Map(stock.map((item) => [item.code, item])), [stock]);
  const [rows, setRows] = useState(() => buildRows(data.items, candidates, stock, dbCategoryNames, data.doc_type === 'penjualan'));
  const [dup, setDup] = useState(false);
  const [force, setForce] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setDup(false);
    setForce(false);
    checkDuplicateReceipt(head.supplier, head.invoice_number).then((exists) => {
      if (!cancelled) setDup(exists);
    });
    return () => {
      cancelled = true;
    };
  }, [head.supplier, head.invoice_number]);

  const patchHead = (patch) => {
    setHead((current) => {
      const next = { ...current, ...patch };
      if (patch.doc_type === 'penjualan') {
        setRows((prevRows) => prevRows.map((row) => (
          row.decision.type === 'new' ? { ...row, decision: { type: '', code: '' } } : row
        )));
      }
      return next;
    });
  };
  const patchRow = (idx, patch) => setRows((current) => current.map((row, k) => (k === idx ? { ...row, ...patch } : row)));

  const sumLines = data.items.reduce((acc, item) => acc + (Number(item.line_total) || 0), 0);
  const totalMismatch = data.printed_total > 0 && Math.abs(sumLines - data.printed_total) > 1;

  const active = rows.filter((row) => !row.skip);
  const totalQtyToApply = active.reduce((acc, row) => {
    const q = Math.round(Number(row.qty) || 0);
    return q > 0 ? acc + q : acc;
  }, 0);

  const problems = [];
  if (!isIncoming && !isOutgoing) {
    problems.push('Pilih asal struk: Dari Luar Toko (stok bertambah) atau Dari Dalam Toko (stok berkurang).');
  }
  if (!active.length) problems.push('Tidak ada baris yang akan disimpan.');
  const undecided = active.filter((row) => !row.decision.type).length;
  if (undecided) {
    problems.push(
      isOutgoing
        ? `${undecided} barang keluar belum dicocokkan dengan barang di stok toko.`
        : `${undecided} barang belum ditentukan: cocokkan dengan stok atau tambah sebagai barang baru.`
    );
  }
  if (isOutgoing) {
    const newInOut = active.filter((row) => row.decision.type === 'new').length;
    if (newInOut) problems.push('Struk keluar toko tidak boleh membuat barang baru—cocokkan dengan barang yang sudah ada di stok.');

    const insufficient = active.filter((row) => {
      if (row.decision.type !== 'match') return false;
      const picked = byCode.get(row.decision.code);
      return picked && Math.round(Number(row.qty) || 0) > Number(picked.stock || 0);
    }).length;
    if (insufficient) problems.push(`${insufficient} barang memiliki jumlah keluar melebihi stok toko saat ini.`);
  }
  const badQty = active.filter((row) => !Number.isInteger(Number(row.qty)) || Number(row.qty) <= 0).length;
  if (badQty) problems.push(`${badQty} barang punya qty kosong, nol, atau bukan bilangan bulat positif.`);
  const badNew = active.filter((row) => row.decision.type === 'new' && (!row.newName.trim() || !row.category)).length;
  if (badNew) problems.push(`${badNew} barang baru wajib memiliki nama barang dan kategori.`);
  if (dup && !force) problems.push('Struk/faktur ini sudah pernah diproses. Centang konfirmasi di atas jika ingin menyimpan lagi.');

  async function submitSave() {
    setSaving(true);
    setError('');
    try {
      const lines = active.map((row) => {
        const original = data.items[row.id];
        const qty = Math.round(Number(row.qty));
        if (row.decision.type === 'match') {
          return {
            action: 'match',
            kode: row.decision.code,
            name: original.name || row.newName,
            qty,
            unit: row.unit,
          };
        }
        const matchedCat = categories.find((c) => c.name.toLowerCase() === row.category.toLowerCase());
        return {
          action: 'new',
          name: row.newName.trim(),
          category: row.category,
          category_id: matchedCat ? matchedCat.id : undefined,
          qty,
          unit: row.unit,
          selling_price: Math.max(0, Math.round(Number(row.sellingPrice || 0))),
        };
      });

      const result = await receiveReceiptStock({
        doc_type: head.doc_type,
        direction,
        supplier: head.supplier,
        invoice_number: head.invoice_number,
        date: head.date,
        force,
        lines,
      });

      onDone({
        ...result,
        direction: result?.direction || direction,
        total_qty: result?.total_qty ?? totalQtyToApply,
        invoice_number: head.invoice_number,
      });
    } catch (err) {
      if (err.status === 409 || err.code === 'DUPLICATE_RECEIPT' || err.message === 'DUPLICATE') {
        setDup(true);
        setError('Struk/faktur ini sudah pernah disimpan, jadi tidak disimpan ulang.');
      } else {
        setError(err.message || 'Gagal menyimpan hasil kalkulasi struk ke stok.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel receipt-review-panel">
      <div className="panel-heading">
        <div>
          <h2>Periksa hasil scan & kalkulasi stok</h2>
          <p>Stok diperbarui otomatis setelah Anda menekan tombol Simpan. Pastikan asal struk dan kecocokan barang sudah benar.</p>
        </div>
        <button type="button" className="button button-outline" onClick={onBack} disabled={saving}>
          <ArrowLeft size={15} />Scan Ulang
        </button>
      </div>

      {isIncoming && (
        <div className="receipt-direction-banner receipt-direction-in">
          <ArrowDownRight size={18} />
          <div>
            <strong>Struk dari Luar Toko (Masuk ke Toko · +IN)</strong>
            <span>AI mendeteksi nota/faktur ini dari pemasok luar. Total kalkulasi: <strong>+{formatCurrency(totalQtyToApply)} unit</strong> dari {active.length} item akan ditambahkan ke stok toko.</span>
          </div>
        </div>
      )}

      {isOutgoing && (
        <div className="receipt-direction-banner receipt-direction-out">
          <ArrowUpRight size={18} />
          <div>
            <strong>Struk dari Dalam Toko (Keluar dari Toko · −OUT)</strong>
            <span>AI mendeteksi struk ini berasal dari toko. Total kalkulasi: <strong>−{formatCurrency(totalQtyToApply)} unit</strong> dari {active.length} item akan mengurangi stok toko.</span>
          </div>
        </div>
      )}

      {!isIncoming && !isOutgoing && (
        <div className="receipt-notice receipt-notice-warn">
          <AlertTriangle size={16} />
          <span>Asal struk belum terdeteksi otomatis. Pilih jenis dokumen di bawah ini (dari luar toko untuk tambah stok, atau dari toko untuk kurangi stok).</span>
        </div>
      )}

      {image && (
        <details className="receipt-photo-preview">
          <summary>Lihat foto struk/faktur asli</summary>
          <img src={image.dataUrl} alt="Foto faktur" />
        </details>
      )}

      <div className="form-grid receipt-head-grid">
        <label className="form-field">
          <span>Asal struk / Jenis dokumen *</span>
          <select value={head.doc_type} onChange={(e) => patchHead({ doc_type: e.target.value })}>
            <option value="pembelian_supplier">Dari Luar Toko — Barang Masuk (+IN)</option>
            <option value="penjualan">Dari Dalam Toko — Barang Keluar (−OUT)</option>
            <option value="tidak_jelas">Belum jelas</option>
          </select>
        </label>
        <label className="form-field">
          <span>Penerbit struk (hanya deteksi asal & duplikasi, tidak disimpan)</span>
          <input value={head.supplier} onChange={(e) => patchHead({ supplier: e.target.value })} placeholder="Nama toko/supplier penerbit" />
        </label>
        <label className="form-field">
          <span>Nomor struk / faktur</span>
          <input value={head.invoice_number} onChange={(e) => patchHead({ invoice_number: e.target.value })} placeholder="Nomor faktur" />
        </label>
        <label className="form-field">
          <span>Tanggal dokumen</span>
          <input value={head.date} onChange={(e) => patchHead({ date: e.target.value })} placeholder="YYYY-MM-DD" />
        </label>
      </div>

      {!head.invoice_number.trim() && (
        <div className="receipt-notice receipt-notice-warn">
          <AlertTriangle size={16} />
          <span>Nomor faktur kosong sehingga duplikasi tidak dapat dideteksi otomatis. Isi nomor jika terlihat di foto.</span>
        </div>
      )}

      {dup && (
        <div className="receipt-notice receipt-notice-warn">
          <AlertTriangle size={16} />
          <div>
            <div>Struk/faktur dengan nomor ini sudah pernah diproses sebelumnya.</div>
            <label className="receipt-checkbox-inline">
              <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
              <span>Simpan lagi, saya sudah memastikan ini bukan struk ganda</span>
            </label>
          </div>
        </div>
      )}

      {totalMismatch && (
        <div className="receipt-notice receipt-notice-warn">
          <AlertTriangle size={16} />
          <span>Jumlah seluruh baris (Rp {formatCurrency(sumLines)}) berbeda dari total tercetak (Rp {formatCurrency(data.printed_total)}).</span>
        </div>
      )}

      <div className="receipt-items-list">
        {data.items.map((item, idx) => {
          const row = rows[idx];
          const cands = candidates[idx];
          const options = [
            ...cands.map((c) => ({ item: c.item, score: c.score })),
            ...row.extra
              .filter((x) => !cands.some((c) => c.item.code === x.code))
              .map((x) => ({ item: x, score: null })),
          ];
          const picked = row.decision.type === 'match' ? byCode.get(row.decision.code) : null;
          const searchResults = row.query.trim().length >= 2 ? searchStock(row.query, stock) : [];
          const selectValue = row.decision.type === 'match'
            ? `m:${row.decision.code}`
            : row.decision.type === 'new'
              ? 'new'
              : '';

          const qtyNum = Math.round(Number(row.qty) || 0);
          const nextStock = picked
            ? (isOutgoing ? Number(picked.stock) - qtyNum : Number(picked.stock) + qtyNum)
            : 0;
          const isOverStock = isOutgoing && picked && qtyNum > Number(picked.stock || 0);

          return (
            <div key={idx} className={`receipt-row-card ${row.skip ? 'skipped' : ''} ${item.uncertain && !row.skip ? 'uncertain' : ''}`}>
              <div className="receipt-row-top">
                <div>
                  <strong>{item.name || '(tanpa nama)'}</strong>
                  {item.model_code && <span className="receipt-model-chip">{item.model_code}</span>}
                  <div className="receipt-row-meta">
                    Di struk: {formatCurrency(item.qty)} {item.unit} × Rp {formatCurrency(item.unit_price)}
                    {item.discount_percent > 0 ? ` − ${item.discount_percent}%` : ''} = Rp {formatCurrency(item.line_total)}
                  </div>
                </div>
                <label className="receipt-checkbox-inline">
                  <input type="checkbox" checked={row.skip} onChange={(e) => patchRow(idx, { skip: e.target.checked })} />
                  <span>Abaikan</span>
                </label>
              </div>

              {item.uncertain && !row.skip && (
                <div className="receipt-notice receipt-notice-warn">
                  <AlertTriangle size={15} />
                  <span>AI kurang yakin dengan pembacaan baris ini. Cocokkan kembali dengan foto struk.</span>
                </div>
              )}

              {item.handwritten_note && !row.skip && (
                <div className="receipt-notice receipt-notice-warn">
                  <AlertTriangle size={15} />
                  <span>Catatan tulisan tangan: {item.handwritten_note}. Pastikan qty di bawah sudah tepat.</span>
                </div>
              )}

              {!row.skip && (
                <div className="receipt-row-controls">
                  <div className="form-grid">
                    <label className="form-field">
                      <span>{isOutgoing ? 'Qty keluar *' : 'Qty masuk *'}</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={row.qty}
                        onChange={(e) => patchRow(idx, { qty: e.target.value })}
                      />
                    </label>
                    <label className="form-field">
                      <span>Satuan</span>
                      <input value={row.unit} onChange={(e) => patchRow(idx, { unit: e.target.value })} />
                    </label>
                    <label className="form-field form-field-wide">
                      <span>{isOutgoing ? 'Kurangi stok barang *' : 'Masuk ke barang *'}</span>
                      <select
                        value={selectValue}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '') patchRow(idx, { decision: { type: '', code: '' } });
                          else if (val === 'new') patchRow(idx, { decision: { type: 'new', code: '' } });
                          else patchRow(idx, { decision: { type: 'match', code: val.slice(2) } });
                        }}
                      >
                        <option value="">{isOutgoing ? 'Pilih barang di stok toko…' : 'Pilih barang atau buat baru…'}</option>
                        {options.map(({ item: opt, score }) => (
                          <option key={opt.code} value={`m:${opt.code}`}>
                            {opt.code} — {opt.name} (stok {formatCurrency(opt.stock)} {opt.unit})
                            {score ? ` · cocok ${Math.round(score * 100)}%` : ''}
                          </option>
                        ))}
                        {!isOutgoing && <option value="new">+ Tambah sebagai barang baru</option>}
                      </select>
                    </label>
                  </div>

                  {picked && qtyNum > 0 && (
                    <div className={`receipt-stock-preview ${isOverStock ? 'receipt-stock-preview-danger' : isOutgoing ? 'receipt-stock-preview-out' : ''}`}>
                      Kalkulasi stok <strong>{picked.name}</strong>: {formatCurrency(picked.stock)}{' '}
                      {isOutgoing ? `− ${formatCurrency(qtyNum)}` : `+ ${formatCurrency(qtyNum)}`} →{' '}
                      <strong>{formatCurrency(nextStock)} {picked.unit}</strong>
                      {isOverStock && ' (Melebihi stok tersedia!)'}
                    </div>
                  )}

                  {!isOutgoing && row.decision.type === 'new' && (
                    <div className="form-grid receipt-new-fields">
                      <label className="form-field">
                        <span>Nama barang baru *</span>
                        <input value={row.newName} onChange={(e) => patchRow(idx, { newName: e.target.value })} />
                      </label>
                      <label className="form-field">
                        <span>Kategori *</span>
                        <CategorySelect
                          value={row.category}
                          onChange={(val) => patchRow(idx, { category: val, categorySource: '' })}
                          dbCategories={categories}
                        />
                        {row.category && row.categorySource && (
                          <small className="field-hint">
                            Saran otomatis ({SOURCE_LABEL[row.categorySource]}). Ubah jika kurang tepat.
                          </small>
                        )}
                      </label>
                      <label className="form-field">
                        <span>Harga jual toko (Rp, opsional)</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={row.sellingPrice}
                          onChange={(e) => patchRow(idx, { sellingPrice: e.target.value })}
                          placeholder="0"
                        />
                        <small className="field-hint">Harga beli supplier pada faktur tidak disimpan demi privasi toko.</small>
                      </label>
                    </div>
                  )}

                  <details className="receipt-manual-search">
                    <summary><Search size={13} /> Cari barang lain di stok</summary>
                    <input
                      placeholder="Ketik minimal 2 huruf nama atau kode barang…"
                      value={row.query}
                      onChange={(e) => patchRow(idx, { query: e.target.value })}
                    />
                    {searchResults.length > 0 && (
                      <div className="receipt-search-results">
                        {searchResults.map((match) => (
                          <button
                            key={match.code}
                            type="button"
                            className="button button-outline button-small"
                            onClick={() => patchRow(idx, {
                              decision: { type: 'match', code: match.code },
                              extra: row.extra.some((x) => x.code === match.code) ? row.extra : [...row.extra, match],
                              query: '',
                            })}
                          >
                            {match.code} — {match.name} (stok {formatCurrency(match.stock)})
                          </button>
                        ))}
                      </div>
                    )}
                    {row.query.trim().length >= 2 && !searchResults.length && (
                      <div className="field-hint">Tidak ada barang yang cocok.</div>
                    )}
                  </details>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {error && <div className="inline-error"><AlertCircle size={15} />{error}</div>}

      {problems.length > 0 && (
        <ul className="receipt-problems-list">
          {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}

      <div className="form-actions">
        <button type="button" className="button button-outline" onClick={onBack} disabled={saving}>
          Scan Ulang
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={saving || problems.length > 0}
          onClick={submitSave}
        >
          <Check size={16} />
          {saving
            ? 'Menyimpan kalkulasi stok…'
            : isOutgoing
              ? `Simpan Stok Keluar (−${formatCurrency(totalQtyToApply)})`
              : `Simpan Stok Masuk (+${formatCurrency(totalQtyToApply)})`}
        </button>
      </div>
    </div>
  );
}
