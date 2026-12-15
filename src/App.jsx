import { useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertCircle, AlertTriangle, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight,
  Bell, Boxes, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight,
  CircleHelp, ClipboardList, Download, Eye, EyeOff, FileSpreadsheet, Filter, LayoutDashboard, LockKeyhole,
  LogOut, Menu, Package, Pencil, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Upload, X, XCircle,
} from 'lucide-react';
import { createItem, getActivities, getCategories, getItems, importItems, isMockMode, setUnauthorizedHandler, suggestItem, updateItem, updateStock } from './api';
import { loginOwner, logoutOwner, restoreOwnerSession, updateOwnerProfile } from './auth';
import { exportInventoryExcel, readExcelInventory } from './excel';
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
  const searchable = `${item.name || ''} ${item.code || ''} ${item.category || ''}`;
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
  const nav = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'items', label: 'Daftar Barang', icon: Boxes },
    { id: 'add', label: 'Tambah Barang', icon: Plus },
    { id: 'stock', label: 'Update Stok', icon: RefreshCw },
    { id: 'receipt', label: 'Scan Faktur', icon: Camera },
    { id: 'excel', label: 'Sinkronisasi Excel', icon: FileSpreadsheet },
  ];
  const activePage = page === 'search' ? 'items' : page;
  return <>
    {mobileOpen && <button className="mobile-scrim" aria-label="Tutup menu" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="brand-lockup brand-lockup-text">
        <div><strong>ISTANA JAYA</strong><span>INVENTORY MANAGEMENT</span></div>
        <button className="sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Tutup menu"><X size={18} /></button>
      </div>
      <div className="sidebar-caption">MENU UTAMA</div>
      <nav className="side-nav">
        {nav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${activePage === id ? 'active' : ''}`} onClick={() => { setPage(id); setMobileOpen(false); }}>
          <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-store"><span className="store-dot" /><div><strong>TOKO ISTANA JAYA</strong><span>Inventory internal</span></div></div>
        <div className="sidebar-foot">ASAH 2026 <span>•</span> CAPSTONE</div>
      </div>
    </aside>
  </>;
}

function Topbar({ title, items = [], setSearchQuery, onSearch, onView, setMobileOpen, alertCount, onOpenAlerts, user, onOpenProfile, onLogout }) {
  const [query, setQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const initials = (user?.name || 'Owner').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  const alertItems = useMemo(() => {
    const priority = (item) => {
      const s = getStatus(item);
      if (s === 'Habis') return 0;
      if (s === 'Stok rendah') return 1;
      if (item.needs_stock_check) return 2;
      return 3;
    };
    return items
      .filter((item) => getStatus(item) !== 'Tersedia' || item.needs_stock_check)
      .sort((a, b) => priority(a) - priority(b) || Number(a.stock) - Number(b.stock));
  }, [items]);

  const outCount = alertItems.filter((item) => getStatus(item) === 'Habis').length;
  const lowCount = alertItems.filter((item) => getStatus(item) === 'Stok rendah').length;
  const checkOnlyCount = alertItems.filter((item) => getStatus(item) === 'Tersedia' && item.needs_stock_check).length;
  const totalAlerts = alertItems.length;

  useEffect(() => {
    if (!notifOpen) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') setNotifOpen(false); };
    const onClickOutside = (event) => {
      if (!event.target.closest('.notification-wrap')) setNotifOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [notifOpen]);

  return <header className="topbar">
    <button className="mobile-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Buka menu"><Menu size={20} /></button>
    <div className="topbar-title"><span>TOKO ISTANA JAYA</span><strong>{title}</strong></div>
    <form className="top-search" onSubmit={(event) => { event.preventDefault(); setSearchQuery(query); onSearch(); }}>
      <Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau kode barang..." /><kbd>Enter</kbd>
    </form>
    <div className="notification-wrap">
      <button
        type="button"
        className={`icon-button notification-button ${notifOpen ? 'active' : ''}`}
        aria-label="Lihat barang yang perlu diperiksa"
        aria-expanded={notifOpen}
        title="Lihat notifikasi stok"
        onClick={() => setNotifOpen((prev) => !prev)}
      >
        <Bell size={18} />
        {totalAlerts > 0 && <span className="notification-count">{totalAlerts}</span>}
      </button>
      {notifOpen && <div className="notification-dropdown" role="dialog" aria-label="Notifikasi stok">
        <div className="notification-header">
          <div>
            <strong>Notifikasi Stok ({totalAlerts})</strong>
            <span>{outCount} habis · {lowCount} rendah · {checkOnlyCount} perlu dicek</span>
          </div>
          <button type="button" className="top-search-clear" aria-label="Tutup notifikasi" onClick={() => setNotifOpen(false)}><X size={15} /></button>
        </div>
        {alertItems.length ? <>
          <div className="notification-list">
            {alertItems.map((item) => <button
              key={item.id}
              type="button"
              className="notification-item"
              onClick={() => { setNotifOpen(false); onView(item); }}
            >
              <div className="notification-item-copy">
                <strong>{item.name}</strong>
                <span>{item.code} · {item.category || 'Tanpa kategori'} · Stok: {item.stock} {item.unit}</span>
              </div>
              <StatusBadge item={item} />
            </button>)}
          </div>
          <button
            type="button"
            className="live-search-all"
            onClick={() => { setNotifOpen(false); onOpenAlerts(); }}
          >
            Lihat semua di Daftar Barang ({alertItems.length}) <ChevronRight size={14} />
          </button>
        </> : <div className="live-search-empty">Semua stok dalam kondisi aman.</div>}
      </div>}
    </div>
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

function ItemTable({ items, onView, onEdit, compact = false }) {
  if (!items.length) return <EmptyState title="Barang belum ditemukan" detail="Coba ubah kata pencarian atau tambahkan barang baru." />;
  return <div className="table-wrap"><table className="data-table">
    <thead><tr><th>KODE</th><th>NAMA BARANG</th><th>KATEGORI</th><th>HARGA</th><th>STOK</th><th>SATUAN</th><th>STATUS</th>{!compact && <th className="align-right">AKSI</th>}</tr></thead>
    <tbody>{items.map((item) => <tr key={item.id}>
      <td><span className="code-text">{item.code}</span></td>
      <td><button className="item-name-button" onClick={() => onView(item)}>{item.name}</button><span className="mobile-item-sub">{item.category}</span></td>
      <td className="muted-cell">{item.category || '—'}</td>
      <td><strong className="price-cell">{formatCurrency(item.price)}</strong></td>
      <td><strong className="stock-number">{item.stock}</strong></td>
      <td className="muted-cell">{item.unit}</td>
      <td><StatusBadge item={item} /></td>
      {!compact && <td><div className="table-actions"><button onClick={() => onView(item)} title="Lihat detail">Detail</button><button onClick={() => onEdit(item)} title="Edit barang"><Pencil size={13} /></button></div></td>}
    </tr>)}</tbody>
  </table></div>;
}

function Dashboard({ items, activities, onView, onEdit, setPage }) {
  const total = items.length;
  const low = items.filter((item) => getStatus(item) === 'Stok rendah').length;
  const out = items.filter((item) => getStatus(item) === 'Habis').length;
  const available = items.filter((item) => getStatus(item) === 'Tersedia').length;
  const attention = items.filter((item) => getStatus(item) !== 'Tersedia').slice(0, 4);
  return <>
    <PageHeading eyebrow="RINGKASAN TOKO" title="Dashboard" subtitle="Pantau kondisi persediaan dan aktivitas stok dalam satu tampilan." action={<button className="button button-primary" onClick={() => setPage('add')}><Plus size={16} />Tambah Barang</button>} />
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
        <div className="panel-heading"><div><h2>Aktivitas stok</h2><p>Perubahan stok terbaru.</p></div><span className="panel-icon"><Activity size={17} /></span></div>
        {activities.length ? <div className="activity-list">{activities.slice(0, 4).map((activity) => <div className="activity-row" key={activity.id}>
          <div className={`activity-icon ${activity.type === 'in' ? 'activity-in' : 'activity-out'}`}>{activity.type === 'in' ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}</div>
          <div className="activity-copy"><strong>{activity.item}</strong><span>{activity.note || (activity.type === 'in' ? 'Stok masuk' : 'Stok keluar')} · {activity.time}</span></div>
          <b className={activity.type === 'in' ? 'positive' : 'negative'}>{activity.type === 'in' ? '+' : '−'}{activity.quantity} {activity.unit}</b>
        </div>)}</div> : <EmptyState title="Belum ada aktivitas" detail="Aktivitas perubahan stok akan muncul di sini." />}
      </section>
    </div>
  
  </>;
}

function ItemsPage({ items, onView, onEdit, setPage, isDemo }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua kategori');
  const [status, setStatus] = useState('Semua status');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizeOption, setPageSizeOption] = useState('10');
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))];
  const filtered = items.filter((item) => {
    const matchesQuery = matchesItem(item, query);
    const matchesCategory = category === 'Semua kategori' || item.category === category;
    const matchesStatus = status === 'Semua status' || getStatus(item) === status;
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
  return <>
    <PageHeading eyebrow="INVENTARIS / SEMUA BARANG" title="Daftar Barang" subtitle="Kelola informasi, harga produk, dan jumlah stok yang tersedia." action={<button className="button button-primary" onClick={() => setPage('add')}><Plus size={16} />Tambah Barang</button>} />
    <div className="mini-stats"><div><span>Total item</span><strong>{items.length}</strong><small>Item terdaftar</small></div><div><span>Stok rendah</span><strong className="amber-text">{low}</strong><small>Perlu diperiksa</small></div><div><span>Stok habis</span><strong className="red-text">{out}</strong><small>Perlu pengadaan</small></div></div>
    <section className="panel inventory-panel">
      <div className="inventory-toolbar">
        <div className="field-search"><Search size={16} /><input value={query} onChange={(e) => { setQuery(e.target.value); setCurrentPage(1); }} placeholder="Cari nama atau kode barang..." /></div>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setCurrentPage(1); }} aria-label="Filter kategori"><option>Semua kategori</option>{categories.map((item) => <option key={item}>{item}</option>)}</select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setCurrentPage(1); }} aria-label="Filter status"><option>Semua status</option><option>Tersedia</option><option>Stok rendah</option><option>Habis</option></select>
        <button className="button button-quiet" onClick={() => { setQuery(''); setCategory('Semua kategori'); setStatus('Semua status'); setCurrentPage(1); }}><Filter size={15} />Reset</button>
      </div>
      <ItemTable items={visibleItems} onView={onView} onEdit={onEdit} />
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
  </>;
}

function ItemForm({ editingItem, onSave, onCancel, saving, onSuggest, categories }) {
  const editingCategoryId = editingItem?.category_id
    || categories.find((category) => category.name === editingItem?.category)?.id
    || '';
  const [form, setForm] = useState(editingItem
    ? { ...emptyForm, ...editingItem, category_id: String(editingCategoryId), stock: String(editingItem.stock), price: String(editingItem.price ?? 0), min_stock: String(editingItem.min_stock ?? 5) }
    : { ...emptyForm, category_id: '' });
  const [suggesting, setSuggesting] = useState(false);
  const [aiMessage, setAiMessage] = useState('');
  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  async function handleSuggest() {
    if (!form.name.trim()) { setAiMessage('Isi nama barang terlebih dahulu agar AI dapat memberi saran.'); return; }
    setSuggesting(true); setAiMessage('');
    try {
      const result = await onSuggest({ name: form.name, description: form.description });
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
    <PageHeading eyebrow="MANAJEMEN BARANG" title={editingItem ? 'Edit Informasi Barang' : 'Tambah Barang Baru'} subtitle="Lengkapi informasi utama agar barang mudah ditemukan dan dipantau." action={<button className="button button-outline" onClick={onCancel}><ArrowLeft size={15} />Kembali</button>} />
    <div className="form-layout">
      <form className="panel item-form" onSubmit={submit}>
        <div className="panel-heading form-panel-heading"><div><h2>Informasi barang</h2><p>Kolom bertanda * wajib diisi.</p></div><span className="required-note">* Wajib</span></div>
        <div className="form-grid">
          <label className="form-field"><span>Kode barang * (8 digit)</span><input required inputMode="numeric" maxLength={8} pattern="[0-9]{8}" value={form.code} onChange={(e) => change('code', e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="Contoh: 00001415" title="Kode barang harus terdiri dari 8 angka." /></label>
          <label className="form-field"><span>Nama barang *</span><input required value={form.name} onChange={(e) => change('name', e.target.value)} placeholder="Masukkan nama barang" /></label>
          <label className="form-field"><span>Kategori *</span><select required value={form.category_id} onChange={(e) => { const selected = categories.find((category) => String(category.id) === e.target.value); setForm((current) => ({ ...current, category_id: e.target.value, category: selected?.name || '' })); }}><option value="">Pilih kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label className="form-field"><span>Harga produk (Rp) *</span><input required type="number" min="0" step="1" value={form.price} onChange={(e) => change('price', e.target.value)} placeholder="Contoh: 15000" /><small className="field-hint">Harga disimpan dalam rupiah. Ubah kapan saja melalui menu edit barang.</small></label>
          <label className="form-field"><span>{editingItem ? 'Stok saat ini' : 'Stok awal *'}</span><input required type="number" min="0" step="1" value={form.stock} readOnly={Boolean(editingItem)} onChange={(e) => change('stock', e.target.value)} placeholder="Masukkan jumlah" /><small className="field-hint">{editingItem ? 'Gunakan menu Update Stok agar perubahan tercatat di riwayat.' : 'Jumlah stok awal saat barang didaftarkan.'}</small></label>
          <label className="form-field"><span>Satuan *</span><select required value={form.unit} onChange={(e) => change('unit', e.target.value)}><option value="pcs">pcs</option><option value="unit">unit</option><option value="roll">roll</option><option value="btg">btg</option><option value="meter">meter</option><option value="set">set</option><option value="dus">dus</option></select></label>
          <label className="form-field"><span>Batas stok minimum</span><input type="number" min="0" step="1" value={form.min_stock} onChange={(e) => change('min_stock', e.target.value)} placeholder="Contoh: 5" /></label>
          <label className="form-field"><span>Departemen (opsional)</span><select value={form.dept || ''} onChange={(e) => change('dept', e.target.value)}><option value="">Tidak ditentukan</option><option value="BB">BB</option><option value="BR">BR</option><option value="LP">LP</option><option value="AL">AL</option><option value="PKJ">PKJ</option></select></label>
          <label className="form-field"><span>Barcode (opsional)</span><input value={form.barcode || ''} onChange={(e) => change('barcode', e.target.value)} maxLength={30} placeholder="Masukkan barcode jika ada" /></label>
          <label className="form-field"><span>Lokasi penyimpanan</span><input value={form.location} onChange={(e) => change('location', e.target.value)} maxLength={50} placeholder="Contoh: Rak A-02" /></label>
          <label className="form-field form-field-wide"><span>Deskripsi barang</span><textarea rows="3" value={form.description} onChange={(e) => change('description', e.target.value)} placeholder="Tambahkan keterangan barang (opsional)" /></label>
        </div>
        <div className="form-actions"><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Menyimpan...' : <><Check size={16} />{editingItem ? 'Simpan Perubahan' : 'Simpan Barang'}</>}</button><button type="button" className="button button-outline" onClick={onCancel}>Batal</button></div>
      </form>
      <aside className="assist-column">
        <div className="ai-card"><div className="ai-tag"><Sparkles size={13} /> AI ASSIST</div><h3>Bantu lengkapi informasi barang</h3><p>AI dapat menyarankan kategori atau deskripsi berdasarkan nama barang. Hasilnya tetap perlu diperiksa sebelum disimpan.</p><button className="button button-light" onClick={handleSuggest} disabled={suggesting}><Sparkles size={15} />{suggesting ? 'Menyiapkan saran...' : 'Bantu dengan AI'}</button>{aiMessage && <div className="ai-feedback">{aiMessage}</div>}</div>
      </aside>
    </div>
  </>;
}

function StockPage({ items, onSave, saving, initialItemId, setPage }) {
  const [itemId, setItemId] = useState(initialItemId || items[0]?.id || '');
  const [type, setType] = useState('in');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (!items.some((item) => item.id === itemId)) setItemId(items[0]?.id || ''); }, [items, itemId]);
  const selected = items.find((item) => item.id === itemId);
  const amount = Number(quantity) || 0;
  const nextStock = selected ? (type === 'in' ? Number(selected.stock) + amount : Number(selected.stock) - amount) : 0;
  async function submit(event) {
    event.preventDefault();
    await onSave(itemId, type, amount, note);
  }
  return <>
    <PageHeading eyebrow="PENGELOLAAN PERSEDIAAN" title="Perbarui Stok" subtitle="Catat penambahan atau pengurangan agar perubahan persediaan mudah diperiksa." />
    {!items.length ? <section className="panel"><EmptyState title="Belum ada barang di inventaris" detail="Tambahkan barang terlebih dahulu sebelum melakukan pembaruan stok." action={<button className="button button-primary" onClick={() => setPage('add')}><Plus size={15} />Tambah Barang</button>} /></section> : <div className="stock-layout">
      <form className="panel stock-form" onSubmit={submit}>
        <div className="panel-heading"><div><h2>Perubahan stok</h2><p>Pilih barang dan masukkan jumlah perubahan.</p></div><RefreshCw size={18} className="heading-muted-icon" /></div>
        <label className="form-field"><span>Barang dipilih *</span><select required value={itemId} onChange={(e) => setItemId(e.target.value)}>{items.map((item) => <option key={item.id} value={item.id}>{item.code} — {item.name}</option>)}</select></label>
        {selected && <div className="selected-stock"><div className="product-initial">{selected.name.slice(0, 1).toUpperCase()}</div><div><strong>{selected.name}</strong><span>{selected.code} · {selected.category}</span></div><div className="selected-stock-value"><strong>{selected.stock}</strong><span>{selected.unit} saat ini</span></div></div>}
        <div className="form-field"><span>Jenis perubahan *</span><div className="stock-type-toggle"><button type="button" className={type === 'in' ? 'selected-in' : ''} onClick={() => setType('in')}><ArrowDownRight size={16} />Tambah stok</button><button type="button" className={type === 'out' ? 'selected-out' : ''} onClick={() => setType('out')}><ArrowUpRight size={16} />Kurangi stok</button></div></div>
        <div className="form-grid stock-fields"><label className="form-field"><span>Jumlah perubahan *</span><input type="number" min="1" step="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Contoh: 10" /></label><label className="form-field"><span>Catatan</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan perubahan" /></label></div>
        {type === 'out' && nextStock < 0 && quantity && <div className="inline-error"><AlertCircle size={15} />Jumlah pengurangan melebihi stok yang tersedia.</div>}
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={saving || !selected || amount <= 0 || nextStock < 0}>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</button><button className="button button-outline" type="button" onClick={() => { setQuantity(''); setNote(''); }}>Batal</button></div>
      </form>
      <aside className="panel preview-panel"><div className="panel-heading"><div><h2>Preview perubahan</h2><p>Periksa jumlah sebelum disimpan.</p></div><ClipboardList size={18} className="heading-muted-icon" /></div>
        <div className="preview-row"><span>Stok sebelumnya</span><strong>{selected ? `${selected.stock} ${selected.unit}` : '—'}</strong></div>
        <div className={`preview-row ${type === 'in' ? 'preview-positive' : 'preview-negative'}`}><span>{type === 'in' ? 'Penambahan' : 'Pengurangan'}</span><strong>{amount ? `${type === 'in' ? '+' : '−'}${amount} ${selected?.unit || ''}` : '—'}</strong></div>
        <div className="preview-total"><span>Stok terbaru</span><strong>{selected && amount ? `${Math.max(0, nextStock)} ${selected.unit}` : selected ? `${selected.stock} ${selected.unit}` : '—'}</strong></div>
        <div className="preview-hint"><CheckCircle2 size={15} />Stok akan diperbarui setelah perubahan disimpan.</div>
      </aside>
    </div>}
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


function ExcelSyncPage({ items, onImport, saving }) {
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [inputKey, setInputKey] = useState(0);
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

  async function handleFile(event) {
    const file = event.target.files?.[0];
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

  async function applyImport() {
    if (!preview?.rows?.length) return;
    const result = await onImport(preview.rows);
    if (result) {
      setPreview(null);
      setFileName('');
      setInputKey((value) => value + 1);
    }
  }

  return <>
    <PageHeading
      eyebrow="DATA & SINKRONISASI"
      title="Sinkronisasi Excel"
      subtitle="Pindahkan data inventaris antara website dan Microsoft Excel secara manual."
      action={<button className="button button-primary" onClick={() => exportInventoryExcel(items)} disabled={!items.length}><Download size={16} />Ekspor Excel</button>}
    />

    <div className="excel-overview">
      <section className="panel excel-card">
        <div className="excel-card-icon"><Download size={19} /></div>
        <span className="eyebrow">WEBSITE → EXCEL</span>
        <h2>Ekspor data website</h2>
        <p>Unduh seluruh produk yang tersimpan di website, termasuk harga, stok, kategori, dan kode barang ke format .xlsx.</p>
        <div className="excel-card-meta"><strong>{items.length}</strong><span>produk siap diekspor</span></div>
      </section>

      <section className="panel excel-card">
        <div className="excel-card-icon excel-card-icon-blue"><Upload size={19} /></div>
        <span className="eyebrow">EXCEL → WEBSITE</span>
        <h2>Impor perubahan Excel</h2>
        <p>Pilih file .xlsx atau .csv yang sudah diperbarui. Produk dicocokkan menggunakan kode barang.</p>
        <label className="excel-file-picker">
          <input key={inputKey} type="file" accept=".xlsx,.csv" onChange={handleFile} />
          <Upload size={15} />{parsing ? 'Membaca file...' : 'Pilih file Excel'}
        </label>
        {fileName && <div className="excel-file-name"><FileSpreadsheet size={14} /><span>{fileName}</span></div>}
        {error && <div className="excel-error"><AlertCircle size={14} />{error}</div>}
      </section>
    </div>

    {preview && <section className="panel excel-preview">
      <div className="panel-heading">
        <div><h2>Periksa data sebelum disinkronkan</h2><p>Sheet: {preview.sheetName} · {preview.rows.length} baris produk terdeteksi.</p></div>
        <span className="excel-ready"><CheckCircle2 size={14} />Siap diimpor</span>
      </div>
      {previewStats && <div className="excel-preview-summary">
        <div className="excel-preview-stat"><strong>{previewStats.created}</strong><span>Barang baru</span></div>
        <div className="excel-preview-stat"><strong>{previewStats.mainUpdated}</strong><span>Data utama berubah</span></div>
        <div className="excel-preview-stat"><strong>{previewStats.supportUpdated}</strong><span>Data pendukung berubah</span></div>
        <div className="excel-preview-stat"><strong>{previewStats.unchanged}</strong><span>Tidak berubah</span></div>
      </div>}
      {previewStats && previewStats.created === 0 && previewStats.mainUpdated === 0 && previewStats.supportUpdated === 0 && <div className="excel-no-change-note"><AlertCircle size={15} /><span>Semua data pada file Excel sama dengan data website. Jika ingin mengubah stok yang tampil, edit kolom qty_bersih atau qty, lalu simpan file Excel.</span></div>}
      {previewStats && previewStats.mainUpdated === 0 && previewStats.supportUpdated > 0 && <div className="excel-no-change-note"><AlertCircle size={15} /><span>Nama, kategori, harga, dan stok utama tidak berubah. Perubahan hanya ditemukan pada data pendukung, misalnya qty_asli (stok asli dari kasir). Untuk mengubah jumlah stok yang tampil di website, edit kolom qty_bersih atau qty.</span></div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>KODE</th><th>NAMA BARANG</th><th>KATEGORI</th><th>HARGA</th><th>STOK</th></tr></thead>
          <tbody>{preview.rows.slice(0, 8).map((row) => <tr key={row.kode_barang}>
            <td><span className="code-text">{row.kode_barang}</span></td>
            <td>{row.nama_barang}</td>
            <td className="muted-cell">{row.kategori}</td>
            <td><strong className="price-cell">{formatCurrency(row.harga)}</strong></td>
            <td><strong className="stock-number">{row.qty}</strong></td>
          </tr>)}</tbody>
        </table>
      </div>
      {preview.rows.length > 8 && <p className="excel-more-rows">Menampilkan 8 dari {preview.rows.length} baris. Semua baris akan diproses saat impor.</p>}
      <div className="excel-import-warning"><AlertCircle size={15} /><span>Barang dengan kode yang sama hanya diperbarui jika ada perubahan. Kode baru akan ditambahkan. Barang website yang tidak ada di file tidak akan dihapus. Perubahan stok dari Excel akan masuk ke riwayat sebagai penyesuaian stok.</span></div>
      <div className="form-actions">
        <button className="button button-primary" onClick={applyImport} disabled={saving || parsing}><Upload size={15} />{saving ? 'Menyinkronkan...' : `Terapkan ${preview.rows.length} baris ke website`}</button>
        <button className="button button-outline" onClick={() => { setPreview(null); setFileName(''); setInputKey((value) => value + 1); }} disabled={saving}>Batal</button>
      </div>
    </section>}

    <section className="panel excel-guide">
      <div className="panel-heading"><div><h2>Cara kerja sinkronisasi dua arah</h2><p>Sinkronisasi dilakukan manual agar perubahan data dapat diperiksa terlebih dahulu.</p></div><FileSpreadsheet size={18} className="heading-muted-icon" /></div>
      <div className="excel-guide-steps">
        <div><span>01</span><strong>Unduh dari website</strong><p>Tekan Ekspor Excel untuk mengambil data terbaru dari inventaris website.</p></div>
        <div><span>02</span><strong>Edit di Excel</strong><p>Ubah kolom harga, nama, atau stok. Untuk mengubah stok yang tampil di website, edit qty_bersih (dataset awal) atau qty (hasil ekspor website), bukan qty_asli.</p></div>
        <div><span>03</span><strong>Unggah kembali</strong><p>Pilih file .xlsx, periksa pratinjau, lalu tekan Terapkan untuk memperbarui website.</p></div>
      </div>
    </section>
  </>;
}

function ItemModal({ item, onClose, onEdit, onUpdateStock }) {
  if (!item) return null;
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="detail-modal">
    <div className="modal-header"><div><span className="eyebrow">DETAIL INVENTARIS</span><h2>Informasi Barang</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div>
    <div className="detail-product"><div className="product-initial large-initial">{item.name.slice(0, 1).toUpperCase()}</div><div><h3>{item.name}</h3><span>{item.code}</span><StatusBadge item={item} /></div></div>
    <div className="detail-grid"><div><span>Kategori</span><strong>{item.category || '—'}</strong></div><div><span>Harga produk</span><strong className="detail-price">{formatCurrency(item.price)}</strong></div><div><span>Jumlah stok</span><strong>{item.stock} {item.unit}</strong></div><div><span>Batas minimum</span><strong>{item.min_stock ?? 5} {item.unit}</strong></div><div><span>Lokasi</span><strong>{item.location || 'Belum diatur'}</strong></div><div className="detail-wide"><span>Deskripsi</span><strong>{item.description || 'Tidak ada deskripsi.'}</strong></div></div>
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

function InventoryApp({ user, onUserUpdated, onRequireRelogin, onLogout }) {
  const [items, setItems] = useState([]);
  const [activities, setActivities] = useState([]);
  const [categories, setCategories] = useState([]);
  const [page, setPage] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [viewingItem, setViewingItem] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockItemId, setStockItemId] = useState('');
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

  const pageTitle = useMemo(() => ({ dashboard: 'Dashboard', items: 'Daftar Barang', add: editingItem ? 'Edit Barang' : 'Tambah Barang', stock: 'Update Stok', receipt: 'Scan Faktur', search: 'Cari Barang', excel: 'Sinkronisasi Excel' }[page] || 'Dashboard'), [page, editingItem]);
  const alertCount = items.filter((item) => getStatus(item) !== 'Tersedia' || item.needs_stock_check).length;
  const showToast = (message, type = 'success') => setToast({ message, type });

  function startEdit(item) { setViewingItem(null); setEditingItem(item); setPage('add'); }

  async function saveItem(data) {
    setSaving(true);
    try {
      if (editingItem) await updateItem(editingItem.id, data);
      else await createItem(data);
      await refreshData();
      setEditingItem(null); setPage('items');
      showToast(editingItem ? 'Informasi barang berhasil diperbarui.' : 'Barang baru berhasil ditambahkan.');
    } catch (error) { showToast(error.message, 'error'); }
    finally { setSaving(false); }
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
  function updateStockFromModal(item) { setViewingItem(null); setStockItemId(item.id); setPage('stock'); }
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
      <Topbar title={pageTitle} items={items} setSearchQuery={setSearchQuery} onSearch={openSearch} onView={setViewingItem} setMobileOpen={setMobileOpen} alertCount={alertCount} onOpenAlerts={() => setPage('items')} user={user} onOpenProfile={() => setProfileOpen(true)} onLogout={() => setConfirmLogoutOpen(true)} />
      <div className="page-content">
        {isMockMode() && <div className="demo-banner"><span className="demo-dot" /><strong>MODE DEMO</strong><span>Data tersimpan di browser ini. Integrasi Laravel belum diaktifkan.</span></div>}
        {loadError && <div className="error-banner"><AlertCircle size={16} /><span>{loadError} Pastikan Laravel aktif dan alamat API sudah benar.</span><button onClick={refreshData}>Coba lagi</button></div>}
        {loading ? <div className="loading-state"><div className="spinner" /><span>Memuat data inventaris...</span></div> : <>
          {page === 'dashboard' && <Dashboard items={items} activities={activities} onView={setViewingItem} onEdit={startEdit} setPage={setPage} />}
          {page === 'items' && <ItemsPage items={items} onView={setViewingItem} onEdit={startEdit} setPage={setPage} isDemo={isMockMode()} />}
          {page === 'add' && <ItemForm key={editingItem?.id || 'new-item'} editingItem={editingItem} onSave={saveItem} onCancel={() => { setEditingItem(null); setPage('items'); }} saving={saving} onSuggest={runSuggestion} categories={categories} />}
          {page === 'stock' && <StockPage items={items} onSave={saveStock} saving={saving} initialItemId={stockItemId} setPage={setPage} />}
          {page === 'receipt' && <ReceiptScannerPage items={items} categories={categories} onRefreshInventory={refreshData} onDoneNavigate={() => setPage('items')} PageHeading={PageHeading} />}
          {page === 'search' && <SearchPage items={items} query={searchQuery} setQuery={setSearchQuery} onView={setViewingItem} onEdit={startEdit} setPage={setPage} />}
          {page === 'excel' && <ExcelSyncPage items={items} onImport={applyExcelImport} saving={saving} />}
        </>}
        
      </div>
    </main>
    <ItemModal item={viewingItem} onClose={() => setViewingItem(null)} onEdit={startEdit} onUpdateStock={updateStockFromModal} />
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

function LoginPage({ onLogin, notice = '' }) {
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
          <span>TOKO ISTANA JAYA</span>
          <span>INVENTORY MANAGEMENT</span>
        </div>
        <div className="login-story-copy">
          <span className="login-kicker">SISTEM OPERASIONAL TOKO</span>
          <h1>Inventaris toko <em>lebih terkendali.</em></h1>
        </div>
        <div className="login-story-foot">
         
          <span>SISTEM INVENTARIS INTERNAL</span>
        </div>
      </div>
      <div className="login-orb login-orb-one" />
      <div className="login-orb login-orb-two" />
      <div className="login-grid-pattern" />
    </section>

    <section className="login-panel">
      <div className="login-panel-inner">
        <div className="login-mobile-wordmark">
          <span>TOKO ISTANA JAYA</span>
          <span>INVENTORY MANAGEMENT</span>
        </div>
        <div className="login-heading">
          <div className="login-icon"><ShieldCheck size={22} /></div>
          <span className="login-eyebrow">AKSES PEMILIK TOKO</span>
          <h2>Selamat datang</h2>
         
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
        <div className="login-footer">© 2026 Istana Jaya Elektronik · Inventory Management</div>
      </div>
    </section>
  </main>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authNotice, setAuthNotice] = useState('');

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

  if (!user) return <LoginPage onLogin={handleLogin} notice={authNotice} />;
  return <InventoryApp user={user} onUserUpdated={setUser} onRequireRelogin={handleRequireRelogin} onLogout={handleLogout} />;
}
