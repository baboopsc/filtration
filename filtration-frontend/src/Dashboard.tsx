import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Droplets,
  Filter,
  Clock,
  Cpu,
  RefreshCw,
  ShieldAlert,
  Gauge,
  TrendingUp,
  Trash2,
} from 'lucide-react';

const API_BASE_URL = 'http://localhost:3000';

export interface SensorData {
  id: number;
  deviceId?: string;
  waterLevel: number;
  filterClogging: number;
  flowRate?: number | null;
  status?: 'NORMAL' | 'WARNING' | 'CRITICAL';
  isSystemHealthy: boolean;
  alertReason?: string;
  estimatedMinutesToCritical?: number | null;
  recordedAt: string;
}

type FilterMode = 'ALL' | 'CRITICAL' | 'WARNING';

const readFilterFromUrl = (): FilterMode => {
  if (typeof window === 'undefined') return 'ALL';
  const param = new URLSearchParams(window.location.search).get('filter');
  if (param === 'CRITICAL' || param === 'WARNING') return param;
  return 'ALL';
};

const formatTr = (value: number, decimals: number): string =>
  value.toFixed(decimals).replace('.', ',');

function Dashboard() {
  const [data, setData] = useState<SensorData[]>([]);
  const [failures, setFailures] = useState<SensorData[]>([]);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [isBackendConnected, setIsBackendConnected] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastDataTimestamp, setLastDataTimestamp] = useState<number | null>(null);
  const [secondsAgo, setSecondsAgo] = useState<number | null>(null);
  const [filterType, setFilterType] = useState<FilterMode>(readFilterFromUrl);
  const [isLoadingAllFailures, setIsLoadingAllFailures] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const clearBtnRef = useRef<HTMLButtonElement>(null);
  const cancelClearBtnRef = useRef<HTMLButtonElement>(null);

  const updateFilter = (next: FilterMode) => {
    setFilterType(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next === 'ALL') url.searchParams.delete('filter');
      else url.searchParams.set('filter', next);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const loadInitialData = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const [historyRes, failuresRes] = await Promise.all([
        axios.get<SensorData[]>(`${API_BASE_URL}/api/sensor?limit=20`),
        axios.get<SensorData[]>(`${API_BASE_URL}/api/sensor/failures?limit=50`),
      ]);

      setIsBackendConnected(true);
      setActionError(null);
      const sortedHistory = [...historyRes.data].reverse();
      setData(sortedHistory);
      setFailures(failuresRes.data);

      if (sortedHistory.length > 0) {
        const lastRecord = sortedHistory[sortedHistory.length - 1];
        const ts = new Date(lastRecord.recordedAt).getTime();
        setLastDataTimestamp(ts);
        setSecondsAgo(Math.max(0, Math.floor((Date.now() - ts) / 1000)));
      } else {
        setLastDataTimestamp(null);
        setSecondsAgo(null);
      }
    } catch (err) {
      console.error('Backend bağlantı hatası:', err);
      setIsBackendConnected(false);
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();

    const socket: Socket = io(API_BASE_URL, {
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });

    socket.on('connect', () => {
      setIsSocketConnected(true);
      setIsBackendConnected(true);
    });

    socket.on('disconnect', () => {
      setIsSocketConnected(false);
    });

    socket.on('yeniSensorVerisi', (yeniVeri: SensorData) => {
      setIsBackendConnected(true);
      setIsInitialLoading(false);
      setLastDataTimestamp(Date.now());
      setSecondsAgo(0);

      setData((prev) => {
        const next = [...prev, yeniVeri];
        return next.slice(-20);
      });

      const isCriticalOrWarning =
        yeniVeri.status === 'CRITICAL' ||
        yeniVeri.status === 'WARNING' ||
        !yeniVeri.isSystemHealthy;

      if (isCriticalOrWarning) {
        setFailures((prev) => [yeniVeri, ...prev.slice(0, 99)]);
      }
    });

    socket.on('verilerTemizlendi', () => {
      setData([]);
      setFailures([]);
      setLastDataTimestamp(null);
      setSecondsAgo(null);
    });

    return () => {
      socket.disconnect();
    };
  }, [loadInitialData]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (lastDataTimestamp) {
        const diff = Math.max(0, Math.floor((Date.now() - lastDataTimestamp) / 1000));
        setSecondsAgo(diff);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lastDataTimestamp]);

  useEffect(() => {
    if (confirmClear) {
      cancelClearBtnRef.current?.focus();
    }
  }, [confirmClear]);

  const cancelClearFlow = () => {
    setConfirmClear(false);
    setTimeout(() => clearBtnRef.current?.focus(), 0);
  };

  const formatSecondsAgo = (sec: number | null): string => {
    if (sec === null) return 'Veri bekleniyor';
    if (sec <= 1) return 'Şimdi';
    if (sec < 60) return `${sec} sn önce`;
    if (sec < 3600) return `${Math.floor(sec / 60)} dk önce`;
    return `${Math.floor(sec / 3600)} sa önce`;
  };

  const latest = data.length > 0 ? data[data.length - 1] : null;

  const currentStatus = useMemo(() => {
    if (!latest) return 'NORMAL';
    if (latest.status) return latest.status;
    if (!latest.isSystemHealthy) return 'CRITICAL';
    if (latest.filterClogging >= 50 || latest.waterLevel <= 30) return 'WARNING';
    return 'NORMAL';
  }, [latest]);

  const { filteredFailures, criticalCount, warningCount } = useMemo(() => {
    const crit = failures.filter((f) => f.status === 'CRITICAL' || !f.isSystemHealthy).length;
    const warn = failures.filter((f) => f.status === 'WARNING').length;
    const list =
      filterType === 'CRITICAL'
        ? failures.filter((f) => f.status === 'CRITICAL' || !f.isSystemHealthy)
        : filterType === 'WARNING'
        ? failures.filter((f) => f.status === 'WARNING')
        : failures;
    return { filteredFailures: list, criticalCount: crit, warningCount: warn };
  }, [failures, filterType]);

  const exportToCsv = (records: SensorData[], filenamePrefix: string) => {
    if (!records || records.length === 0) {
      return;
    }

    let csvContent =
      '\uFEFFTarih;Saat;Cihaz;Su Seviyesi (%);Filtre Tıkanıklığı (%);Debi (L/dk);Durum;Olay Açıklaması\n';

    records.forEach((row) => {
      const d = new Date(row.recordedAt);
      const dateStr = d.toLocaleDateString('tr-TR');
      const timeStr = d.toLocaleTimeString('tr-TR');
      const device = row.deviceId || 'sensor-01';
      const statusLabel =
        row.status === 'CRITICAL' || !row.isSystemHealthy
          ? 'Kritik Durum'
          : row.status === 'WARNING'
          ? 'Uyarı'
          : 'Normal';
      const reason = (row.alertReason || 'Belirtilmedi').replace(/;/g, ',');
      const flow = row.flowRate !== undefined && row.flowRate !== null ? row.flowRate : '-';

      csvContent += `="${dateStr}";="${timeStr}";"${device}";${row.waterLevel};${row.filterClogging};${flow};"${statusLabel}";"${reason}"\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadFullReport = async () => {
    try {
      setIsLoadingAllFailures(true);
      setActionError(null);
      const res = await axios.get<SensorData[]>(`${API_BASE_URL}/api/sensor/failures?limit=500`);
      exportToCsv(res.data, 'Filtrasyon_Ariza_Arsivi');
    } catch (err) {
      console.error('Arşiv indirilirken hata:', err);
      setActionError('Tam CSV raporu alınamadı. Sunucu bağlantısını kontrol edip tekrar deneyin.');
    } finally {
      setIsLoadingAllFailures(false);
    }
  };

  const handleDownloadCurrentView = () => {
    exportToCsv(filteredFailures, 'Filtrasyon_Goruntulenen_Olaylar');
  };

  const handleClearAllData = async () => {
    try {
      setIsClearing(true);
      setActionError(null);
      await axios.delete(`${API_BASE_URL}/api/sensor`);
      setData([]);
      setFailures([]);
      setLastDataTimestamp(null);
      setSecondsAgo(null);
      setConfirmClear(false);
    } catch (err) {
      console.error('Veriler temizlenirken hata:', err);
      setActionError('Kayıtlar temizlenemedi. Sunucu bağlantısını kontrol edip tekrar deneyin.');
      setConfirmClear(false);
    } finally {
      setIsClearing(false);
    }
  };

  const cloggingPct = latest ? Math.min(100, Math.max(0, Number(latest.filterClogging))) : 0;
  const waterPct = latest ? Math.min(100, Math.max(0, Number(latest.waterLevel))) : 0;
  const flowNumeric = !latest
    ? 0
    : latest.flowRate !== undefined && latest.flowRate !== null
    ? Number(latest.flowRate)
    : Math.max(0.2, 5.0 * (1 - latest.filterClogging / 100));

  const etaMinutes = latest?.estimatedMinutesToCritical;
  const etaDisplay =
    latest && latest.filterClogging >= 70
      ? 'Bakım gerekli'
      : etaMinutes !== null && etaMinutes !== undefined
      ? etaMinutes <= 0
        ? '<1 dk'
        : `~${formatTr(etaMinutes, 1)} dk`
      : 'Dengeli';
  const etaTone =
    latest && latest.filterClogging >= 70
      ? 'telemetry-value--bad'
      : etaMinutes !== null && etaMinutes !== undefined
      ? etaMinutes <= 1
        ? 'telemetry-value--bad'
        : etaMinutes <= 5
        ? 'telemetry-value--warn'
        : ''
      : '';

  return (
    <div className="console-shell">
      <a className="skip" href="#konsol-icerik">
        İçeriğe geç
      </a>

      <main className="console-container" id="konsol-icerik">
        <header className="console-header">
          <div className="console-title-group">
            <h1>Akıllı Su Filtrasyon ve Kestirimci Bakım Konsolu</h1>
            <p className="console-subtitle">
              ESP32 ve YF-S201 canlı telemetri akışı, 3 kademeli kural motoru ve tıkanma öngörüsü
            </p>
          </div>

          <div className="console-status-group">
            <span
              className={`status-chip ${isBackendConnected ? 'status-chip--ok' : 'status-chip--bad'}`}
              role="status"
            >
              <span
                className={`status-dot ${isBackendConnected ? 'status-dot--ok' : 'status-dot--bad'}`}
                aria-hidden="true"
              />
              <span>Sunucu: {isBackendConnected ? 'Çevrimiçi' : 'Bağlantı yok'}</span>
            </span>

            <span
              className={`status-chip ${isSocketConnected ? 'status-chip--ok' : 'status-chip--bad'}`}
              role="status"
            >
              <Activity size={14} aria-hidden="true" />
              <span>Yayın: {isSocketConnected ? 'Aktif' : 'Bekleniyor'}</span>
            </span>

            <span className="status-chip">
              <Clock size={14} aria-hidden="true" />
              <span className="measured">{formatSecondsAgo(secondsAgo)}</span>
            </span>

            <button
              type="button"
              onClick={loadInitialData}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              className="btn btn--icon"
              aria-label="Verileri ve bağlantıyı yenile"
              title="Verileri ve bağlantıyı yenile"
            >
              <RefreshCw size={15} aria-hidden="true" />
            </button>

            {confirmClear ? (
              <div
                className="confirm-bar"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') cancelClearFlow();
                }}
              >
                <button
                  type="button"
                  onClick={handleClearAllData}
                  disabled={isClearing}
                  aria-busy={isClearing}
                  className="btn btn--danger"
                >
                  {isClearing ? 'Siliniyor...' : 'Tümünü sil'}
                </button>
                <button
                  ref={cancelClearBtnRef}
                  type="button"
                  onClick={cancelClearFlow}
                  disabled={isClearing}
                  className="btn"
                >
                  İptal
                </button>
              </div>
            ) : (
              <button
                ref={clearBtnRef}
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={isClearing || (data.length === 0 && failures.length === 0)}
                className="btn btn--danger-outline"
                title="Tüm ölçüm ve arıza kayıtlarını kalıcı olarak temizle"
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Temizle</span>
              </button>
            )}
          </div>
        </header>

        {!isInitialLoading && !isBackendConnected && (
          <section className="console-banner console-banner--bad" role="alert">
            <div className="console-banner__body">
              <ShieldAlert
                size={20}
                className="console-banner__icon console-banner__icon--bad"
                aria-hidden="true"
              />
              <div className="console-banner__text">
                <h2>Sunucu bağlantısı kurulamadı</h2>
                <p>
                  Telemetri servisi (localhost:3000) yanıt vermiyor. Arka uç servisini başlatıp yeniden deneyin.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn"
              onClick={loadInitialData}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
            >
              {isRefreshing ? 'Deneniyor...' : 'Yeniden bağlan'}
            </button>
          </section>
        )}

        {actionError && (
          <section className="console-banner console-banner--bad" role="alert">
            <div className="console-banner__body">
              <AlertTriangle
                size={20}
                className="console-banner__icon console-banner__icon--bad"
                aria-hidden="true"
              />
              <div className="console-banner__text">
                <h2>İşlem tamamlanamadı</h2>
                <p>{actionError}</p>
              </div>
            </div>
            <button type="button" className="btn" onClick={() => setActionError(null)}>
              Kapat
            </button>
          </section>
        )}

        <section className="telemetry-strip" aria-label="Anlık sistem metrikleri">
          {isInitialLoading ? (
            Array.from({ length: 5 }).map((_, idx) => (
              <div className="telemetry-cell" key={idx} aria-busy="true">
                <div className="skeleton-line skeleton-line--short" />
                <div className="skeleton-line" />
                <div className="telemetry-spacer" />
                <div className="skeleton-line skeleton-line--short" />
              </div>
            ))
          ) : (
            <>
              <div className="telemetry-cell">
                <div className="telemetry-head">
                  <span>Sistem durumu</span>
                  {currentStatus === 'CRITICAL' ? (
                    <ShieldAlert size={16} aria-hidden="true" />
                  ) : currentStatus === 'WARNING' ? (
                    <AlertTriangle size={16} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={16} aria-hidden="true" />
                  )}
                </div>
                <div className="telemetry-value-row">
                  <span
                    className={`telemetry-value--state ${
                      currentStatus === 'CRITICAL'
                        ? 'telemetry-value--bad'
                        : currentStatus === 'WARNING'
                        ? 'telemetry-value--warn'
                        : 'telemetry-value--ok'
                    }`}
                  >
                    {currentStatus === 'CRITICAL'
                      ? 'Kritik durum'
                      : currentStatus === 'WARNING'
                      ? 'Dikkat ve uyarı'
                      : 'Normal çalışma'}
                  </span>
                </div>
                <div className="telemetry-spacer" aria-hidden="true" />
                <p className="telemetry-sub">
                  {currentStatus === 'CRITICAL'
                    ? 'Acil bakım veya tekstil filtre değişimi gerekiyor.'
                    : currentStatus === 'WARNING'
                    ? 'Eşik yaklaşımı tespit edildi, filtre izlenmeli.'
                    : 'Tüm akış ve rezerv parametreleri güvenli aralıkta.'}
                </p>
              </div>

              <div className="telemetry-cell">
                <div className="telemetry-head">
                  <span>Filtre tıkanıklığı</span>
                  <Filter size={16} aria-hidden="true" />
                </div>
                <div className="telemetry-value-row">
                  <span className="telemetry-value measured">
                    %{latest ? formatTr(Number(latest.filterClogging), 1) : '0,0'}
                  </span>
                  <span className="telemetry-unit measured">Eşik %70</span>
                </div>
                <div className="gauge-track" aria-hidden="true">
                  <div
                    className={`gauge-fill ${
                      cloggingPct >= 70
                        ? 'gauge-fill--bad'
                        : cloggingPct >= 50
                        ? 'gauge-fill--warn'
                        : 'gauge-fill--ok'
                    }`}
                    style={{ transform: `scaleX(${cloggingPct / 100})` }}
                  />
                </div>
                <p className="telemetry-sub">
                  1/2 inç PVC rakor:{' '}
                  {cloggingPct >= 70
                    ? 'kritik kek tabakası oluşumu'
                    : cloggingPct >= 50
                    ? 'gözenek tıkanması artıyor'
                    : 'geçirgenlik optimum düzeyde'}
                </p>
              </div>

              <div className="telemetry-cell">
                <div className="telemetry-head">
                  <span>Su seviyesi</span>
                  <Droplets size={16} aria-hidden="true" />
                </div>
                <div className="telemetry-value-row">
                  <span className="telemetry-value measured">
                    %{latest ? formatTr(Number(latest.waterLevel), 1) : '0,0'}
                  </span>
                  <span className="telemetry-unit measured">Kritik %20</span>
                </div>
                <div className="gauge-track" aria-hidden="true">
                  <div
                    className={`gauge-fill ${
                      waterPct <= 20
                        ? 'gauge-fill--bad'
                        : waterPct <= 30
                        ? 'gauge-fill--warn'
                        : 'gauge-fill--accent'
                    }`}
                    style={{ transform: `scaleX(${waterPct / 100})` }}
                  />
                </div>
                <p className="telemetry-sub">
                  5,0 L bidon kalan hacim:{' '}
                  <span className="measured">
                    ~{formatTr(((latest ? Number(latest.waterLevel) : 0) / 100) * 5.0, 2)} L
                  </span>
                </p>
              </div>

              <div className="telemetry-cell">
                <div className="telemetry-head">
                  <span>Su akış debisi</span>
                  <Gauge size={16} aria-hidden="true" />
                </div>
                <div className="telemetry-value-row">
                  <span className="telemetry-value measured">{formatTr(flowNumeric, 2)}</span>
                  <span className="telemetry-unit measured">L/dk</span>
                </div>
                <div className="telemetry-spacer" aria-hidden="true" />
                <p className="telemetry-sub">
                  YF-S201 (1/2 inç) sensör, nominal <span className="measured">5,00 L/dk</span>
                </p>
              </div>

              <div className="telemetry-cell">
                <div className="telemetry-head">
                  <span>Kestirimci bakım</span>
                  <TrendingUp size={16} aria-hidden="true" />
                </div>
                <div className="telemetry-value-row">
                  <span className={`telemetry-value measured ${etaTone}`}>{etaDisplay}</span>
                </div>
                <div className="telemetry-spacer" aria-hidden="true" />
                <p className="telemetry-sub">
                  {latest && latest.filterClogging >= 70
                    ? 'Filtre %70 sınırını aştı, müdahale gerekiyor.'
                    : etaMinutes !== null && etaMinutes !== undefined
                    ? 'Son 5 ölçüm ivmesiyle %70 eşiğine tahmini süre.'
                    : 'Son ölçümlerde kritik tıkanma ivmesi saptanmadı.'}
                </p>
              </div>
            </>
          )}
        </section>

        {latest && (currentStatus === 'CRITICAL' || currentStatus === 'WARNING') && (
          <section
            className={`console-banner ${
              currentStatus === 'CRITICAL' ? 'console-banner--bad' : 'console-banner--warn'
            }`}
            role="alert"
          >
            <div className="console-banner__body">
              {currentStatus === 'CRITICAL' ? (
                <ShieldAlert
                  size={20}
                  className="console-banner__icon console-banner__icon--bad"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  size={20}
                  className="console-banner__icon console-banner__icon--warn"
                  aria-hidden="true"
                />
              )}
              <div className="console-banner__text">
                <h2>
                  {currentStatus === 'CRITICAL'
                    ? 'Kritik sistem uyarısı: işlemsel müdahale gerekli'
                    : 'Dikkat uyarısı: parametre eşik yaklaşımı'}
                </h2>
                <p>
                  {latest.alertReason ||
                    (currentStatus === 'CRITICAL'
                      ? 'Filtre tıkanıklığı veya su seviyesi güvenli sınır dışına çıktı.'
                      : 'Filtre tıkanıklığı artış eğiliminde.')}
                </p>
              </div>
            </div>
          </section>
        )}

        <section className="console-panel" aria-labelledby="grafik-baslik">
          <div className="panel-header">
            <div className="panel-title-group">
              <h2 id="grafik-baslik">Canlı telemetri grafiği</h2>
              <p className="panel-subtitle">
                Son 20 ölçümün su seviyesi ve filtre tıkanıklığı eğrisi
              </p>
            </div>
            <code className="device-tag measured">
              <Cpu size={14} aria-hidden="true" />
              <span>{latest?.deviceId ? latest.deviceId.toLowerCase() : 'cihaz bekleniyor'}</span>
            </code>
          </div>

          {isInitialLoading ? (
            <div className="skeleton-chart" aria-busy="true" />
          ) : data.length === 0 ? (
            <div className="empty-panel">
              <h3>Henüz sensör ölçümü alınmadı</h3>
              <p>
                ESP32 sensörü veya simülatör veri gönderdiğinde su seviyesi ve tıkanıklık eğrisi burada anlık çizilir.
              </p>
            </div>
          ) : (
            <div className="chart-canvas-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 18, right: 28, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-rule)" />
                  <XAxis
                    dataKey="recordedAt"
                    minTickGap={48}
                    interval="preserveStartEnd"
                    tickFormatter={(val) => {
                      try {
                        return new Date(val).toLocaleTimeString('tr-TR');
                      } catch {
                        return String(val ?? '');
                      }
                    }}
                    stroke="var(--color-muted)"
                    tick={{ fontSize: 11, fill: 'var(--color-muted)', fontFamily: 'var(--font-outlier)' }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    width={42}
                    tickFormatter={(val) => `%${val}`}
                    stroke="var(--color-muted)"
                    tick={{ fontSize: 11, fill: 'var(--color-muted)', fontFamily: 'var(--font-outlier)' }}
                  />
                  <Tooltip
                    labelFormatter={(label) => {
                      try {
                        return new Date(String(label)).toLocaleString('tr-TR');
                      } catch {
                        return String(label ?? '');
                      }
                    }}
                    formatter={(value, name) => [`%${formatTr(Number(value), 1)}`, String(name)]}
                    contentStyle={{
                      backgroundColor: 'var(--color-paper-3)',
                      border: '1px solid var(--color-rule-2)',
                      borderRadius: 'var(--radius-card)',
                      color: 'var(--color-ink)',
                      fontSize: '0.875rem',
                    }}
                    itemStyle={{ color: 'var(--color-ink)' }}
                    labelStyle={{ color: 'var(--color-muted)' }}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    wrapperStyle={{ paddingBottom: '8px', fontSize: '0.875rem', color: 'var(--color-ink-2)' }}
                  />

                  <ReferenceLine
                    y={70}
                    label={{
                      value: 'Kritik tıkanıklık (%70)',
                      fill: 'var(--color-bad)',
                      fontSize: 11,
                      position: 'insideBottomRight',
                      dy: -14,
                    }}
                    stroke="var(--color-bad)"
                    strokeDasharray="4 4"
                  />
                  <ReferenceLine
                    y={20}
                    label={{
                      value: 'Kritik su eşiği (%20)',
                      fill: 'var(--color-accent)',
                      fontSize: 11,
                      position: 'insideTopRight',
                      dy: 10,
                    }}
                    stroke="var(--color-accent)"
                    strokeDasharray="4 4"
                  />

                  <Line
                    type="monotone"
                    dataKey="waterLevel"
                    name="Su seviyesi (%)"
                    stroke="var(--color-accent)"
                    strokeWidth={2.25}
                    dot={{ r: 3, fill: 'var(--color-accent)' }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="filterClogging"
                    name="Filtre tıkanıklığı (%)"
                    stroke="var(--color-bad)"
                    strokeWidth={2.25}
                    dot={{ r: 3, fill: 'var(--color-bad)' }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="console-panel" aria-labelledby="olaylar-baslik">
          <div className="panel-header">
            <div className="panel-title-group">
              <h2 id="olaylar-baslik">Geçmiş arıza ve olay kayıtları</h2>
              <p className="panel-subtitle">
                Kritik eşik aşımları, uyarılar ve filtre müdahale logları
              </p>
            </div>

            <div className="panel-actions">
              <div className="filter-group" role="group" aria-label="Olay türü filtresi">
                <button
                  type="button"
                  aria-pressed={filterType === 'ALL'}
                  className={`btn-filter ${filterType === 'ALL' ? 'is-active' : ''}`}
                  onClick={() => updateFilter('ALL')}
                >
                  Tümü ({failures.length})
                </button>
                <button
                  type="button"
                  aria-pressed={filterType === 'CRITICAL'}
                  className={`btn-filter ${filterType === 'CRITICAL' ? 'is-active' : ''}`}
                  onClick={() => updateFilter('CRITICAL')}
                >
                  Kritik ({criticalCount})
                </button>
                <button
                  type="button"
                  aria-pressed={filterType === 'WARNING'}
                  className={`btn-filter ${filterType === 'WARNING' ? 'is-active' : ''}`}
                  onClick={() => updateFilter('WARNING')}
                >
                  Uyarı ({warningCount})
                </button>
              </div>

              <button
                type="button"
                onClick={handleDownloadCurrentView}
                disabled={filteredFailures.length === 0}
                className="btn"
                title="Yalnızca şu an görüntülenen kayıtları CSV olarak indirir"
              >
                <Download size={14} aria-hidden="true" />
                <span>Görüntülenenleri indir</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadFullReport}
                disabled={isLoadingAllFailures || failures.length === 0}
                aria-busy={isLoadingAllFailures}
                className="btn btn--cool"
                title="Veritabanındaki tüm arıza geçmişini CSV olarak indirir"
              >
                <Download size={14} aria-hidden="true" />
                <span>{isLoadingAllFailures ? 'Hazırlanıyor...' : 'Tüm raporu indir (CSV)'}</span>
              </button>
            </div>
          </div>

          {isInitialLoading ? (
            <div className="skeleton-table" aria-busy="true" />
          ) : filteredFailures.length === 0 ? (
            <div className="empty-panel">
              <CheckCircle2 size={24} aria-hidden="true" />
              <h3>Kaydedilmiş arıza bulunmuyor</h3>
              <p>Seçili filtreye uygun kritik durum veya sistem uyarısı kaydı yoktur.</p>
              {filterType !== 'ALL' && failures.length > 0 && (
                <button type="button" className="btn" onClick={() => updateFilter('ALL')}>
                  Tüm kayıtları göster
                </button>
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="events-table">
                <thead>
                  <tr>
                    <th>Tarih</th>
                    <th>Saat</th>
                    <th>Cihaz</th>
                    <th>Su seviyesi</th>
                    <th>Filtre tıkanıklığı</th>
                    <th>Akış debisi</th>
                    <th>Durum</th>
                    <th>Olay gerekçesi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFailures.map((item) => {
                    const dateObj = new Date(item.recordedAt);
                    const isCrit = item.status === 'CRITICAL' || !item.isSystemHealthy;
                    const waterVal = Number(item.waterLevel);
                    const waterClass =
                      waterVal <= 20 ? 'cell-bad' : waterVal <= 30 ? 'cell-warn' : 'cell-water';
                    const flowDisplay =
                      item.flowRate !== undefined && item.flowRate !== null
                        ? `${formatTr(Number(item.flowRate), 2)} L/dk`
                        : '-';

                    return (
                      <tr key={item.id}>
                        <td data-label="Tarih" className="measured">
                          {dateObj.toLocaleDateString('tr-TR')}
                        </td>
                        <td data-label="Saat" className="measured">
                          {dateObj.toLocaleTimeString('tr-TR')}
                        </td>
                        <td data-label="Cihaz" className="measured">
                          {(item.deviceId || 'sensor-01').toLowerCase()}
                        </td>
                        <td data-label="Su seviyesi" className={`measured ${waterClass}`}>
                          %{formatTr(waterVal, 1)}
                        </td>
                        <td
                          data-label="Filtre tıkanıklığı"
                          className={`measured ${isCrit ? 'cell-bad' : 'cell-warn'}`}
                        >
                          %{formatTr(Number(item.filterClogging), 1)}
                        </td>
                        <td data-label="Akış debisi" className="measured">
                          {flowDisplay}
                        </td>
                        <td data-label="Durum">
                          <span
                            className={`severity-chip ${
                              isCrit ? 'severity-chip--bad' : 'severity-chip--warn'
                            }`}
                          >
                            {isCrit ? 'Kritik' : 'Uyarı'}
                          </span>
                        </td>
                        <td data-label="Olay gerekçesi">
                          {item.alertReason || 'Eşik değeri aşıldı'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="console-footer">
          <span>Akıllı Su Filtrasyon ve Kestirimci Bakım Sistemi</span>
          <span>
            Bilgisayar Müh.: Muzaffer Sarıarslan, Yusuf Kuzey, Ali Muhsin | Tekstil Müh.: Ceylin
            Değirmenci, Ecenaz Küçükkaya, Sena Kılınç
          </span>
        </footer>
      </main>
    </div>
  );
}

export default Dashboard;
