import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight,
  Boxes, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight,
  ClipboardList, Download, Eye, EyeOff, FileSpreadsheet, Filter, LayoutDashboard, LockKeyhole,
  LogOut, Menu, Moon, Package, Pencil, Plus, Printer, QrCode, RefreshCw, RotateCcw, Search, ShieldCheck, ShoppingCart, Sparkles, Sun, Trash2, Upload, X, XCircle,
} from 'lucide-react';
import { createItem, deleteItem, deleteStockLog, forceDeleteProduct, forceDeleteStockLog, getActivities, getBackupItems, getCategories, getItems, getProductStockLogs, getStockLogs, importItems, isMockMode, restoreProduct, restoreStockLog, setUnauthorizedHandler, suggestItem, updateItem, updateStock, updateStockLog } from './api';
import { loginOwner, logoutOwner, restoreOwnerSession, updateOwnerProfile } from './auth';
import { exportInventoryExcel, exportInventoryTemplateExcel, exportRestockExcel, exportStockLogsExcel, exportStockLogsPdf, readExcelInventory } from './excel';
import { BarcodeSvg, downloadBarcodePng, generateEan13, printBarcodeLabels } from './BarcodeLabel';
import BarcodeScannerModal from './BarcodeScannerModal';
import ReceiptScannerPage from './receipt/ReceiptScannerPage';

const emptyForm = {
  code: '', name: '', category: '', category_id: '', stock: '', price: '0', unit: 'pcs', min_stock: '5',
  dept: '', barcode: '', location: '', description: '',
};

function getStatus(item) {
  if (Number(item.stock) <= 0) return 'Habis';
  if (Number(item.stock) <= Number(item.min_stock ?? 5)) return 'Stok rendah';
  return 'Tersedia';
}

function formatCurrency(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

// Pencarian toleran terhadap salah ketik ringan, misalnya "lamu" untuk "Lampu".
function normalizeSearch(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function editDistance(left, right) {
  const a = normalizeSearch(left);
  const b = normalizeSearch(right);
  if (!a || !b) return Math.max(a.length, b.length);
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

function matchesItem(item, query) {
  const rawQuery = String(query || '').trim().toLowerCase();
  if (!rawQuery) return true;
  const searchable = `${item.name || ''} ${item.code || ''} ${item.barcode || ''} ${item.category || ''}`;
  const normalizedQuery = normalizeSearch(rawQuery);
  const normalizedText = normalizeSearch(searchable);
  if (normalizedText.includes(normalizedQuery)) return true;
  const queryWords = rawQuery.split(/\s+/).map(normalizeSearch).filter(Boolean);
  const itemWords = searchable.toLowerCase().split(/[^a-z0-9]+/).map(normalizeSearch).filter(Boolean);
  return queryWords.every((word) => itemWords.some((candidate) => {
    if (candidate.includes(word) || word.includes(candidate)) return true;
    if (word.length < 4 || candidate.length < 4) return false;
    return editDistance(word, candidate) <= (word.length >= 8 ? 2 : 1);
  }));
}

function StatusBadge({ item }) {
  const status = getStatus(item);
  const Icon = status === 'Tersedia' ? CheckCircle2 : status === 'Stok rendah' ? AlertTriangle : XCircle;
  return <span className="status-stack">
    <span className={`status-badge ${status === 'Tersedia' ? 'status-ok' : status === 'Stok rendah' ? 'status-low' : 'status-out'}`}><Icon size={13} />{status}</span>
    {item.needs_stock_check && <span className="stock-check-badge">Perlu dicek</span>}
  </span>;
}

function Sidebar({ page, setPage, mobileOpen, setMobileOpen }) {
  const navGroups = [
    {
      title: 'UTAMA',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      ],
    },
    {
      title: 'INVENTARIS',
      items: [
        { id: 'items', label: 'Daftar Barang', icon: Boxes },
      ],
    },
    {
      title: 'STOK & PENGADAAN',
      items: [
        { id: 'stock', label: 'Update Stok', icon: RefreshCw },
        { id: 'history', label: 'Riwayat Stok', icon: ClipboardList },
        { id: 'restock', label: 'Rekomendasi Restok', icon: ShoppingCart },
      ],
    },
    {
      title: 'PEMULIHAN',
      items: [
        { id: 'trash', label: 'Recycle Bin', icon: Trash2 },
      ],
    },
  ];
  const activePage = page === 'search' ? 'items' : page;
  return <>
    {mobileOpen && <button className="mobile-scrim" aria-label="Tutup menu" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="brand-lockup brand-lockup-text">
        <div><strong>ISTANA JAYA</strong><span>INVENTORY MANAGEMENT</span></div>
        <button className="sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Tutup menu"><X size={18} /></button>
      </div>
      <div className="sidebar-groups">
        {navGroups.map((group) => (
          <div className="sidebar-group" key={group.title}>
            <div className="sidebar-group-title">{group.title}</div>
            <nav className="side-nav">
              {group.items.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  className={`nav-item ${activePage === id ? 'active' : ''}`}
                  onClick={() => { setPage(id); setMobileOpen(false); }}
                >
                  <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
        ))}
      </div>
      <div className="sidebar-bottom">
        <div className="sidebar-store"><span className="store-dot" /><div><strong>TOKO ISTANA JAYA</strong><span>Inventory internal</span></div></div>
        <div className="sidebar-foot">ASAH 2026 <span>•</span> CAPSTONE</div>
      </div>
    </aside>
  </>;
}

function Topbar({ title, setSearchQuery, onSearch, setMobileOpen, user, onOpenProfile, onLogout, theme, onToggleTheme }) {
  const [query, setQuery] = useState('');
  const initials = (user?.name || 'Owner').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  return <header className="topbar">
    <button className="mobile-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Buka menu"><Menu size={20} /></button>
    <div className="topbar-title"><span>TOKO ISTANA JAYA</span><strong>{title}</strong></div>
    <form className="top-search" onSubmit={(event) => { event.preventDefault(); setSearchQuery(query); onSearch(); }}>
      <Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau kode barang..." /><kbd>Enter</kbd>
    </form>
    <button
      type="button"
      className="icon-button theme-toggle-btn"
      onClick={onToggleTheme}
      title={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
      aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
    >
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
    <div className="profile-chip">
      <button type="button" className="profile-trigger" onClick={onOpenProfile} title="Edit profil & password">
        <div className="avatar">{initials}</div>
        <div className="profile-copy"><strong>{user?.name || 'Pemilik Toko'}</strong><span>Owner</span></div>
      </button>
      <button className="logout-button" onClick={onLogout} title="Keluar dari aplikasi" aria-label="Keluar"><LogOut size={16} /></button>
    </div>
  </header>;
}

function PageHeading({ eyebrow, title, subtitle, action }) {
  return <div className="page-heading">
    <div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>
    {action}
  </div>;
}

function StatCard({ label, value, note, tone, icon: Icon }) {
  return <div className="stat-card">
    <div className={`stat-icon ${tone}`}><Icon size={18} /></div>
    <div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div>
    <div className="stat-note">{note}</div>
  </div>;
}

function EmptyState({ title, detail, action }) {
  return <div className="empty-state"><div className="empty-icon"><Package size={23} /></div><strong>{title}</strong><p>{detail}</p>{action}</div>;
}

function ItemTable({ items, onView, onEdit, onDelete, compact = false }) {
  if (!items.length) return <EmptyState title="Barang belum ditemukan" detail="Coba ubah kata pencarian atau tambahkan barang baru." />;
  return <div className="table-wrap"><table className="data-table">
    <thead><tr><th>KODE</th>{!compact && <th>BARCODE</th>}<th>NAMA BARANG</th><th>KATEGORI</th><th>HARGA</th><th>STOK</th><th>SATUAN</th><th>STATUS</th>{!compact && <th className="align-right">AKSI</th>}</tr></thead>
    <tbody>{items.map((item) => <tr key={item.id}>
      <td><span className="code-text">{item.code}</span></td>
      {!compact && <td><span className="code-text">{item.barcode || '—'}</span></td>}
      <td><button className="item-name-button" onClick={() => onView(item)}>{item.name}</button><span className="mobile-item-sub">{item.category}</span></td>
      <td className="muted-cell">{item.category || '—'}</td>
      <td><strong className="price-cell">{formatCurrency(item.price)}</strong></td>
      <td><strong className="stock-number">{item.stock}</strong></td>
      <td className="muted-cell">{item.unit}</td>
      <td><StatusBadge item={item} /></td>
      {!compact && <td><div className="table-actions">
        <button type="button" onClick={() => onEdit(item)} title="Edit barang" aria-label="Edit barang"><Pencil size={15} /></button>
        {onDelete && <button type="button" className="action-danger" onClick={() => onDelete(item)} title="Hapus barang" aria-label="Hapus barang"><Trash2 size={15} /></button>}
      </div></td>}
    </tr>)}</tbody>
  </table></div>;
}

function Dashboard({ items, activities, onView, onEdit, onAdd, setPage }) {
  const total = items.length;
  const low = items.filter((item) => getStatus(item) === 'Stok rendah').length;
  const out = items.filter((item) => getStatus(item) === 'Habis').length;
  const available = items.filter((item) => getStatus(item) === 'Tersedia').length;
  const attention = items.filter((item) => getStatus(item) !== 'Tersedia').slice(0, 4);
  return <>
    <PageHeading eyebrow="RINGKASAN TOKO" title="Dashboard" subtitle="Pantau kondisi persediaan dan aktivitas stok dalam satu tampilan." action={<button className="button button-primary" onClick={onAdd}><Plus size={16} />Tambah Barang</button>} />
    <div className="stats-grid">
      <StatCard label="Total barang" value={total} note="Item terdaftar" tone="blue" icon={Boxes} />
      <StatCard label="Stok tersedia" value={available} note="Masih di atas batas minimum" tone="green" icon={CheckCircle2} />
      <StatCard label="Stok rendah" value={low} note="Perlu diperiksa" tone="amber" icon={AlertTriangle} />
      <StatCard label="Stok habis" value={out} note="Perlu pengadaan" tone="red" icon={XCircle} />
    </div>
    <div className="dashboard-grid">
      <section className="panel attention-panel">
        <div className="panel-heading"><div><h2>Barang yang perlu diperhatikan</h2><p>Barang dengan stok rendah atau habis.</p></div><button className="text-link" onClick={() => setPage('items')}>Lihat semua <ChevronRight size={15} /></button></div>
        <ItemTable items={attention} onView={onView} onEdit={onEdit} compact />
      </section>
      <section className="panel activity-panel">
        <div className="panel-heading"><div><h2>Aktivitas stok</h2><p>Perubahan stok terbaru.</p></div><button className="text-link" onClick={() => setPage('history')}>Lihat semua <ChevronRight size={15} /></button></div>
        {activities.length ? <div className="activity-list">{activities.slice(0, 4).map((activity) => <div className="activity-row" key={activity.id}>
          <div className={`activity-icon ${activity.type === 'in' ? 'activity-in' : 'activity-out'}`}>{activity.type === 'in' ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}</div>
          <div className="activity-copy"><strong>{activity.item}</strong><span>{activity.note || (activity.type === 'in' ? 'Stok masuk' : 'Stok keluar')} · {activity.time}</span></div>
          <b className={activity.type === 'in' ? 'positive' : 'negative'}>{activity.type === 'in' ? '+' : '−'}{activity.quantity} {activity.unit}</b>
        </div>)}</div> : <EmptyState title="Belum ada aktivitas" detail="Aktivitas perubahan stok akan muncul di sini." />}
      </section>
    </div>
  </>;
}

function ItemsPage({ items, onView, onEdit, onDelete, onAdd, isDemo }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua kategori');
  const [status, setStatus] = useState('Semua status');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizeOption, setPageSizeOption] = useState('10');
  const [scannerOpen, setScannerOpen] = useState(false);
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))];
  const filtered = items.filter((item) => {
    const matchesQuery = matchesItem(item, query);
    const matchesCategory = category === 'Semua kategori' || item.category === category;
    const matchesStatus = status === 'Semua status'
      || (status === 'Perlu dicek' ? Boolean(item.needs_stock_check) : getStatus(item) === status);
    return matchesQuery && matchesCategory && matchesStatus;
  });
  const effectivePageSize = pageSizeOption === 'all' ? Math.max(1, filtered.length) : Number(pageSizeOption);
  const pageCount = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const safePage = Math.min(currentPage, pageCount);
  const pageStart = Math.max(1, Math.min(safePage - 2, pageCount - 4));
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => pageStart + index);
  const visibleItems = filtered.slice((safePage - 1) * effectivePageSize, safePage * effectivePageSize);
  const low = items.filter((item) => getStatus(item) === 'Stok rendah').length;
  const out = items.filter((item) => getStatus(item) === 'Habis').length;
  const needsCheck = items.filter((item) => item.needs_stock_check).length;
  return <>
    <PageHeading
      eyebrow="INVENTARIS / SEMUA BARANG"
      title="Daftar Barang"
      subtitle="Kelola informasi, harga produk, dan jumlah stok yang tersedia."
      action={<button type="button" className="button button-primary" onClick={onAdd}><Plus size={16} />Tambah Barang</button>}
    />
    <div className="mini-stats">
      <button
        type="button"
        className={`mini-stat-button ${status === 'Semua status' ? 'active' : ''}`}
        onClick={() => { setStatus('Semua status'); setCurrentPage(1); }}
        title="Tampilkan semua item"
      >
        <span>Total item</span>
        <strong>{items.length}</strong>
        <small>{status === 'Semua status' ? 'Menampilkan semua' : 'Klik untuk tampilkan semua'}</small>
      </button>
      <button
        type="button"
        className={`mini-stat-button ${status === 'Stok rendah' ? 'active' : ''}`}
        onClick={() => { setStatus((prev) => (prev === 'Stok rendah' ? 'Semua status' : 'Stok rendah')); setCurrentPage(1); }}
        title="Filter barang dengan stok rendah"
      >
        <span>Stok rendah</span>
        <strong className="amber-text">{low}</strong>
        <small>{status === 'Stok rendah' ? 'Filter aktif (klik untuk reset)' : 'Klik untuk filter stok rendah'}</small>
      </button>
      <button
        type="button"
        className={`mini-stat-button ${status === 'Habis' ? 'active' : ''}`}
        onClick={() => { setStatus((prev) => (prev === 'Habis' ? 'Semua status' : 'Habis')); setCurrentPage(1); }}
        title="Filter barang dengan stok habis"
      >
        <span>Stok habis</span>
        <strong className="red-text">{out}</strong>
        <small>{status === 'Habis' ? 'Filter aktif (klik untuk reset)' : 'Klik untuk filter stok habis'}</small>
      </button>
      <button
        type="button"
        className={`mini-stat-button ${status === 'Perlu dicek' ? 'active' : ''}`}
        onClick={() => { setStatus((prev) => (prev === 'Perlu dicek' ? 'Semua status' : 'Perlu dicek')); setCurrentPage(1); }}
        title="Filter barang yang perlu dicek"
      >
        <span>Perlu dicek</span>
        <strong className="blue-text">{needsCheck}</strong>
        <small>{status === 'Perlu dicek' ? 'Filter aktif (klik untuk reset)' : 'Klik untuk filter perlu dicek'}</small>
      </button>
    </div>
    <section className="panel inventory-panel">
      <div className="inventory-toolbar">
        <div className="field-search"><Search size={16} /><input value={query} onChange={(e) => { setQuery(e.target.value); setCurrentPage(1); }} placeholder="Cari nama, kode, atau barcode..." /></div>
        <button type="button" className="button button-outline" onClick={() => setScannerOpen(true)} title="Scan barcode barang"><QrCode size={15} />Scan</button>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setCurrentPage(1); }} aria-label="Filter kategori"><option>Semua kategori</option>{categories.map((item) => <option key={item}>{item}</option>)}</select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setCurrentPage(1); }} aria-label="Filter status"><option>Semua status</option><option>Tersedia</option><option>Stok rendah</option><option>Habis</option><option>Perlu dicek</option></select>
        <button className="button button-quiet" onClick={() => { setQuery(''); setCategory('Semua kategori'); setStatus('Semua status'); setCurrentPage(1); }}><Filter size={15} />Reset</button>
      </div>
      <ItemTable items={visibleItems} onView={onView} onEdit={onEdit} onDelete={onDelete} />
      <div className="table-footer">
        <div className="table-footer-meta">
          <span>Menampilkan {filtered.length ? (safePage - 1) * effectivePageSize + 1 : 0}–{Math.min(safePage * effectivePageSize, filtered.length)} dari {filtered.length} item{isDemo ? ' · Data ilustrasi' : ''}</span>
          <label className="page-size-control">
            <span>Tampilkan</span>
            <select
              value={pageSizeOption}
              onChange={(e) => { setPageSizeOption(e.target.value); setCurrentPage(1); }}
              aria-label="Jumlah barang per halaman"
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="200">200</option>
              <option value="all">Semua</option>
            </select>
          </label>
        </div>
        <div className="pagination">
          <button aria-label="Halaman sebelumnya" disabled={safePage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}><ChevronLeft size={15} /></button>
          {pageNumbers.map((pageNumber) => <button key={pageNumber} className={safePage === pageNumber ? 'current' : ''} onClick={() => setCurrentPage(pageNumber)}>{pageNumber}</button>)}
          <button aria-label="Halaman berikutnya" disabled={safePage >= pageCount} onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}><ChevronRight size={15} /></button>
        </div>
      </div>
    </section>
    <BarcodeScannerModal
      open={scannerOpen}
      onClose={() => setScannerOpen(false)}
      title="Scan Barcode untuk Cari Barang"
      onDetected={(code) => {
        setQuery(code);
        setCurrentPage(1);
      }}
    />
  </>;
}

function ItemFormModal({ open, editingItem, onSave, onCancel, saving, onSuggest, categories }) {
  const editingCategoryId = editingItem?.category_id
    || categories.find((category) => category.name === editingItem?.category)?.id
    || '';
  const [form, setForm] = useState(emptyForm);
  const [suggesting, setSuggesting] = useState(false);
  const [aiMessage, setAiMessage] = useState('');
  const [aiMeta, setAiMeta] = useState(null);
  const [showBarcodePreview, setShowBarcodePreview] = useState(false);
  const formBarcodeSvgRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setForm(editingItem
      ? { ...emptyForm, ...editingItem, category_id: String(editingCategoryId), stock: String(editingItem.stock), price: String(editingItem.price ?? 0), min_stock: String(editingItem.min_stock ?? 5) }
      : { ...emptyForm, category_id: '' });
    setAiMessage('');
    setAiMeta(null);
    setShowBarcodePreview(Boolean(editingItem?.barcode));
  }, [open, editingItem, editingCategoryId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onCancel]);

  if (!open) return null;

  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  async function handleSuggest() {
    if (!form.name.trim()) { setAiMessage('Isi nama barang terlebih dahulu agar AI dapat memberi saran.'); return; }
    setSuggesting(true); setAiMessage(''); setAiMeta(null);
    try {
      const result = await onSuggest({ name: form.name, description: form.description, unit: form.unit });
      const suggestedCategory = categories.find((category) =>
        (result.category_id && String(category.id) === String(result.category_id))
        || (result.category && category.name.toLowerCase() === String(result.category).toLowerCase())
      );
      setForm((current) => ({
        ...current,
        category: suggestedCategory?.name || result.category || current.category,
        category_id: suggestedCategory ? String(suggestedCategory.id) : (result.category_id ? String(result.category_id) : current.category_id),
        description: result.description || current.description,
      }));
      setAiMeta({
        confidence_score: result.confidence_score ?? null,
        needs_manual_review: Boolean(result.needs_manual_review),
        model_name: result.model_name || null,
      });
      setAiMessage(result.warning || 'Saran berhasil dibuat. Periksa kembali sebelum disimpan.');
    } catch (error) { setAiMessage(error.message); }
    finally { setSuggesting(false); }
  }
  function submit(event) {
    event.preventDefault();
    onSave({
      ...form,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      category: categories.find((category) => String(category.id) === String(form.category_id))?.name || form.category.trim(),
      category_id: Number(form.category_id),
      stock: Number(form.stock),
      price: Number(form.price || 0),
      min_stock: Number(form.min_stock || 0),
      dept: form.dept || '',
      barcode: form.barcode.trim(),
      location: form.location.trim(),
      description: form.description.trim(),
    });
  }
  return <>
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onCancel(); }}>
      <div className="detail-modal item-form-modal">
        <div className="modal-header excel-modal-header">
          <div className="excel-modal-title-wrap">
            <div className="excel-modal-icon">
              {editingItem ? <Pencil size={19} /> : <Plus size={20} />}
            </div>
            <div>
              <h2>{editingItem ? 'Edit Informasi Barang' : 'Tambah Barang Baru'}</h2>
              <p className="excel-modal-subtitle">Kolom bertanda * wajib diisi. Gunakan AI Assist untuk menyarankan kategori &amp; deskripsi.</p>
            </div>
          </div>
          <button type="button" className="icon-button" disabled={saving} onClick={onCancel} aria-label="Tutup"><X size={18} /></button>
        </div>

        <form onSubmit={submit} className="item-form-modal-body">
          <div className="item-modal-ai-bar">
            <div className="item-modal-ai-copy">
              <span className="ai-inline-pill"><Sparkles size={13} /> AI Assist</span>
              <span>Isi <strong>Nama barang</strong> lalu klik tombol di kanan untuk otomatis mengisi kategori &amp; deskripsi.</span>
            </div>
            <button type="button" className="button button-outline" onClick={handleSuggest} disabled={suggesting}>
              <Sparkles size={15} />{suggesting ? 'Menyiapkan...' : 'Bantu dengan AI'}
            </button>
          </div>

          {aiMeta && aiMeta.confidence_score !== null && (
            <div className={`item-modal-ai-meta ${aiMeta.needs_manual_review ? 'is-warn' : 'is-ok'}`}>
              <div className="item-modal-ai-meta-left">
                {aiMeta.needs_manual_review ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
                <span>
                  Keyakinan AI: <strong>{Math.round(aiMeta.confidence_score * 100)}%</strong>
                  {aiMeta.needs_manual_review ? ' — perlu dicek manual (<60%)' : ' — prediksi cukup yakin'}
                </span>
              </div>
              {aiMeta.model_name && <small>{aiMeta.model_name}</small>}
            </div>
          )}
          {aiMessage && <div className="scan-notice">{aiMessage}</div>}

          <div className="form-grid">
            <label className="form-field"><span>Kode barang * (8 digit)</span><input required inputMode="numeric" maxLength={8} pattern="[0-9]{8}" value={form.code} onChange={(e) => change('code', e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="Contoh: 00001415" title="Kode barang harus terdiri dari 8 angka." /></label>
            <label className="form-field"><span>Nama barang *</span><input required value={form.name} onChange={(e) => change('name', e.target.value)} placeholder="Masukkan nama barang" /></label>
            <label className="form-field"><span>Kategori *</span><select required value={form.category_id} onChange={(e) => { const selected = categories.find((category) => String(category.id) === e.target.value); setForm((current) => ({ ...current, category_id: e.target.value, category: selected?.name || '' })); }}><option value="">Pilih kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label className="form-field"><span>Harga produk (Rp) *</span><input required type="number" min="0" step="1" value={form.price} onChange={(e) => change('price', e.target.value)} placeholder="Contoh: 15000" /></label>
            <label className="form-field"><span>{editingItem ? 'Stok saat ini' : 'Stok awal *'}</span><input required type="number" min="0" step="1" value={form.stock} readOnly={Boolean(editingItem)} onChange={(e) => change('stock', e.target.value)} placeholder="Masukkan jumlah" /><small className="field-hint">{editingItem ? 'Gunakan menu Update Stok agar perubahan tercatat di riwayat.' : 'Jumlah stok awal saat barang didaftarkan.'}</small></label>
            <label className="form-field"><span>Satuan *</span><select required value={form.unit} onChange={(e) => change('unit', e.target.value)}><option value="pcs">pcs</option><option value="unit">unit</option><option value="roll">roll</option><option value="btg">btg</option><option value="meter">meter</option><option value="set">set</option><option value="dus">dus</option></select></label>
            <label className="form-field"><span>Batas stok minimum</span><input type="number" min="0" step="1" value={form.min_stock} onChange={(e) => change('min_stock', e.target.value)} placeholder="Contoh: 5" /></label>
            <label className="form-field"><span>Departemen (opsional)</span><select value={form.dept || ''} onChange={(e) => change('dept', e.target.value)}><option value="">Tidak ditentukan</option><option value="BB">BB</option><option value="BR">BR</option><option value="LP">LP</option><option value="AL">AL</option><option value="PKJ">PKJ</option></select></label>
            <label className="form-field">
              <span>Barcode (opsional)</span>
              <div className="barcode-input-row">
                <input
                  value={form.barcode || ''}
                  onChange={(e) => {
                    change('barcode', e.target.value);
                    if (!e.target.value.trim()) setShowBarcodePreview(false);
                  }}
                  maxLength={30}
                  placeholder="Ketik angka barcode, atau kosongkan untuk otomatis"
                />
                <button
                  type="button"
                  className="button button-outline barcode-inline-btn"
                  onClick={() => {
                    if (!String(form.barcode || '').trim()) {
                      change('barcode', generateEan13(form.code));
                    }
                    setShowBarcodePreview(true);
                  }}
                  title="Tampilkan gambar barcode dari kolom (atau buat otomatis jika kosong)"
                >
                  <QrCode size={15} />Buat Barcode
                </button>
              </div>
              {showBarcodePreview && String(form.barcode || '').trim() && (
                <div className="barcode-inline-preview">
                  <BarcodeSvg value={form.barcode} svgRef={formBarcodeSvgRef} height={42} width={1.6} fontSize={12} />
                  <button
                    type="button"
                    className="button button-outline button-small"
                    onClick={() => downloadBarcodePng(formBarcodeSvgRef.current, `barcode-${form.barcode || form.code || 'produk'}.png`)}
                  >
                    <Download size={13} />Unduh PNG
                  </button>
                </div>
              )}
            </label>
            <label className="form-field"><span>Lokasi penyimpanan</span><input value={form.location} onChange={(e) => change('location', e.target.value)} maxLength={50} placeholder="Contoh: Rak A-02" /></label>
            <label className="form-field form-field-wide"><span>Deskripsi barang</span><textarea rows="3" value={form.description} onChange={(e) => change('description', e.target.value)} placeholder="Tambahkan keterangan barang (opsional)" /></label>
          </div>

          <div className="modal-actions excel-modal-footer">
            <button type="button" className="button button-outline" disabled={saving} onClick={onCancel}>Batal</button>
            <button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Menyimpan...' : <><Check size={16} />{editingItem ? 'Simpan Perubahan' : 'Simpan Barang'}</>}</button>
          </div>
        </form>
      </div>
    </div>
  </>;
}

function StockPage({ items, categories, onSave, onImport, onRefreshInventory, onAdd, saving, initialItemId, initialType = 'in', setPage }) {
  const [itemId, setItemId] = useState(initialItemId || items[0]?.id || '');
  const [type, setType] = useState(initialType);
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanNotice, setScanNotice] = useState('');
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [selectedLogs, setSelectedLogs] = useState([]);
  const [loadingSelectedLogs, setLoadingSelectedLogs] = useState(false);
  useEffect(() => { if (!items.some((item) => item.id === itemId)) setItemId(items[0]?.id || ''); }, [items, itemId]);
  useEffect(() => { if (initialItemId) setItemId(initialItemId); }, [initialItemId]);
  useEffect(() => { if (initialType) setType(initialType); }, [initialType]);
  useEffect(() => {
    if (!itemId) {
      setSelectedLogs([]);
      return undefined;
    }
    let active = true;
    setLoadingSelectedLogs(true);
    getProductStockLogs(itemId, { perPage: 4 })
      .then((res) => { if (active) setSelectedLogs(res.items || []); })
      .catch(() => { if (active) setSelectedLogs([]); })
      .finally(() => { if (active) setLoadingSelectedLogs(false); });
    return () => { active = false; };
  }, [itemId, items]);
  useEffect(() => {
    if (!receiptModalOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setReceiptModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receiptModalOpen]);

  function handleBarcodeDetected(code) {
    const cleaned = String(code || '').trim().toLowerCase();
    const match = items.find((entry) =>
      String(entry.barcode || '').trim().toLowerCase() === cleaned
      || String(entry.code || '').trim().toLowerCase() === cleaned
    );
    if (match) {
      setItemId(match.id);
      setScanNotice(`Barang ditemukan: ${match.name} (${match.code})`);
    } else {
      setScanNotice(`Barcode "${code}" belum terdaftar pada barang mana pun.`);
    }
  }

  const selected = items.find((item) => item.id === itemId);
  const hasQtyInput = quantity !== '' && !Number.isNaN(Number(quantity));
  const amount = hasQtyInput ? Number(quantity) : 0;
  const currentStock = selected ? Number(selected.stock) : 0;
  const nextStock = selected
    ? (type === 'in' ? currentStock + amount : currentStock - amount)
    : 0;
  const diff = nextStock - currentStock;
  const invalidSubmit = saving || !selected || !hasQtyInput || amount <= 0 || nextStock < 0;

  async function submit(event) {
    event.preventDefault();
    await onSave(itemId, type, amount, note);
  }
  return <>
    <PageHeading
      eyebrow="PENGELOLAAN PERSEDIAAN"
      title="Perbarui Stok"
      subtitle="Catat penambahan atau pengurangan stok secara manual, lewat barcode, scan struk AI, atau impor Excel."
      action={
        <div className="history-export-actions">
          <button type="button" className="button button-outline" onClick={() => exportInventoryExcel(items)} disabled={!items.length}>
            <Download size={16} />Ekspor Excel
          </button>
          <button type="button" className="button button-outline" onClick={() => setExcelModalOpen(true)}>
            <FileSpreadsheet size={16} />Impor Excel
          </button>
        </div>
      }
    />

    {!items.length ? <section className="panel"><EmptyState title="Belum ada barang di inventaris" detail="Tambahkan barang terlebih dahulu sebelum melakukan pembaruan stok." action={<button className="button button-primary" onClick={onAdd}><Plus size={15} />Tambah Barang</button>} /></section> : (
      <div className="stock-layout">
        <form className="panel stock-form" onSubmit={submit}>
          <div className="panel-heading">
            <div><h2>Perubahan stok</h2><p>Pilih barang, jenis transaksi, dan jumlah stok.</p></div>
            <div className="history-export-actions">
              <button type="button" className="button button-outline" onClick={() => setReceiptModalOpen(true)}><Camera size={15} />Scan Struk (AI)</button>
              <button type="button" className="button button-outline" onClick={() => setScannerOpen(true)}><QrCode size={15} />Scan Barcode</button>
            </div>
          </div>
          {scanNotice && <div className="scan-notice">{scanNotice}</div>}
          <label className="form-field"><span>Barang dipilih *</span><select required value={itemId} onChange={(e) => setItemId(e.target.value)}>{items.map((item) => <option key={item.id} value={item.id}>{item.code} — {item.name}{item.needs_stock_check ? ' (Perlu dicek)' : ''}</option>)}</select></label>
          {selected && <div className="selected-stock"><div className="product-initial">{selected.name.slice(0, 1).toUpperCase()}</div><div><strong>{selected.name}</strong><span>{selected.code} · {selected.category}{selected.needs_stock_check ? ' · Perlu dicek' : ''}</span></div><div className="selected-stock-value"><strong>{selected.stock}</strong><span>{selected.unit} saat ini</span></div></div>}
          <div className="form-field">
            <span>Jenis perubahan *</span>
            <div className="stock-type-toggle">
              <button type="button" className={type === 'in' ? 'selected-in' : ''} onClick={() => setType('in')}><ArrowDownRight size={16} />Tambah stok</button>
              <button type="button" className={type === 'out' ? 'selected-out' : ''} onClick={() => setType('out')}><ArrowUpRight size={16} />Kurangi stok</button>
            </div>
          </div>
          <div className="form-grid stock-fields">
            <label className="form-field">
              <span>Jumlah perubahan *</span>
              <input type="number" min="1" step="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Contoh: 10" />
            </label>
            <label className="form-field">
              <span>Catatan</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan perubahan" />
            </label>
          </div>
          {type === 'out' && nextStock < 0 && hasQtyInput && <div className="inline-error"><AlertCircle size={15} />Jumlah pengurangan melebihi stok yang tersedia.</div>}

          <div className="form-actions"><button className="button button-primary" type="submit" disabled={invalidSubmit}>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</button><button className="button button-outline" type="button" onClick={() => { setQuantity(''); setNote(''); }}>Batal</button></div>
        </form>

        <aside className="panel stock-detail-panel">
          <div className="panel-heading">
            <div><h2>Info Barang Terpilih</h2><p>Preview stok, detail &amp; riwayat mutasi barang ini.</p></div>
            {selected && <StatusBadge item={selected} />}
          </div>
          {selected ? (
            <>
              <div className="stock-inline-preview stock-detail-preview">
                <div className="stock-inline-preview-item">
                  <span>Stok sebelumnya</span>
                  <strong>{`${selected.stock} ${selected.unit}`}</strong>
                </div>
                <div className={`stock-inline-preview-item ${diff > 0 ? 'preview-positive' : diff < 0 ? 'preview-negative' : ''}`}>
                  <span>{type === 'in' ? 'Penambahan' : 'Pengurangan'}</span>
                  <strong>{hasQtyInput ? `${type === 'in' ? '+' : '−'}${amount} ${selected.unit}` : '—'}</strong>
                </div>
                <div className="stock-inline-preview-item is-total">
                  <span>Stok terbaru</span>
                  <strong>{hasQtyInput ? `${Math.max(0, nextStock)} ${selected.unit}` : `${selected.stock} ${selected.unit}`}</strong>
                </div>
              </div>

              <div className="stock-detail-grid">
                <div><span>Lokasi Rak</span><strong>{selected.location || 'Belum diatur'}</strong></div>
                <div><span>Harga Satuan</span><strong>{formatCurrency(selected.price)}</strong></div>
                <div><span>Batas Minimum</span><strong>{selected.min_stock ?? 5} {selected.unit}</strong></div>
                <div><span>Barcode</span><strong className="code-text">{selected.barcode || '—'}</strong></div>
              </div>

              <div className="stock-detail-logs">
                <div className="detail-history-header">
                  <span>4 Mutasi Terakhir</span>
                  <button type="button" className="text-link" onClick={() => setPage('history')}>Semua log <ChevronRight size={14} /></button>
                </div>
                {loadingSelectedLogs ? (
                  <p className="detail-history-empty">Memuat riwayat barang...</p>
                ) : selectedLogs.length === 0 ? (
                  <p className="detail-history-empty">Belum ada riwayat perubahan stok untuk barang ini.</p>
                ) : (
                  <div className="detail-history-list">
                    {selectedLogs.map((log) => {
                      const signed = Number(log.qty_change ?? 0);
                      const signPrefix = signed > 0 ? '+' : signed < 0 ? '−' : '';
                      const changeClass = signed > 0 ? 'positive' : signed < 0 ? 'negative' : '';
                      return (
                        <div className="detail-history-row" key={log.id}>
                          <div className="detail-history-left">
                            <ChangeTypeBadge changeType={log.change_type} />
                            <div>
                              <strong>{log.note || 'Perubahan stok'}</strong>
                              <span>{log.time}</span>
                            </div>
                          </div>
                          <div className="detail-history-right">
                            <b className={changeClass}>{signPrefix}{Math.abs(signed)} {log.unit}</b>
                            {log.qty_before !== null && log.qty_after !== null && (
                              <span>{log.qty_before} → {log.qty_after}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <EmptyState title="Belum ada barang dipilih" detail="Pilih barang di form untuk melihat detail dan riwayatnya." />
          )}
        </aside>
      </div>
    )}
    <BarcodeScannerModal
      open={scannerOpen}
      onClose={() => setScannerOpen(false)}
      title="Scan Barcode untuk Update Stok"
      onDetected={handleBarcodeDetected}
    />
    <ExcelSyncModal
      open={excelModalOpen}
      onClose={() => setExcelModalOpen(false)}
      items={items}
      onImport={onImport}
      saving={saving}
    />
    {receiptModalOpen && (
      <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setReceiptModalOpen(false); }}>
        <div className="detail-modal receipt-modal" role="dialog" aria-modal="true">
          <div className="modal-header excel-modal-header">
            <div className="excel-modal-title-wrap">
              <div className="excel-modal-icon">
                <Camera size={20} />
              </div>
              <div>
                <h2>Scan Struk / Faktur (AI)</h2>
                <p className="excel-modal-subtitle">Struk dari toko otomatis mengurangi stok (−OUT), faktur supplier menambah stok (+IN).</p>
              </div>
            </div>
            <button type="button" className="icon-button" onClick={() => setReceiptModalOpen(false)} aria-label="Tutup"><X size={18} /></button>
          </div>
          <ReceiptScannerPage
            items={items}
            categories={categories}
            onRefreshInventory={onRefreshInventory}
            onDoneNavigate={() => {
              setReceiptModalOpen(false);
              setPage('items');
            }}
            embedded
          />
        </div>
      </div>
    )}
  </>;
}

function RestockPage({ items, onView, setPage }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [categoryFilter, setCategoryFilter] = useState('Semua kategori');
  const [includeNeedsCheck, setIncludeNeedsCheck] = useState(false);
  const [customQty, setCustomQty] = useState({});
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizeOption, setPageSizeOption] = useState('15');

  const categories = useMemo(
    () => [...new Set(items.map((item) => item.category).filter(Boolean))],
    [items],
  );

  const restockBase = useMemo(() => {
    return items
      .filter((item) => {
        const status = getStatus(item);
        const needsRestock = status === 'Habis' || status === 'Stok rendah';
        return needsRestock || (includeNeedsCheck && Boolean(item.needs_stock_check));
      })
      .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0));
  }, [items, includeNeedsCheck]);

  const candidates = useMemo(() => {
    return restockBase.filter((item) => {
      const status = getStatus(item);
      const matchQuery = matchesItem(item, query);
      const matchCategory = categoryFilter === 'Semua kategori' || item.category === categoryFilter;
      const matchStatus = statusFilter === 'Semua'
        || (statusFilter === 'Perlu dicek' ? Boolean(item.needs_stock_check) : status === statusFilter);
      return matchQuery && matchCategory && matchStatus;
    });
  }, [restockBase, query, categoryFilter, statusFilter]);

  const rows = useMemo(() => {
    return candidates.map((item) => {
      const minStock = Number(item.min_stock ?? 5);
      const currentStock = Number(item.stock ?? 0);
      const defaultOrder = Math.max(1, minStock * 2 - currentStock);
      const orderQty = customQty[item.id] !== undefined ? Math.max(0, Number(customQty[item.id]) || 0) : defaultOrder;
      const estimatedCost = orderQty * Number(item.price ?? 0);
      return {
        ...item,
        status: getStatus(item),
        orderQty,
        estimatedCost,
      };
    });
  }, [candidates, customQty]);

  const habisCount = useMemo(() => rows.filter((r) => r.status === 'Habis').length, [rows]);
  const lowCount = useMemo(() => rows.filter((r) => r.status === 'Stok rendah').length, [rows]);
  const totalUnits = useMemo(() => rows.reduce((sum, r) => sum + r.orderQty, 0), [rows]);
  const totalBudget = useMemo(() => rows.reduce((sum, r) => sum + r.estimatedCost, 0), [rows]);

  const effectivePageSize = pageSizeOption === 'all' ? Math.max(1, rows.length) : Number(pageSizeOption);
  const pageCount = Math.max(1, Math.ceil(rows.length / effectivePageSize));
  const safePage = Math.min(currentPage, pageCount);
  const pageStart = Math.max(1, Math.min(safePage - 2, pageCount - 4));
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => pageStart + index);
  const visibleRows = rows.slice((safePage - 1) * effectivePageSize, safePage * effectivePageSize);

  function resetFilters() {
    setQuery('');
    setStatusFilter('Semua');
    setCategoryFilter('Semua kategori');
    setIncludeNeedsCheck(false);
    setCurrentPage(1);
  }

  return <>
    <PageHeading
      eyebrow="PENGADAAN & BELANJA STOK"
      title="Rekomendasi Restok"
      subtitle="Daftar barang yang stoknya habis atau menipis beserta estimasi jumlah pembelian ke supplier."
      action={
        <button
          type="button"
          className="button button-primary"
          disabled={!rows.length}
          onClick={() => exportRestockExcel(rows)}
        >
          <Download size={16} />Ekspor Daftar Restok (.xlsx)
        </button>
      }
    />

    <div className="stats-grid restock-stats-grid">
      <StatCard label="Item perlu restok" value={rows.length} note={`${habisCount} habis · ${lowCount} menipis`} tone="red" icon={AlertTriangle} />
      <StatCard label="Total saran beli" value={totalUnits.toLocaleString('id-ID')} note="Total unit direkomendasikan" tone="blue" icon={ShoppingCart} />
      <StatCard label="Estimasi belanja" value={formatCurrency(totalBudget)} note="Berdasarkan harga satuan" tone="green" icon={Package} />
    </div>

    <section className="panel inventory-panel restock-panel">
      <div className="inventory-toolbar restock-toolbar">
        <div className="field-search">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setCurrentPage(1); }}
            placeholder="Cari nama, kode, atau barcode..."
          />
        </div>
        <select value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setCurrentPage(1); }} aria-label="Filter kategori">
          <option>Semua kategori</option>
          {categories.map((cat) => <option key={cat}>{cat}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }} aria-label="Filter status">
          <option value="Semua">Semua status</option>
          <option value="Habis">Stok habis</option>
          <option value="Stok rendah">Stok rendah</option>
          {includeNeedsCheck && <option value="Perlu dicek">Perlu dicek</option>}
        </select>
        <label className="restock-check-toggle">
          <input
            type="checkbox"
            checked={includeNeedsCheck}
            onChange={(e) => { setIncludeNeedsCheck(e.target.checked); setCurrentPage(1); }}
          />
          <span>+ Perlu dicek</span>
        </label>
        <button type="button" className="button button-quiet" onClick={resetFilters}>
          <Filter size={15} />Reset
        </button>
        {Object.keys(customQty).length > 0 && (
          <button type="button" className="button button-outline" onClick={() => setCustomQty({})}>
            Reset Qty
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="Semua stok masih aman"
          detail="Tidak ada barang berstatus habis atau stok rendah yang cocok dengan filter."
          action={<button type="button" className="button button-outline" onClick={() => setPage('items')}>Lihat Daftar Barang</button>}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table restock-table">
              <thead>
                <tr>
                  <th className="col-no">#</th>
                  <th className="col-code">Kode Barang</th>
                  <th>Nama Barang</th>
                  <th>Jenis / Kategori</th>
                  <th>Status</th>
                  <th className="num-col">Stok / Min</th>
                  <th className="num-col">Saran Beli</th>
                  <th className="num-col">Harga Satuan</th>
                  <th className="num-col">Estimasi Biaya</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, idx) => {
                  const rowNum = (safePage - 1) * effectivePageSize + idx + 1;
                  return (
                    <tr key={row.id}>
                      <td className="col-no">{rowNum}</td>
                      <td className="col-code">
                        <span className="code-badge">{row.code || '—'}</span>
                        {row.barcode ? <small className="code-sub">{row.barcode}</small> : null}
                      </td>
                      <td>
                        <div className="product-cell">
                          <div className="product-initial">{row.name.slice(0, 1).toUpperCase()}</div>
                          <button type="button" className="history-item-link" onClick={() => onView(row)}>
                            <strong>{row.name}</strong>
                            <span>{row.location ? `Rak: ${row.location}` : `Satuan: ${row.unit}`}</span>
                          </button>
                        </div>
                      </td>
                      <td><span className="category-pill">{row.category || '—'}</span></td>
                      <td><StatusBadge item={row} /></td>
                      <td className="num-col">
                        <strong className={row.stock <= 0 ? 'negative' : ''}>{row.stock}</strong>
                        <span className="muted-unit"> / {row.min_stock ?? 5} {row.unit}</span>
                      </td>
                      <td className="num-col">
                        <div className="restock-qty-input">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={row.orderQty}
                            onChange={(e) => setCustomQty((prev) => ({ ...prev, [row.id]: e.target.value }))}
                            aria-label={`Saran beli ${row.name}`}
                          />
                          <span>{row.unit}</span>
                        </div>
                      </td>
                      <td className="num-col">{formatCurrency(row.price)}</td>
                      <td className="num-col"><strong className="restock-cost-val">{formatCurrency(row.estimatedCost)}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="restock-total-row">
                  <td colSpan={6}>Total keseluruhan ({rows.length} barang sesuai filter)</td>
                  <td className="num-col"><strong>{totalUnits.toLocaleString('id-ID')} unit</strong></td>
                  <td />
                  <td className="num-col"><strong className="restock-cost-val">{formatCurrency(totalBudget)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="table-footer">
            <div className="table-footer-meta">
              <span>Menampilkan {rows.length ? (safePage - 1) * effectivePageSize + 1 : 0}–{Math.min(safePage * effectivePageSize, rows.length)} dari {rows.length} item</span>
              <label className="page-size-control">
                <span>Tampilkan</span>
                <select
                  value={pageSizeOption}
                  onChange={(e) => { setPageSizeOption(e.target.value); setCurrentPage(1); }}
                  aria-label="Jumlah barang per halaman"
                >
                  <option value="15">15</option>
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="all">Semua</option>
                </select>
              </label>
            </div>
            <div className="pagination">
              <button aria-label="Halaman sebelumnya" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}><ChevronLeft size={15} /></button>
              {pageNumbers.map((pageNumber) => <button key={pageNumber} className={safePage === pageNumber ? 'current' : ''} onClick={() => setCurrentPage(pageNumber)}>{pageNumber}</button>)}
              <button aria-label="Halaman berikutnya" disabled={safePage >= pageCount} onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}><ChevronRight size={15} /></button>
            </div>
          </div>
        </>
      )}
    </section>
  </>;
}

function SearchPage({ items, query, setQuery, onView, onEdit, setPage }) {
  const [localQuery, setLocalQuery] = useState(query);
  useEffect(() => setLocalQuery(query), [query]);
  const results = items.filter((item) => matchesItem(item, localQuery));
  return <>
    <PageHeading eyebrow="PENCARIAN INVENTARIS" title="Cari Barang" subtitle="Temukan barang berdasarkan nama, kode, atau kategori." action={<button className="button button-outline" onClick={() => setPage('items')}><ArrowLeft size={15} />Daftar Barang</button>} />
    <section className="panel search-panel">
      <form className="large-search" onSubmit={(e) => { e.preventDefault(); setQuery(localQuery); }}><Search size={20} /><input autoFocus value={localQuery} onChange={(e) => { setLocalQuery(e.target.value); setQuery(e.target.value); }} placeholder="Contoh: Bola Lampu atau 00001415" /><button className="button button-primary">Cari Barang</button></form>
      <div className="search-result-heading"><strong>Hasil pencarian</strong><span>{results.length} barang ditemukan{localQuery.trim() ? ` untuk “${localQuery.trim()}”` : ''}</span></div>
      {results.length ? <div className="search-results">{results.map((item) => <div className="search-result-card" key={item.id}><div className="product-initial">{item.name.slice(0, 1).toUpperCase()}</div><div className="search-result-info"><strong>{item.name}</strong><span>{item.code} · {item.category}</span><StatusBadge item={item} /></div><div className="search-result-price"><span>HARGA</span><strong>{formatCurrency(item.price)}</strong></div><div className="search-result-stock"><span>JUMLAH STOK</span><strong>{item.stock} {item.unit}</strong></div><div className="search-result-actions"><button className="button button-outline button-small" onClick={() => onView(item)}>Lihat detail</button><button className="button button-primary button-small" onClick={() => onEdit(item)}>Edit</button></div></div>)}</div> : <EmptyState title="Tidak ada hasil" detail="Pastikan ejaan nama atau kode barang sudah benar." />}
    </section>
  </>;
}


function ExcelSyncModal({ open, onClose, items, onImport, saving }) {
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  const previewStats = useMemo(() => {
    if (!preview?.rows?.length) return null;

    const existingByCode = new Map(items.map((item) => [String(item.code || '').padStart(8, '0'), item]));
    return preview.rows.reduce((stats, row) => {
      const current = existingByCode.get(String(row.kode_barang || '').padStart(8, '0'));
      if (!current) {
        stats.created += 1;
        return stats;
      }

      const mainChanged = [
        current.name !== row.nama_barang,
        String(current.category || '').trim().toLowerCase() !== String(row.kategori || '').trim().toLowerCase(),
        Number(current.price || 0) !== Number(row.harga || 0),
        Number(current.stock || 0) !== Number(row.qty || 0),
      ].some(Boolean);
      const supportingChanged = [
        (current.dept || '') !== (row.dept || ''),
        (current.barcode || '') !== (row.barcode || ''),
        row.satuan !== null && row.satuan !== undefined && (current.unit || 'pcs') !== row.satuan,
        row.min_stock !== null && row.min_stock !== undefined && Number(current.min_stock ?? 5) !== Number(row.min_stock),
        row.lokasi_rak !== null && row.lokasi_rak !== undefined && (current.location || '') !== (row.lokasi_rak || ''),
        row.deskripsi !== null && row.deskripsi !== undefined && (current.description || '') !== (row.deskripsi || ''),
        Boolean(current.needs_stock_check) !== Boolean(row.needs_stock_check),
        row.is_active !== null && row.is_active !== undefined && Boolean(current.is_active ?? true) !== Boolean(row.is_active),
        row.qty_asli !== null && row.qty_asli !== undefined && Number(current.original_stock ?? 0) !== Number(row.qty_asli),
      ].some(Boolean);

      if (mainChanged) stats.mainUpdated += 1;
      else if (supportingChanged) stats.supportUpdated += 1;
      else stats.unchanged += 1;
      return stats;
    }, { created: 0, mainUpdated: 0, supportUpdated: 0, unchanged: 0 });
  }, [preview, items]);

  if (!open) return null;

  async function processFile(file) {
    if (!file) return;
    setParsing(true);
    setError('');
    setPreview(null);
    setFileName(file.name);

    try {
      const result = await readExcelInventory(file);
      setPreview(result);
    } catch (parseError) {
      setError(parseError.message || 'File Excel tidak dapat dibaca.');
      setFileName('');
      setInputKey((value) => value + 1);
    } finally {
      setParsing(false);
    }
  }

  function handleFile(event) {
    processFile(event.target.files?.[0]);
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);
    processFile(event.dataTransfer?.files?.[0]);
  }

  function resetSelectedFile() {
    setPreview(null);
    setFileName('');
    setError('');
    setInputKey((value) => value + 1);
  }

  async function applyImport() {
    if (!preview?.rows?.length) return;
    const result = await onImport(preview.rows);
    if (result) {
      resetSelectedFile();
      onClose();
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="detail-modal excel-sync-modal">
        <div className="modal-header excel-modal-header">
          <div className="excel-modal-title-wrap">
            <div className="excel-modal-icon">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h2>Impor Data Excel</h2>
              <p className="excel-modal-subtitle">Tambah atau perbarui stok produk secara massal melalui spreadsheet.</p>
            </div>
          </div>
          <button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        </div>

        <div className="excel-step-bar">
          <div className="excel-step-copy">
            <span className="excel-step-num">01</span>
            <div>
              <strong>Siapkan file sesuai format</strong>
              <span>Unduh template resmi agar struktur kolom terbaca otomatis.</span>
            </div>
          </div>
          <button type="button" className="button button-outline" onClick={exportInventoryTemplateExcel}>
            <Download size={15} />Unduh Template
          </button>
        </div>

        <div className="excel-upload-section">
          <div className="excel-step-label">
            <span className="excel-step-num">02</span>
            <strong>Unggah file spreadsheet</strong>
          </div>

          <label
            className={`excel-dropzone ${dragging ? 'is-dragging' : ''} ${fileName ? 'has-file' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <input key={inputKey} type="file" accept=".xlsx,.csv" onChange={handleFile} />
            <div className="excel-dropzone-icon">
              <Upload size={22} />
            </div>
            <div className="excel-dropzone-text">
              <strong>{parsing ? 'Membaca isi file Excel...' : 'Klik untuk memilih file atau seret ke area ini'}</strong>
              <span>Format didukung: .xlsx dan .csv</span>
            </div>
          </label>

          {fileName && (
            <div className="excel-selected-file">
              <div className="excel-selected-file-info">
                <FileSpreadsheet size={16} />
                <span>{fileName}</span>
              </div>
              <button type="button" className="excel-clear-file" onClick={resetSelectedFile} disabled={saving}>
                Ganti file
              </button>
            </div>
          )}

          {error && <div className="inline-error"><AlertCircle size={15} />{error}</div>}
        </div>

        {preview && (
          <div className="excel-modal-preview">
            <div className="excel-preview-head">
              <div>
                <h3>Pratinjau Data ({preview.rows.length} baris)</h3>
                <span>Sheet: {preview.sheetName}</span>
              </div>
              <span className="excel-ready"><CheckCircle2 size={14} />Siap diimpor</span>
            </div>
            {previewStats && (
              <div className="excel-preview-summary">
                <div className="excel-preview-stat"><strong>{previewStats.created}</strong><span>Barang baru</span></div>
                <div className="excel-preview-stat"><strong>{previewStats.mainUpdated}</strong><span>Data berubah</span></div>
                <div className="excel-preview-stat"><strong>{previewStats.supportUpdated}</strong><span>Info pendukung</span></div>
                <div className="excel-preview-stat"><strong>{previewStats.unchanged}</strong><span>Tetap sama</span></div>
              </div>
            )}
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>KODE</th><th>NAMA BARANG</th><th>KATEGORI</th><th>HARGA</th><th>STOK</th></tr></thead>
                <tbody>{preview.rows.slice(0, 6).map((row) => <tr key={row.kode_barang}>
                  <td><span className="code-text">{row.kode_barang}</span></td>
                  <td>{row.nama_barang}</td>
                  <td className="muted-cell">{row.kategori}</td>
                  <td><strong className="price-cell">{formatCurrency(row.harga)}</strong></td>
                  <td><strong className="stock-number">{row.qty}</strong></td>
                </tr>)}</tbody>
              </table>
            </div>
            {preview.rows.length > 6 && <p className="excel-more-rows">Menampilkan 6 dari {preview.rows.length} baris. Seluruh baris akan diproses saat impor.</p>}
          </div>
        )}

        <div className="modal-actions excel-modal-footer">
          <button type="button" className="button button-outline" onClick={onClose} disabled={saving}>Batal</button>
          <button
            type="button"
            className="button button-primary"
            onClick={applyImport}
            disabled={!preview?.rows?.length || saving || parsing}
          >
            <Upload size={15} />
            {saving ? 'Menyinkronkan...' : preview?.rows?.length ? `Terapkan ${preview.rows.length} Baris` : 'Terapkan Impor'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ChangeTypeBadge({ changeType }) {
  const type = String(changeType || 'IN').toUpperCase();
  const label = type === 'OPNAME' ? 'Opname' : type === 'OUT' ? 'Keluar' : 'Masuk';
  const cls = type === 'OPNAME' ? 'badge-opname' : type === 'OUT' ? 'badge-out' : 'badge-in';
  return <span className={`log-badge ${cls}`}>{label}</span>;
}

function StockHistoryPage({ items, onView, onRefreshInventory, showToast }) {
  const [changeType, setChangeType] = useState('ALL');
  const [productId, setProductId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [perPage, setPerPage] = useState(25);
  const [page, setPage] = useState(1);
  const [reloadTick, setReloadTick] = useState(0);
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, per_page: 25, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  const [editingLog, setEditingLog] = useState(null);
  const [editForm, setEditForm] = useState({ change_type: 'IN', quantity: '1', note: '' });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const [deletingLog, setDeletingLog] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const itemMap = useMemo(() => new Map(items.map((entry) => [String(entry.id), entry])), [items]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getStockLogs({ productId, changeType, dateFrom, dateTo, page, perPage })
      .then((res) => {
        if (!active) return;
        setLogs(res.items || []);
        setMeta(res.meta || { current_page: page, last_page: 1, per_page: perPage, total: (res.items || []).length });
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Gagal memuat riwayat stok.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [productId, changeType, dateFrom, dateTo, page, perPage, reloadTick]);

  const totalIn = useMemo(
    () => logs.filter((l) => Number(l.qty_change ?? 0) > 0).reduce((s, l) => s + Math.abs(Number(l.qty_change ?? 0)), 0),
    [logs],
  );
  const totalOut = useMemo(
    () => logs.filter((l) => Number(l.qty_change ?? 0) < 0).reduce((s, l) => s + Math.abs(Number(l.qty_change ?? 0)), 0),
    [logs],
  );

  function resetFilters() {
    setChangeType('ALL');
    setProductId('');
    setDateFrom('');
    setDateTo('');
    setPerPage(25);
    setPage(1);
  }

  async function fetchAllFilteredLogs() {
    const first = await getStockLogs({ productId, changeType, dateFrom, dateTo, page: 1, perPage: 100 });
    const collected = [...(first.items || [])];
    const lastPage = Math.min(Number(first.meta?.last_page || 1), 10);
    for (let nextPage = 2; nextPage <= lastPage; nextPage += 1) {
      const res = await getStockLogs({ productId, changeType, dateFrom, dateTo, page: nextPage, perPage: 100 });
      collected.push(...(res.items || []));
    }
    return collected;
  }

  async function handleExport(format) {
    setExporting(format);
    try {
      const allLogs = await fetchAllFilteredLogs();
      if (!allLogs.length) {
        showToast('Tidak ada data riwayat stok untuk diekspor.', 'error');
        return;
      }
      if (format === 'excel') {
        exportStockLogsExcel(allLogs);
        showToast(`Rekap ${allLogs.length} riwayat stok berhasil diekspor ke Excel.`);
      } else {
        exportStockLogsPdf(allLogs, { dateFrom, dateTo, changeType });
      }
    } catch (err) {
      showToast(err.message || 'Gagal mengekspor riwayat stok.', 'error');
    } finally {
      setExporting('');
    }
  }

  function openEditModal(log) {
    setEditError('');
    setEditingLog(log);
    setEditForm({
      change_type: log.change_type === 'OUT' ? 'OUT' : 'IN',
      quantity: String(Math.max(1, Math.abs(Number(log.qty_change ?? log.quantity ?? 1)))),
      note: log.note || '',
    });
  }

  async function submitEdit(event) {
    event.preventDefault();
    if (!editingLog) return;
    setEditError('');
    setEditSaving(true);
    try {
      await updateStockLog(editingLog.id, {
        change_type: editForm.change_type,
        quantity: Number(editForm.quantity),
        note: editForm.note.trim(),
      });
      setEditingLog(null);
      setReloadTick((t) => t + 1);
      await onRefreshInventory();
      showToast('Riwayat stok berhasil diperbarui.');
    } catch (err) {
      setEditError(err.message || 'Gagal memperbarui riwayat stok.');
    } finally {
      setEditSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deletingLog) return;
    setDeleting(true);
    try {
      await deleteStockLog(deletingLog.id);
      setDeletingLog(null);
      setReloadTick((t) => t + 1);
      await onRefreshInventory();
      showToast('Riwayat stok berhasil dihapus dan stok produk disesuaikan.');
    } catch (err) {
      showToast(err.message || 'Gagal menghapus riwayat stok.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  return <>
    <PageHeading
      eyebrow="AUDIT & PERGERAKAN STOK"
      title="Riwayat Stok"
      subtitle="Pantau seluruh mutasi stok masuk dan keluar barang."
      action={
        <div className="history-export-actions">
          <button
            type="button"
            className="button button-outline"
            disabled={loading || meta.total === 0 || Boolean(exporting)}
            onClick={() => handleExport('pdf')}
          >
            <Printer size={15} />{exporting === 'pdf' ? 'Menyiapkan...' : 'Ekspor PDF'}
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={loading || meta.total === 0 || Boolean(exporting)}
            onClick={() => handleExport('excel')}
          >
            <Download size={15} />{exporting === 'excel' ? 'Menyiapkan...' : 'Ekspor Excel'}
          </button>
        </div>
      }
    />

    <div className="stats-grid restock-stats-grid">
      <StatCard label="Total catatan" value={meta.total} note="Sesuai filter aktif" tone="blue" icon={ClipboardList} />
      <StatCard label="Stok masuk (halaman ini)" value={`+${totalIn.toLocaleString('id-ID')}`} note="Total unit masuk" tone="green" icon={ArrowDownRight} />
      <StatCard label="Stok keluar (halaman ini)" value={`−${totalOut.toLocaleString('id-ID')}`} note="Total unit keluar" tone="red" icon={ArrowUpRight} />
    </div>

    <section className="panel history-panel">
      <div className="history-filters">
        <div className="history-filter-field">
          <label>Jenis Mutasi</label>
          <select value={changeType} onChange={(e) => { setChangeType(e.target.value); setPage(1); }}>
            <option value="ALL">Semua jenis</option>
            <option value="IN">Stok Masuk (IN)</option>
            <option value="OUT">Stok Keluar (OUT)</option>
          </select>
        </div>

        <div className="history-filter-field history-filter-product">
          <label>Barang</label>
          <select value={productId} onChange={(e) => { setProductId(e.target.value); setPage(1); }}>
            <option value="">Semua barang</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>{item.code} — {item.name}</option>
            ))}
          </select>
        </div>

        <div className="history-filter-field">
          <label>Dari Tanggal</label>
          <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
        </div>

        <div className="history-filter-field">
          <label>Sampai Tanggal</label>
          <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
        </div>

        <div className="history-filter-field">
          <label>Tampilkan</label>
          <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}>
            <option value={10}>10 baris</option>
            <option value={25}>25 baris</option>
            <option value={50}>50 baris</option>
            <option value={100}>100 baris</option>
          </select>
        </div>

        <button type="button" className="button button-outline history-reset-btn" onClick={resetFilters}>
          Reset
        </button>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 14 }}>{error}</div>}

      {loading ? (
        <div className="empty-state"><h3>Memuat riwayat stok...</h3><p>Mengambil data log mutasi terbaru.</p></div>
      ) : logs.length === 0 ? (
        <EmptyState title="Belum ada riwayat stok" detail="Tidak ada catatan mutasi stok yang sesuai dengan filter saat ini." />
      ) : (
        <div className="table-wrap">
          <table className="data-table history-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Barang</th>
                <th>Jenis</th>
                <th>Perubahan</th>
                <th>Stok</th>
                <th>Catatan</th>
                <th>Oleh</th>
                <th className="col-actions">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const matchedItem = log.product_id ? itemMap.get(String(log.product_id)) : null;
                const signed = Number(log.qty_change ?? 0);
                const signPrefix = signed > 0 ? '+' : signed < 0 ? '−' : '';
                const changeClass = signed > 0 ? 'positive' : signed < 0 ? 'negative' : '';
                return (
                  <tr key={log.id}>
                    <td className="history-time-cell">{log.time}</td>
                    <td>
                      {matchedItem ? (
                        <button type="button" className="history-item-link" onClick={() => onView(matchedItem)}>
                          <strong>{log.item}</strong>
                          <span>{log.product_code || matchedItem.code}</span>
                        </button>
                      ) : (
                        <div className="history-item-static">
                          <strong>{log.item}</strong>
                          {log.product_code ? <span>{log.product_code}</span> : null}
                        </div>
                      )}
                    </td>
                    <td><ChangeTypeBadge changeType={log.change_type} /></td>
                    <td>
                      <b className={changeClass}>
                        {signPrefix}{Math.abs(signed)} {log.unit}
                      </b>
                    </td>
                    <td className="history-stock-flow">
                      {log.qty_before !== null && log.qty_after !== null
                        ? `${log.qty_before} → ${log.qty_after} ${log.unit}`
                        : '—'}
                    </td>
                    <td>{log.note || '—'}</td>
                    <td>{log.user_name || 'Sistem'}</td>
                    <td className="col-actions">
                      <div className="table-actions">
                        <button type="button" onClick={() => openEditModal(log)} title="Edit riwayat stok" aria-label="Edit riwayat stok">
                          <Pencil size={15} />
                        </button>
                        <button type="button" className="action-danger" onClick={() => setDeletingLog(log)} title="Hapus riwayat stok" aria-label="Hapus riwayat stok">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && meta.total > 0 && (
        <div className="pagination-bar">
          <span className="pagination-summary">
            Halaman <strong>{meta.current_page}</strong> dari <strong>{meta.last_page}</strong> · Total <strong>{meta.total}</strong> catatan
          </span>
          <div className="pagination-controls">
            <button
              type="button"
              className="page-button"
              disabled={meta.current_page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="page-button"
              disabled={meta.current_page >= meta.last_page}
              onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </section>

    {editingLog && (
      <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !editSaving) setEditingLog(null); }}>
        <div className="detail-modal history-edit-modal">
          <div className="modal-header">
            <div>
              <span className="eyebrow">EDIT RIWAYAT STOK</span>
              <h2>{editingLog.item}</h2>
            </div>
            <button type="button" className="icon-button" disabled={editSaving} onClick={() => setEditingLog(null)}><X size={18} /></button>
          </div>
          <form onSubmit={submitEdit} className="history-edit-form">
            <label className="form-field">
              <span>Jenis Mutasi *</span>
              <select value={editForm.change_type} onChange={(e) => setEditForm((f) => ({ ...f, change_type: e.target.value }))}>
                <option value="IN">Stok Masuk (IN)</option>
                <option value="OUT">Stok Keluar (OUT)</option>
              </select>
            </label>
            <label className="form-field">
              <span>Jumlah ({editingLog.unit}) *</span>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={editForm.quantity}
                onChange={(e) => setEditForm((f) => ({ ...f, quantity: e.target.value }))}
              />
            </label>
            <label className="form-field">
              <span>Catatan</span>
              <input
                value={editForm.note}
                onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="Keterangan perubahan stok"
              />
            </label>
            {editError && <div className="inline-error"><AlertCircle size={15} />{editError}</div>}
            <div className="modal-actions">
              <button type="button" className="button button-outline" disabled={editSaving} onClick={() => setEditingLog(null)}>Batal</button>
              <button type="submit" className="button button-primary" disabled={editSaving}>{editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}</button>
            </div>
          </form>
        </div>
      </div>
    )}

    {deletingLog && (
      <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !deleting) setDeletingLog(null); }}>
        <div className="detail-modal confirm-modal" role="dialog" aria-modal="true">
          <div className="modal-header">
            <div>
              <span className="eyebrow">KONFIRMASI HAPUS</span>
              <h2>Hapus riwayat stok ini?</h2>
            </div>
            <button type="button" className="icon-button" disabled={deleting} onClick={() => setDeletingLog(null)}><X size={18} /></button>
          </div>
          <p className="confirm-modal-copy">
            Catatan mutasi untuk <strong>{deletingLog.item}</strong> ({deletingLog.change_type} {deletingLog.quantity} {deletingLog.unit}) akan dihapus dan stok produk akan disesuaikan kembali secara otomatis.
          </p>
          <div className="modal-actions">
            <button type="button" className="button button-outline" disabled={deleting} onClick={() => setDeletingLog(null)}>Batal</button>
            <button type="button" className="button button-danger" disabled={deleting} onClick={confirmDelete}>{deleting ? 'Menghapus...' : 'Ya, Hapus'}</button>
          </div>
        </div>
      </div>
    )}
  </>;
}

function TrashPage({ onRestored, showToast }) {
  const [tab, setTab] = useState('products');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [data, setData] = useState({ products: [], stock_logs: [] });

  async function loadTrash() {
    setLoading(true);
    try {
      const res = await getBackupItems();
      const nextProducts = res.products || [];
      const nextLogs = res.stock_logs || [];
      setData({
        products: nextProducts,
        stock_logs: nextLogs,
      });
      if (nextProducts.length === 0 && nextLogs.length > 0) {
        setTab('stock_logs');
      }
    } catch (err) {
      showToast(err.message || 'Gagal memuat tempat sampah.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadTrash(); }, []);

  async function handleRestoreProduct(item) {
    setBusyId(`p-${item.id}`);
    try {
      await restoreProduct(item.id);
      await loadTrash();
      await onRestored();
      showToast(`Barang "${item.name}" berhasil dipulihkan.`);
    } catch (err) {
      showToast(err.message || 'Gagal memulihkan barang.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function handleForceDeleteProduct(item) {
    setBusyId(`pf-${item.id}`);
    try {
      await forceDeleteProduct(item.id);
      await loadTrash();
      showToast(`Barang "${item.name}" dihapus permanen.`);
    } catch (err) {
      showToast(err.message || 'Gagal menghapus permanen.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function handleRestoreLog(log) {
    setBusyId(`l-${log.id}`);
    try {
      await restoreStockLog(log.id);
      await loadTrash();
      await onRestored();
      showToast(`Riwayat stok "${log.item}" berhasil dipulihkan.`);
    } catch (err) {
      showToast(err.message || 'Gagal memulihkan riwayat stok.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function handleForceDeleteLog(log) {
    setBusyId(`lf-${log.id}`);
    try {
      await forceDeleteStockLog(log.id);
      await loadTrash();
      showToast('Riwayat stok dihapus permanen.');
    } catch (err) {
      showToast(err.message || 'Gagal menghapus permanen.', 'error');
    } finally {
      setBusyId('');
    }
  }

  return <>
    <PageHeading
      eyebrow="PEMULIHAN DATA"
      title="Recycle Bin"
      subtitle="Data yang dihapus ditampung sementara di sini dan akan otomatis terhapus permanen setelah 30 hari."
      action={
        <button type="button" className="button button-outline" disabled={loading} onClick={loadTrash}>
          <RefreshCw size={15} />Muat Ulang
        </button>
      }
    />

    <div className="trash-category-grid" role="tablist" aria-label="Kategori Recycle Bin">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'products'}
        className={`trash-category-card ${tab === 'products' ? 'active' : ''}`}
        onClick={() => setTab('products')}
      >
        <div className="trash-category-icon is-blue"><Boxes size={20} /></div>
        <div className="trash-category-copy">
          <span>Barang Terhapus</span>
          <strong>{data.products.length} item</strong>
          <small>Produk yang dipindahkan sementara</small>
        </div>
        <span className="trash-category-count">{data.products.length}</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={tab === 'stock_logs'}
        className={`trash-category-card ${tab === 'stock_logs' ? 'active' : ''}`}
        onClick={() => setTab('stock_logs')}
      >
        <div className="trash-category-icon is-amber"><ClipboardList size={20} /></div>
        <div className="trash-category-copy">
          <span>Riwayat Stok Terhapus</span>
          <strong>{data.stock_logs.length} catatan</strong>
          <small>Log mutasi masuk &amp; keluar yang dihapus</small>
        </div>
        <span className="trash-category-count">{data.stock_logs.length}</span>
      </button>
    </div>

    <section className="panel history-panel">
      <div className="panel-heading">
        <div>
          <h2>{tab === 'products' ? 'Barang di Recycle Bin' : 'Riwayat Stok di Recycle Bin'}</h2>
          <p>{tab === 'products' ? 'Pulihkan barang ke Daftar Barang atau hapus permanen.' : 'Pulihkan riwayat stok (stok produk otomatis disesuaikan) atau hapus permanen.'}</p>
        </div>
      </div>

      {loading ? (
        <div className="empty-state"><h3>Memuat Recycle Bin...</h3><p>Mengambil data yang terhapus.</p></div>
      ) : tab === 'products' ? (
        data.products.length === 0 ? (
          <div className="trash-empty-box">
            <div className="trash-empty-icon"><Trash2 size={26} /></div>
            <strong>Recycle Bin Barang Masih Kosong</strong>
            <p>Saat admin menghapus barang dari Daftar Barang, datanya akan ditampung di sini selama 30 hari sebelum terhapus permanen.</p>
          </div>
        ) : (
          <div className="backup-list">
            {data.products.map((item) => (
              <div className="backup-row" key={item.id}>
                <div className="backup-row-left">
                  <div className="product-initial">{item.name.slice(0, 1).toUpperCase()}</div>
                  <div className="backup-row-info">
                    <strong>{item.name}</strong>
                    <span>{item.code} · {item.category || 'Tanpa kategori'} · Stok: {item.stock} {item.unit}</span>
                    <small>Dihapus: {item.deleted_label} · <em className="trash-days-pill">Sisa {item.remaining_days ?? 30} hari</em></small>
                  </div>
                </div>
                <div className="backup-row-actions">
                  <button
                    type="button"
                    className="button button-outline button-small"
                    disabled={Boolean(busyId)}
                    onClick={() => handleRestoreProduct(item)}
                  >
                    <RotateCcw size={14} />{busyId === `p-${item.id}` ? 'Memulihkan...' : 'Pulihkan'}
                  </button>
                  <button
                    type="button"
                    className="button button-danger button-small"
                    disabled={Boolean(busyId)}
                    onClick={() => handleForceDeleteProduct(item)}
                    title="Hapus permanen"
                  >
                    <Trash2 size={14} />Hapus Permanen
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : data.stock_logs.length === 0 ? (
        <div className="trash-empty-box">
          <div className="trash-empty-icon"><ClipboardList size={26} /></div>
          <strong>Recycle Bin Riwayat Stok Masih Kosong</strong>
          <p>Saat admin menghapus catatan di Riwayat Stok, datanya akan ditampung di sini selama 30 hari sebelum terhapus permanen.</p>
        </div>
      ) : (
        <div className="backup-list">
          {data.stock_logs.map((log) => {
            const signed = Number(log.qty_change ?? 0);
            const signPrefix = signed > 0 ? '+' : signed < 0 ? '−' : '';
            return (
              <div className="backup-row" key={log.id}>
                <div className="backup-row-left">
                  <div className={`activity-icon ${signed < 0 ? 'activity-out' : 'activity-in'}`}>
                    {signed < 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                  </div>
                  <div className="backup-row-info">
                    <strong>{log.item} ({signPrefix}{Math.abs(signed)} {log.unit})</strong>
                    <span>{log.change_type} · {log.note || 'Tanpa catatan'}</span>
                    <small>Dihapus: {log.deleted_label} · <em className="trash-days-pill">Sisa {log.remaining_days ?? 30} hari</em></small>
                  </div>
                </div>
                <div className="backup-row-actions">
                  <button
                    type="button"
                    className="button button-outline button-small"
                    disabled={Boolean(busyId)}
                    onClick={() => handleRestoreLog(log)}
                  >
                    <RotateCcw size={14} />{busyId === `l-${log.id}` ? 'Memulihkan...' : 'Pulihkan'}
                  </button>
                  <button
                    type="button"
                    className="button button-danger button-small"
                    disabled={Boolean(busyId)}
                    onClick={() => handleForceDeleteLog(log)}
                    title="Hapus permanen"
                  >
                    <Trash2 size={14} />Hapus Permanen
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  </>;
}

function ItemModal({ item, onClose, onEdit, onUpdateStock }) {
  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [labelCount, setLabelCount] = useState(6);
  const barcodeSvgRef = useRef(null);

  useEffect(() => {
    if (!item?.id) return undefined;
    let active = true;
    setLoadingLogs(true);
    getProductStockLogs(item.id, { perPage: 8 })
      .then((res) => {
        if (active) setLogs(res.items || []);
      })
      .catch(() => {
        if (active) setLogs([]);
      })
      .finally(() => {
        if (active) setLoadingLogs(false);
      });
    return () => { active = false; };
  }, [item?.id]);

  if (!item) return null;
  const barcodeValue = String(item.barcode || item.code || '').trim();
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="detail-modal detail-modal-wide">
    <div className="modal-header"><div><span className="eyebrow">DETAIL INVENTARIS</span><h2>Informasi Barang</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div>
    <div className="detail-product"><div className="product-initial large-initial">{item.name.slice(0, 1).toUpperCase()}</div><div><h3>{item.name}</h3><span>{item.code}</span><StatusBadge item={item} /></div></div>
    <div className="detail-grid"><div><span>Kategori</span><strong>{item.category || '—'}</strong></div><div><span>Harga produk</span><strong className="detail-price">{formatCurrency(item.price)}</strong></div><div><span>Jumlah stok</span><strong>{item.stock} {item.unit}</strong></div><div><span>Batas minimum</span><strong>{item.min_stock ?? 5} {item.unit}</strong></div><div><span>Lokasi</span><strong>{item.location || 'Belum diatur'}</strong></div><div className="detail-wide"><span>Deskripsi</span><strong>{item.description || 'Tidak ada deskripsi.'}</strong></div></div>
    {barcodeValue && (
      <div className="detail-barcode-section">
        <div className="detail-barcode-header">
          <div>
            <span>Barcode &amp; Label Stiker</span>
            <small>{item.barcode ? 'Menggunakan barcode produk' : 'Menggunakan kode barang (belum ada barcode khusus)'}</small>
          </div>
          <div className="detail-barcode-controls">
            <select value={labelCount} onChange={(e) => setLabelCount(Number(e.target.value))} aria-label="Jumlah label cetak">
              <option value={1}>1 label</option>
              <option value={3}>3 label</option>
              <option value={6}>6 label</option>
              <option value={9}>9 label</option>
              <option value={12}>12 label</option>
            </select>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => downloadBarcodePng(barcodeSvgRef.current, `barcode-${item.code || item.id}.png`)}
            >
              <Download size={14} />PNG
            </button>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => printBarcodeLabels(item, labelCount)}
            >
              <Printer size={14} />Cetak Label
            </button>
          </div>
        </div>
        <div className="detail-barcode-preview">
          <BarcodeSvg value={barcodeValue} svgRef={barcodeSvgRef} height={52} width={1.8} fontSize={13} />
        </div>
      </div>
    )}
    <div className="detail-history">
      <div className="detail-history-header">
        <span>Riwayat Perubahan Stok Terbaru</span>
        <small>{logs.length ? `${logs.length} catatan` : ''}</small>
      </div>
      {loadingLogs ? (
        <p className="detail-history-empty">Memuat riwayat stok...</p>
      ) : logs.length === 0 ? (
        <p className="detail-history-empty">Belum ada riwayat perubahan stok untuk barang ini.</p>
      ) : (
        <div className="detail-history-list">
          {logs.map((log) => {
            const signed = Number(log.qty_change ?? 0);
            const signPrefix = signed > 0 ? '+' : signed < 0 ? '−' : '';
            const changeClass = signed > 0 ? 'positive' : signed < 0 ? 'negative' : '';
            return (
              <div className="detail-history-row" key={log.id}>
                <div className="detail-history-left">
                  <ChangeTypeBadge changeType={log.change_type} />
                  <div>
                    <strong>{log.note || 'Perubahan stok'}</strong>
                    <span>
                      {log.time}
                      {log.user_name ? ` · ${log.user_name}` : ''}
                    </span>
                  </div>
                </div>
                <div className="detail-history-right">
                  <b className={changeClass}>{signPrefix}{Math.abs(signed)} {log.unit}</b>
                  {log.qty_before !== null && log.qty_after !== null && (
                    <span>{log.qty_before} → {log.qty_after}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
    <div className="modal-actions"><button className="button button-outline" onClick={() => onUpdateStock(item)}><RefreshCw size={15} />Perbarui stok</button><button className="button button-primary" onClick={() => onEdit(item)}><Pencil size={15} />Edit barang</button></div>
  </div></div>;
}

function ProfileModal({ open, user, onClose, onSaved }) {
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(user?.name || '');
    setUsername(user?.username || '');
    setEmail(user?.email || '');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  }, [open, user]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  async function submit(event) {
    event.preventDefault();
    setError('');

    if (newPassword || confirmPassword || currentPassword) {
      if (!currentPassword) {
        setError('Masukkan password saat ini untuk mengganti password.');
        return;
      }
      if (newPassword.length < 8) {
        setError('Password baru minimal terdiri dari 8 karakter.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Konfirmasi password baru tidak cocok.');
        return;
      }
    }

    setSaving(true);
    try {
      const result = await updateOwnerProfile({
        name,
        username,
        email,
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      });
      onSaved(result);
      onClose();
    } catch (err) {
      setError(err.message || 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
    <div className="detail-modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title">
      <div className="modal-header">
        <div>
          <span className="eyebrow">AKUN PEMILIK TOKO</span>
          <h2 id="profile-modal-title">Edit Profil & Password</h2>
        </div>
        <button className="icon-button" disabled={saving} onClick={onClose} aria-label="Tutup"><X size={18} /></button>
      </div>
      <form className="profile-modal-form" onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field"><span>Nama lengkap *</span><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama pemilik toko" /></label>
          <label className="form-field"><span>Username *</span><input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username login" /></label>
          <label className="form-field form-field-wide"><span>Email *</span><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@istanajaya.com" /></label>
        </div>

        <div className="profile-modal-section">
          <div className="profile-modal-section-head">
            <strong>Ubah Password (Opsional)</strong>
            <button type="button" className="text-link" onClick={() => setShowPasswords((v) => !v)}>
              {showPasswords ? <><EyeOff size={14} /> Sembunyikan</> : <><Eye size={14} /> Tampilkan</>}
            </button>
          </div>
          <div className="form-grid">
            <label className="form-field form-field-wide"><span>Password saat ini</span><input type={showPasswords ? 'text' : 'password'} value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Isi jika ingin mengganti password" autoComplete="current-password" /></label>
            <label className="form-field"><span>Password baru</span><input type={showPasswords ? 'text' : 'password'} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Minimal 8 karakter" autoComplete="new-password" /></label>
            <label className="form-field"><span>Konfirmasi password baru</span><input type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Ulangi password baru" autoComplete="new-password" /></label>
          </div>
        </div>

        {error && <div className="inline-error"><AlertCircle size={15} />{error}</div>}

        <div className="modal-actions">
          <button type="button" className="button button-outline" disabled={saving} onClick={onClose}>Batal</button>
          <button type="submit" className="button button-primary" disabled={saving}><Check size={15} />{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</button>
        </div>
      </form>
    </div>
  </div>;
}

function LogoutConfirmModal({ open, loading, onCancel, onConfirm }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !loading) onCancel(); }}>
    <div className="detail-modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="logout-confirm-title">
      <div className="modal-header">
        <div>
          <span className="eyebrow">KONFIRMASI KELUAR</span>
          <h2 id="logout-confirm-title">Keluar dari aplikasi?</h2>
        </div>
        <button className="icon-button" disabled={loading} onClick={onCancel} aria-label="Tutup"><X size={18} /></button>
      </div>
      <p className="confirm-modal-copy">
        Anda akan keluar dari sesi pemilik toko. Anda perlu masuk kembali untuk mengakses dan mengelola data inventaris.
      </p>
      <div className="modal-actions">
        <button type="button" className="button button-outline" disabled={loading} onClick={onCancel}>Batal</button>
        <button type="button" className="button button-danger" disabled={loading} onClick={onConfirm}>
          <LogOut size={15} />{loading ? 'Keluar...' : 'Ya, Keluar'}
        </button>
      </div>
    </div>
  </div>;
}

function Toast({ toast, onClose }) {
  useEffect(() => { if (!toast) return undefined; const timer = setTimeout(onClose, 3800); return () => clearTimeout(timer); }, [toast, onClose]);
  if (!toast) return null;
  return <div className={`toast ${toast.type === 'error' ? 'toast-error' : 'toast-success'}`}>{toast.type === 'error' ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}<span>{toast.message}</span><button onClick={onClose}><X size={15} /></button></div>;
}

function InventoryApp({ user, onUserUpdated, onRequireRelogin, onLogout, theme, onToggleTheme }) {
  const [items, setItems] = useState([]);
  const [activities, setActivities] = useState([]);
  const [categories, setCategories] = useState([]);
  const [page, setPage] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState(null);
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [viewingItem, setViewingItem] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [stockInitialType, setStockInitialType] = useState('in');
  const [toast, setToast] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  async function refreshData() {
    setLoading(true); setLoadError('');
    try {
      const [itemsData, activityData, categoryData] = await Promise.all([getItems(), getActivities(), getCategories()]);
      setItems(itemsData); setActivities(activityData); setCategories(categoryData);
      return true;
    } catch (error) {
      setLoadError(error.message || 'Tidak dapat mengambil data dari server.');
      return false;
    } finally { setLoading(false); }
  }

  useEffect(() => { refreshData(); }, []);

  const pageTitle = useMemo(() => ({ dashboard: 'Dashboard', items: 'Daftar Barang', stock: 'Update Stok', history: 'Riwayat Stok', restock: 'Rekomendasi Restok', trash: 'Recycle Bin', search: 'Cari Barang' }[page] || 'Dashboard'), [page]);
  const showToast = (message, type = 'success') => setToast({ message, type });

  function openAddItem() { setViewingItem(null); setEditingItem(null); setItemFormOpen(true); }
  function startEdit(item) { setViewingItem(null); setEditingItem(item); setItemFormOpen(true); }

  async function saveItem(data) {
    setSaving(true);
    try {
      if (editingItem) await updateItem(editingItem.id, data);
      else await createItem(data);
      await refreshData();
      setItemFormOpen(false);
      setEditingItem(null);
      showToast(editingItem ? 'Informasi barang berhasil diperbarui.' : 'Barang baru berhasil ditambahkan.');
    } catch (error) { showToast(error.message, 'error'); }
    finally { setSaving(false); }
  }

  async function confirmDeleteItem() {
    if (!deletingItem) return;
    setDeletingProduct(true);
    try {
      await deleteItem(deletingItem.id);
      setDeletingItem(null);
      await refreshData();
      showToast(`Barang "${deletingItem.name}" berhasil dihapus.`);
    } catch (error) {
      showToast(error.message || 'Gagal menghapus barang.', 'error');
    } finally {
      setDeletingProduct(false);
    }
  }

  async function saveStock(id, type, quantity, note) {
    setSaving(true);
    try {
      await updateStock(id, type, quantity, note);
      await refreshData(); setPage('items');
      showToast('Perubahan stok berhasil disimpan.');
      return true;
    } catch (error) { showToast(error.message, 'error'); return false; }
    finally { setSaving(false); }
  }

  async function applyExcelImport(rows) {
    setSaving(true);
    try {
      const result = await importItems(rows);
      const refreshed = await refreshData();
      const summary = `Sinkronisasi selesai: ${result.created || 0} barang baru, ${result.updated || 0} data diperbarui, dan ${result.unchanged || 0} barang tidak berubah.`;
      if (refreshed) {
        showToast(summary);
      } else {
        showToast('Impor sudah diterima server, tetapi daftar inventaris belum berhasil dimuat ulang. Tekan Coba lagi pada pemberitahuan di atas.', 'error');
      }
      return result;
    } catch (error) {
      showToast(error.message || 'Impor Excel gagal.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function runSuggestion(data) { return suggestItem(data); }

  function openSearch() { setPage('search'); }
  function updateStockFromModal(item, preferredType) {
    setViewingItem(null);
    setStockItemId(item.id);
    setStockInitialType(preferredType || 'in');
    setPage('stock');
  }
  async function confirmLogout() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
      setConfirmLogoutOpen(false);
    }
  }

  return <div className="app-shell">
    <Sidebar page={page} setPage={(next) => { setEditingItem(null); setPage(next); }} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
    <main className="main-area">
      <Topbar title={pageTitle} setSearchQuery={setSearchQuery} onSearch={openSearch} setMobileOpen={setMobileOpen} user={user} onOpenProfile={() => setProfileOpen(true)} onLogout={() => setConfirmLogoutOpen(true)} theme={theme} onToggleTheme={onToggleTheme} />
      <div className="page-content">
        {isMockMode() && <div className="demo-banner"><span className="demo-dot" /><strong>MODE DEMO</strong><span>Data tersimpan di browser ini. Integrasi Laravel belum diaktifkan.</span></div>}
        {loadError && <div className="error-banner"><AlertCircle size={16} /><span>{loadError} Pastikan Laravel aktif dan alamat API sudah benar.</span><button onClick={refreshData}>Coba lagi</button></div>}
        {loading ? <div className="loading-state"><div className="spinner" /><span>Memuat data inventaris...</span></div> : <>
          {page === 'dashboard' && <Dashboard items={items} activities={activities} onView={setViewingItem} onEdit={startEdit} onAdd={openAddItem} setPage={setPage} />}
          {page === 'items' && <ItemsPage items={items} onView={setViewingItem} onEdit={startEdit} onDelete={setDeletingItem} onAdd={openAddItem} isDemo={isMockMode()} />}
          {page === 'stock' && <StockPage items={items} categories={categories} onSave={saveStock} onImport={applyExcelImport} onRefreshInventory={refreshData} onAdd={openAddItem} saving={saving} initialItemId={stockItemId} initialType={stockInitialType} setPage={setPage} />}
          {page === 'history' && <StockHistoryPage items={items} onView={setViewingItem} onRefreshInventory={refreshData} showToast={showToast} />}
          {page === 'restock' && <RestockPage items={items} onView={setViewingItem} setPage={setPage} />}
          {page === 'trash' && <TrashPage onRestored={refreshData} showToast={showToast} />}
          {page === 'search' && <SearchPage items={items} query={searchQuery} setQuery={setSearchQuery} onView={setViewingItem} onEdit={startEdit} setPage={setPage} />}
        </>}

      </div>
    </main>
    <ItemModal item={viewingItem} onClose={() => setViewingItem(null)} onEdit={startEdit} onUpdateStock={updateStockFromModal} />
    <ItemFormModal
      open={itemFormOpen}
      editingItem={editingItem}
      onSave={saveItem}
      onCancel={() => { setItemFormOpen(false); setEditingItem(null); }}
      saving={saving}
      onSuggest={runSuggestion}
      categories={categories}
    />
    {deletingItem && (
      <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !deletingProduct) setDeletingItem(null); }}>
        <div className="detail-modal confirm-modal" role="dialog" aria-modal="true">
          <div className="modal-header">
            <div>
              <span className="eyebrow">KONFIRMASI HAPUS</span>
              <h2>Hapus barang ini?</h2>
            </div>
            <button type="button" className="icon-button" disabled={deletingProduct} onClick={() => setDeletingItem(null)}><X size={18} /></button>
          </div>
          <p className="confirm-modal-copy">
            Barang <strong>{deletingItem.name}</strong> ({deletingItem.code}) akan dipindahkan ke <strong>Recycle Bin</strong> dan masih dapat dipulihkan kembali jika diperlukan.
          </p>
          <div className="modal-actions">
            <button type="button" className="button button-outline" disabled={deletingProduct} onClick={() => setDeletingItem(null)}>Batal</button>
            <button type="button" className="button button-danger" disabled={deletingProduct} onClick={confirmDeleteItem}>{deletingProduct ? 'Menghapus...' : 'Ya, Hapus'}</button>
          </div>
        </div>
      </div>
    )}
    <ProfileModal
      open={profileOpen}
      user={user}
      onClose={() => setProfileOpen(false)}
      onSaved={(result) => {
        if (result?.requiresRelogin) {
          if (typeof onRequireRelogin === 'function') {
            onRequireRelogin(result.message || 'Password berhasil diperbarui. Silakan login kembali.');
          } else {
            onLogout();
          }
          return;
        }
        onUserUpdated(result.user);
        showToast(result?.message || 'Profil berhasil diperbarui.');
      }}
    />
    <LogoutConfirmModal open={confirmLogoutOpen} loading={loggingOut} onCancel={() => setConfirmLogoutOpen(false)} onConfirm={confirmLogout} />
    <Toast toast={toast} onClose={() => setToast(null)} />
  </div>;
}

function LoginPage({ onLogin, notice = '', theme = 'light', onToggleTheme }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onLogin({ username, password });
    } catch (loginError) {
      setError(loginError.message || 'Tidak dapat masuk. Periksa kembali akun Anda.');
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo() {
    setUsername('owner');
    setPassword('owner123');
    setError('');
  }

  return <main className="login-screen">
    <section className="login-story">
      <div className="login-story-inner">
        <div className="login-wordmark">
          <div>
            <span>TOKO ISTANA JAYA</span>
            <span>INVENTORY MANAGEMENT</span>
          </div>
        </div>

        <div className="login-story-copy">
          <span className="login-kicker">SISTEM OPERASIONAL TOKO</span>
          <h1>Inventaris toko <em>lebih terkendali.</em></h1>
          <p>Kelola stok barang, pencatatan masuk &amp; keluar, serta rekap laporan toko dalam satu sistem terpusat.</p>
        </div>

        <div className="login-story-foot">
          <span>SISTEM INVENTARIS INTERNAL</span>
        </div>
      </div>
    </section>

    <section className="login-panel">
      {typeof onToggleTheme === 'function' && (
        <button
          type="button"
          className="login-theme-toggle"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
          aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
        </button>
      )}

      <div className="login-panel-inner">
        <div className="login-mobile-wordmark">
          <div>
            <span>TOKO ISTANA JAYA</span>
            <span>INVENTORY MANAGEMENT</span>
          </div>
        </div>

        <div className="login-card">
          <div className="login-heading">
            <div className="login-icon"><ShieldCheck size={22} /></div>
            <span className="login-eyebrow">AKSES PEMILIK TOKO</span>
            <h2>Selamat datang</h2>
            <p>Masuk dengan akun owner untuk mengelola inventaris dan laporan stok.</p>
          </div>

          {notice && <div className="login-notice"><CheckCircle2 size={16} /><span>{notice}</span></div>}

          <form className="login-form" onSubmit={submit}>
            <label className="login-field">
              <span>Username atau email</span>
              <div className="login-input-wrap"><span className="login-input-prefix">@</span><input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Masukkan username atau email" required /></div>
            </label>
            <label className="login-field">
              <span>Password</span>
              <div className="login-input-wrap"><LockKeyhole size={16} /><input autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan password" required /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
            </label>
            {error && <div className="login-error"><AlertCircle size={16} /><span>{error}</span></div>}
            <button className="login-submit" type="submit" disabled={submitting}>{submitting ? 'Memeriksa akun...' : <>Masuk ke dashboard <ArrowRight size={17} /></>}</button>
          </form>

          <div className="login-security-note"><LockKeyhole size={14} /><span>Akses dibatasi untuk akun dengan peran <strong>owner</strong>.</span></div>
        </div>

        <div className="login-footer">© 2026 Istana Jaya Elektronik · Inventory Management</div>
      </div>
    </section>
  </main>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authNotice, setAuthNotice] = useState('');
  const [theme, setTheme] = useState(() => {
    try {
      return window.localStorage.getItem('istana_jaya_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('istana_jaya_theme', theme);
    } catch {
      // Abaikan error penyimpanan jika storage dibatasi.
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    setUnauthorizedHandler((message) => {
      setUser(null);
      setAuthNotice(message || 'Sesi login sudah berakhir. Silakan masuk kembali.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    restoreOwnerSession()
      .then((restoredUser) => { if (active) setUser(restoredUser); })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);

  async function handleLogin(credentials) {
    setAuthNotice('');
    const loggedInUser = await loginOwner(credentials);
    setUser(loggedInUser);
  }

  async function handleLogout() {
    await logoutOwner();
    setAuthNotice('');
    setUser(null);
  }

  function handleRequireRelogin(message) {
    setUser(null);
    setAuthNotice(message || 'Password berhasil diperbarui. Silakan login kembali.');
  }

  if (checkingSession) {
    return <div className="auth-loading"><div className="spinner" /><span>Memeriksa sesi pemilik...</span></div>;
  }

  if (!user) return <LoginPage onLogin={handleLogin} notice={authNotice} theme={theme} onToggleTheme={toggleTheme} />;
  return <InventoryApp user={user} onUserUpdated={setUser} onRequireRelogin={handleRequireRelogin} onLogout={handleLogout} theme={theme} onToggleTheme={toggleTheme} />;
}
