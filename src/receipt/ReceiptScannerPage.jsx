import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { extractReceipt } from '../api';
import ReviewItems from './ReviewItems';
import { prepareFromDataUrl, prepareFromFile, rotateImage } from './imageUtils';

export default function ReceiptScannerPage({ items, categories, onRefreshInventory, onDoneNavigate, PageHeading, embedded = false }) {
  const [stage, setStage] = useState('capture');
  const [image, setImage] = useState(null);
  const [receiptText, setReceiptText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [extraction, setExtraction] = useState(null);
  const [result, setResult] = useState(null);

  const [showCamera, setShowCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  const galleryRef = useRef(null);
  const mobileRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!showCamera) return undefined;
    let cancelled = false;
    let stream = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (videoRef.current) videoRef.current.srcObject = stream;
      } catch {
        if (!cancelled) setCameraError('Kamera tidak bisa dibuka. Pastikan izin kamera sudah diberikan.');
      }
    })();
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((track) => track.stop());
    };
  }, [showCamera]);

  async function handleFile(file) {
    if (!file) return;
    setError('');
    try {
      setImage(await prepareFromFile(file));
    } catch (err) {
      setError(err.message);
    }
  }

  const capturePhoto = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    try {
      setImage(await prepareFromDataUrl(canvas.toDataURL('image/jpeg', 0.92)));
      setShowCamera(false);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  async function rotate() {
    if (!image) return;
    try {
      setImage(await rotateImage(image, 90));
    } catch (err) {
      setError(err.message);
    }
  }

  function resetAll() {
    setStage('capture');
    setImage(null);
    setReceiptText('');
    setExtraction(null);
    setResult(null);
    setError('');
  }

  async function analyze() {
    if (!image && !receiptText.trim()) {
      setError('Unggah foto faktur atau tempel teksnya terlebih dahulu.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await extractReceipt({
        image_base64: image?.base64 || null,
        mime: image?.mime || null,
        text: receiptText.trim(),
      });
      if (!data.items.length) {
        setError('Tidak ada baris barang yang terbaca. Coba foto lebih dekat dan tegak tanpa bayangan.');
        return;
      }
      setExtraction(data);
      setStage('review');
    } catch (err) {
      setError(err.message || 'Gagal membaca faktur dengan AI.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {!embedded && PageHeading && (
        <PageHeading
          eyebrow="AI VISION / KALKULASI STRUK"
          title="Scan Struk & Faktur ke Stok"
          subtitle="AI otomatis mendeteksi asal struk: jika dari toko maka stok berkurang (−OUT), jika dari supplier luar toko maka stok bertambah (+IN)."
        />
      )}

      {stage === 'capture' && (
        <div className="form-layout">
          <section className="panel receipt-capture-panel">
            <div className="panel-heading">
              <div>
                <h2>Ambil atau unggah foto faktur</h2>
                <p>Pastikan semua kolom terlihat jelas, tulisan tegak, dan tidak tertutup bayangan.</p>
              </div>
              <Camera size={18} className="heading-muted-icon" />
            </div>

            {!showCamera && !image && (
              <div className="receipt-upload-actions">
                <button type="button" className="button button-outline" onClick={() => galleryRef.current?.click()}>
                  <Upload size={16} />Pilih dari Galeri
                </button>
                <input
                  ref={galleryRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />

                {isMobile ? (
                  <>
                    <button type="button" className="button button-outline" onClick={() => mobileRef.current?.click()}>
                      <Camera size={16} />Foto Faktur
                    </button>
                    <input
                      ref={mobileRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      style={{ display: 'none' }}
                      onChange={(e) => handleFile(e.target.files?.[0])}
                    />
                  </>
                ) : (
                  <button type="button" className="button button-outline" onClick={() => { setCameraError(''); setShowCamera(true); }}>
                    <Camera size={16} />Buka Kamera
                  </button>
                )}
              </div>
            )}

            {showCamera && (
              <div className="receipt-camera-box">
                {cameraError ? (
                  <div className="inline-error"><AlertCircle size={15} />{cameraError}</div>
                ) : (
                  <video ref={videoRef} autoPlay playsInline muted />
                )}
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                <div className="form-actions">
                  {!cameraError && (
                    <button type="button" className="button button-primary" onClick={capturePhoto}>
                      <Camera size={15} />Ambil Foto
                    </button>
                  )}
                  <button type="button" className="button button-outline" onClick={() => { setShowCamera(false); setCameraError(''); }}>
                    Batal
                  </button>
                </div>
              </div>
            )}

            {image && !showCamera && (
              <div className="receipt-preview-box">
                <img src={image.dataUrl} alt="Preview faktur" />
                <div className="receipt-preview-actions">
                  <button type="button" className="button button-outline button-small" onClick={rotate}>
                    <RefreshCw size={14} />Putar 90°
                  </button>
                  <button type="button" className="button button-outline button-small" onClick={() => setImage(null)}>
                    Ganti Foto
                  </button>
                </div>
                <small className="field-hint">Putar foto hingga tulisan terbaca tegak agar hasil ekstraksi AI lebih akurat.</small>
              </div>
            )}

            {!showCamera && (
              <>
                <details className="receipt-text-fallback">
                  <summary>Atau tempel teks faktur secara manual</summary>
                  <textarea
                    rows="4"
                    value={receiptText}
                    onChange={(e) => setReceiptText(e.target.value)}
                    placeholder="Tempel teks faktur / daftar barang di sini…"
                  />
                </details>

                {error && <div className="inline-error"><AlertCircle size={15} />{error}</div>}

                <div className="form-actions">
                  <button type="button" className="button button-primary" disabled={loading} onClick={analyze}>
                    <Sparkles size={16} />{loading ? 'AI sedang membaca faktur…' : 'Baca Faktur dengan AI'}
                  </button>
                </div>
              </>
            )}
          </section>

          <aside className="assist-column">
            <div className="ai-card">
              <div className="ai-tag"><Sparkles size={13} /> GEMINI VISION</div>
              <h3>Kalkulasi otomatis IN / OUT</h3>
              <p>1. Struk <strong>dari dalam toko</strong> (penjualan) otomatis dikalkulasi sebagai <strong>barang keluar (−OUT)</strong>.<br />2. Struk <strong>dari luar toko</strong> (supplier) otomatis dikalkulasi sebagai <strong>barang masuk (+IN)</strong>.<br />3. Anda memeriksa kecocokan stok sebelum disimpan.</p>
            </div>
            <div className="helper-card">
              <strong>Privasi data toko terjaga</strong>
              <p>Data nama supplier & harga beli pada faktur tidak disimpan ke database toko—hanya penambahan stok dan kode barang baru yang dicatat.</p>
            </div>
          </aside>
        </div>
      )}

      {stage === 'review' && extraction && (
        <ReviewItems
          data={extraction}
          stock={items}
          categories={categories}
          image={image}
          onBack={() => setStage('capture')}
          onDone={async (saveResult) => {
            await onRefreshInventory();
            setResult(saveResult);
            setStage('done');
          }}
        />
      )}

      {stage === 'done' && result && (
        <section className="panel receipt-done-panel">
          <div className="receipt-notice receipt-notice-ok">
            <CheckCircle2 size={18} />
            <div>
              <strong>{result.direction === 'OUT' ? 'Stok keluar dari struk toko berhasil disimpan!' : 'Stok masuk dari luar toko berhasil disimpan!'}</strong>
              <div>
                {result.direction === 'OUT'
                  ? `${result.updated} barang dikurangi stoknya (total −${result.total_qty ?? 0} unit keluar).`
                  : `${result.updated} barang lama ditambah stoknya, ${result.created} barang baru ditambahkan ke inventaris (total +${result.total_qty ?? 0} unit masuk).`}
                {result.invoice_number ? ` (Faktur ${result.invoice_number})` : ''}
              </div>
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="button button-primary" onClick={resetAll}>
              Scan Faktur Lain
            </button>
            <button type="button" className="button button-outline" onClick={onDoneNavigate}>
              Lihat Daftar Barang
            </button>
          </div>
        </section>
      )}
    </>
  );
}
