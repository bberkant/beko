import { useState, useEffect, useMemo } from 'react';
import { 
  Search, 
  RefreshCw, 
  Eye, 
  FileText, 
  Download, 
  ChevronLeft, 
  ChevronRight, 
  ChevronsLeft, 
  ChevronsRight, 
  Database, 
  CheckCircle2, 
  HardDrive,
  Calendar,
  X,
  Printer,
  ExternalLink
} from 'lucide-react';
import { useToast } from '../../lib/toast';
import { Modal } from '../../components/ui/Modal';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { 
  getLocalCache, 
  setLocalCache, 
  getSupabaseCache, 
  saveSupabaseCache 
} from './efaturaCache';
import { StandardElectronicInvoice } from './components/StandardElectronicInvoice';
import { 
  downloadInvoiceXml, 
  downloadInvoiceHtml, 
  downloadInvoicePdf, 
  generateInvoicePdfBlob 
} from './utils/invoiceDocumentHelpers';

export interface VegaEfatura {
  id: number;
  invoiceNo: string;
  date: string;
  cariCode: number | string;
  cariName: string;
  vkn?: string;
  matrah: number;
  kdv: number;
  amount: number;
  direction: 'gelen' | 'giden';
  type?: string;
  status?: string;
  profile?: string;
  ettn?: string;
  notes?: string;
  city?: string;
  taxOffice?: string;
  items?: VegaEfaturaDetay[];
  isUsed?: boolean;
  usedAt?: string;
  usedBy?: string;
}

export interface VegaEfaturaDetay {
  id: number;
  productCode?: string;
  productName: string;
  quantity?: string | number;
  unitName?: string;
  unitPrice?: number;
  lineTutar: number;
  kdvTutar: number;
  discount?: number;
  tevkifatTutar?: number;
  otv?: number;
  oiv?: number;
}

export type VegaEfaturaDetail = VegaEfaturaDetay;

const TUNNEL_URL = 'https://vega-api.amasyaetas.com';
const DARS_BACKEND_URL = 'https://amasyaetas.com/dars';

const GUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Helper for resilient Turkish search (e.g. handles 'evülce' typo, case-insensitivity, and accents)
function normalizeSearch(str: string): string {
  if (!str) return '';
  return str
    .toLocaleLowerCase('tr-TR')
    .replace(/evülce/g, 'evlüce')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

// E-Faturalar modülü kuralı: Yalnızca resmi GİB e-Fatura / e-Arşiv belgeleri dahil edilir.
// Vega ERP dahili ambar/depo stok çıkış fişleri (A000..., H..., STK..., IRS...) kesinlikle fatura değildir.
export function isElectronicInvoice(invoice: { invoiceNo?: string }): boolean {
  const no = (invoice.invoiceNo || '').trim().toUpperCase();
  if (!no) return false;
  // Resmi 16 haneli GİB fatura numarası formatı (Örn: ETS2026000005595, ATK2026000000287, MAR2026000000526, MAE2026000000746, HKN2026000000295)
  if (/^[A-Z0-9]{3}20[0-9]{2}[0-9]{9}$/.test(no)) {
    if (no.startsWith('IRS') || no.startsWith('STK')) return false;
    return true;
  }
  if (no.startsWith('A0') || no.startsWith('H0') || no.startsWith('STK') || no.startsWith('IRS')) {
    return false;
  }
  return (
    no.startsWith('ETS') ||
    no.startsWith('EAR') ||
    no.startsWith('EAS') ||
    no.startsWith('ATK') ||
    no.startsWith('EVF') ||
    no.startsWith('EIS') ||
    no.startsWith('EİS') ||
    no.startsWith('MAR') ||
    no.startsWith('MAE') ||
    no.startsWith('ETM')
  );
}

function getInvoicePdfUrl(company: string, invoice: VegaEfatura): string {
  const invoiceNo = (invoice.invoiceNo || '').trim();
  // Yalnızca geçerli 36 karakterlik GUID olan ETTN kodlarını entegratöre gönder
  const rawUuid = invoice.ettn || '';
  const uuid = GUID_REGEX.test(rawUuid) ? rawUuid : '';
  const isOutgoing = invoice.direction === 'giden' || invoiceNo.startsWith('ETS') || invoiceNo.startsWith('EAR') || invoiceNo.startsWith('EAS') || invoiceNo.startsWith('ATK') || invoiceNo.startsWith('MAR') || invoiceNo.startsWith('MAE');
  const direction = isOutgoing ? 'giden' : (invoice.direction || 'gelen');
  const date = invoice.date ? String(invoice.date).slice(0, 10) : '';
  const docKind = (invoice as any).docKind || (String(invoice.type || '').toLowerCase().includes('arşiv') ? 'earsiv' : '');
  return `${DARS_BACKEND_URL}/?action=get_invoice_pdf&company=${encodeURIComponent(company)}&invoice_no=${encodeURIComponent(invoiceNo)}&uuid=${encodeURIComponent(uuid)}&direction=${encodeURIComponent(direction)}&date=${encodeURIComponent(date)}&doc_kind=${encodeURIComponent(docKind)}`;
}



const COOLDOWN_DURATION_SECONDS = 15; // 15 saniye cooldown

function getStoredCooldownRemaining(company: string): number {
  try {
    const raw = localStorage.getItem(`dars_efatura_cooldown_${company}`);
    if (!raw) return 0;
    const expiresAt = parseInt(raw, 10);
    const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    return remaining;
  } catch {
    return 0;
  }
}

function setStoredCooldown(company: string, seconds = COOLDOWN_DURATION_SECONDS) {
  try {
    const expiresAt = Date.now() + seconds * 1000;
    localStorage.setItem(`dars_efatura_cooldown_${company}`, expiresAt.toString());
  } catch {}
}

interface VegaArctosEfaturaPageProps {
  company?: 'etik' | 'marif';
}

export function VegaArctosEfaturaPage({ company = 'etik' }: VegaArctosEfaturaPageProps) {
  const { notify } = useToast();
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<VegaEfatura[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState<'gelen' | 'giden'>('giden');
  const [gidenBoxFilter, setGidenBoxFilter] = useState<'all' | 'outbox' | 'sent'>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [cariVknMap, setCariVknMap] = useState<Map<string, string>>(new Map());
  const [cariNameVknMap, setCariNameVknMap] = useState<Map<string, string>>(new Map());
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [cacheSource, setCacheSource] = useState<'Önbellek' | 'Supabase' | 'Canlı' | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => getStoredCooldownRemaining(company));

  // Kullanıldı (Used) Durumu State'leri
  const [usedInvoiceMap, setUsedInvoiceMap] = useState<Map<string, { isUsed: boolean; usedAt?: string; usedBy?: string }>>(() => {
    try {
      const raw = localStorage.getItem(`dars_efatura_used_${company}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Map(parsed);
      }
    } catch {}
    return new Map();
  });
  const [usedFilter, setUsedFilter] = useState<'all' | 'used' | 'unused'>('all');
  const [togglingInvoiceNo, setTogglingInvoiceNo] = useState<string | null>(null);

  // Update cooldown when company tab switches
  useEffect(() => {
    setCooldownSeconds(getStoredCooldownRemaining(company));
  }, [company]);
  
  // Pagination States (50 per page)
  const [currentPage, setCurrentPage] = useState(1);
  const [jumpPage, setJumpPage] = useState('');
  const pageSize = 50;

  // Detail Modal States & Tabs
  const [selectedInvoice, setSelectedInvoice] = useState<VegaEfatura | null>(null);
  const [details, setDetails] = useState<VegaEfaturaDetay[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [modalTab, setModalTab] = useState<'pdf' | 'table'>('pdf');
  const [viewerMode, setViewerMode] = useState<'pdf' | 'html' | 'standard'>('standard');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isPdfGenerating, setIsPdfGenerating] = useState(false);

  // Load VKN/TCKN mapping from vega_cariler (code -> tax_no & normalized name -> tax_no)
  useEffect(() => {
    const loadCariVkn = async () => {
      try {
        const { data, error } = await supabase
          .from('vega_cariler')
          .select('code, name, tax_no')
          .not('tax_no', 'is', null)
          .limit(100000);
        if (!error && data) {
          const codeMap = new Map<string, string>();
          const nameMap = new Map<string, string>();
          data.forEach((c: any) => {
            const taxNo = String(c.tax_no || '').trim();
            if (!taxNo) return;
            if (c.code) {
              codeMap.set(String(c.code).trim(), taxNo);
            }
            if (c.name) {
              const normName = normalizeSearch(String(c.name));
              if (normName) nameMap.set(normName, taxNo);
            }
          });
          setCariVknMap(codeMap);
          setCariNameVknMap(nameMap);
        }
      } catch (err) {
        console.warn('Cari VKN map load error:', err);
      }
    };
    void loadCariVkn();
  }, []);

  // Search debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(localSearch);
    }, 200);
    return () => clearTimeout(timer);
  }, [localSearch]);

  // Reset pagination on search, date filter, tab, company or usedFilter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, startDate, endDate, activeTab, company, usedFilter]);

  // Load marked 'Kullanıldı' invoices from Supabase / MySQL
  const loadUsedInvoices = async () => {
    try {
      const { data, error } = await supabase
        .from('efatura_kullanildi')
        .select('invoice_no, is_used, used_at, used_by')
        .eq('company', company);
      if (!error && Array.isArray(data)) {
        const map = new Map<string, { isUsed: boolean; usedAt?: string; usedBy?: string }>();
        data.forEach((r: any) => {
          const isUsed = r.is_used === true || r.is_used === 1 || r.is_used === '1';
          if (isUsed) {
            map.set(r.invoice_no, { isUsed: true, usedAt: r.used_at, usedBy: r.used_by });
          }
        });
        setUsedInvoiceMap(map);
        try {
          localStorage.setItem(`dars_efatura_used_${company}`, JSON.stringify(Array.from(map.entries())));
        } catch {}
      }
    } catch (err) {
      console.warn('Kullanıldı kayıtları yüklenirken hata:', err);
    }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`dars_efatura_used_${company}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setUsedInvoiceMap(new Map(parsed));
      }
    } catch {}
    void loadUsedInvoices();
  }, [company]);

  // Toggle 'Kullanıldı' status for an invoice
  const toggleInvoiceUsed = async (inv: VegaEfatura) => {
    const invNo = (inv.invoiceNo || '').trim();
    if (!invNo) return;
    const currentlyUsed = usedInvoiceMap.has(invNo);
    const nextUsed = !currentlyUsed;

    // Optimistic UI update
    const nextMap = new Map(usedInvoiceMap);
    if (nextUsed) {
      nextMap.set(invNo, {
        isUsed: true,
        usedAt: new Date().toISOString(),
        usedBy: user?.name || user?.email || 'Kullanıcı'
      });
    } else {
      nextMap.delete(invNo);
    }
    setUsedInvoiceMap(nextMap);
    try {
      localStorage.setItem(`dars_efatura_used_${company}`, JSON.stringify(Array.from(nextMap.entries())));
    } catch {}

    setTogglingInvoiceNo(invNo);

    try {
      if (nextUsed) {
        const genId = typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : 'used_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

        const { error } = await supabase
          .from('efatura_kullanildi')
          .upsert({
            id: genId,
            company,
            invoice_no: invNo,
            direction: inv.direction || 'giden',
            is_used: 1,
            used_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            used_by: user?.name || user?.email || 'Kullanıcı'
          });
        if (error) throw error;
        notify(`${invNo} nolu fatura 'Kullanıldı' olarak işaretlendi.`, 'success');
      } else {
        const { error } = await supabase
          .from('efatura_kullanildi')
          .delete()
          .eq('company', company)
          .eq('invoice_no', invNo);
        if (error) throw error;
        notify(`${invNo} nolu faturanın kullanıldı işareti kaldırıldı.`, 'info');
      }
    } catch (err) {
      console.error('Kullanıldı durumu kaydedilemedi:', err);
      // Revert optimistic update
      const revertedMap = new Map(usedInvoiceMap);
      setUsedInvoiceMap(revertedMap);
      try {
        localStorage.setItem(`dars_efatura_used_${company}`, JSON.stringify(Array.from(revertedMap.entries())));
      } catch {}
      notify('Kullanıldı durumu kaydedilemedi. Lütfen tekrar deneyin.', 'error');
    } finally {
      setTogglingInvoiceNo(null);
    }
  };


  // Cooldown countdown timer (peş peşe istekleri engellemek için)
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Live fetch from Vega/Mikrokom API & sync to Supabase + Local Cache
  const fetchLiveInvoices = async (showNotification = false) => {
    if (isSyncing) return;
    const remaining = getStoredCooldownRemaining(company);
    if (showNotification && remaining > 0) {
      setCooldownSeconds(remaining);
      notify(`Verileriniz günceldir. Yeni sorgu için lütfen ${remaining} saniye bekleyin.`, 'info');
      return;
    }
    setIsSyncing(true);
    try {
      const [tunnelRes, portalRes] = await Promise.allSettled([
        fetch(`${TUNNEL_URL}/api/${company}/efaturalar?force=true`),
        fetch(`${DARS_BACKEND_URL}/?action=get_portal_invoices&company=${encodeURIComponent(company)}&api_key=etas_dars_sec_89234710`)
      ]);
      let portalInvoices: any[] = [];
      if (portalRes.status === 'fulfilled' && portalRes.value.ok) {
        try {
          const pj = await portalRes.value.json();
          if (pj && Array.isArray(pj.invoices)) portalInvoices = pj.invoices;
        } catch {}
      }
      let data: any[] = [];
      if (tunnelRes.status === 'fulfilled' && tunnelRes.value.ok) {
        const tj = await tunnelRes.value.json();
        if (Array.isArray(tj)) data = tj;
      }
      if (portalInvoices.length === 0 && data.length === 0) {
        throw new Error(`${company === 'etik' ? 'VegaPortal' : 'Mikrokom Portal'} sunucusuna ulaşılamadı.`);
      }
      if (portalInvoices.length > 0) {
        const mergedByNo = new Map<string, any>();
        for (const item of data) {
          if (item && item.invoiceNo) mergedByNo.set(item.invoiceNo, item);
        }
        // Orijinal VegaPortal / Mikrokom Portal faturaları ETTN (UUID) ve resmi durum bilgisiyle önceliklidir
        for (const pInv of portalInvoices) {
          if (pInv && pInv.invoiceNo) {
            const prev = mergedByNo.get(pInv.invoiceNo) || {};
            mergedByNo.set(pInv.invoiceNo, { ...prev, ...pInv, ettn: pInv.ettn || prev.ettn });
          }
        }
        data = Array.from(mergedByNo.values());
      }
      if (Array.isArray(data) && data.length > 0) {
        let finalData = data;
        
        // Gerçek Gelen GİB e-Faturalarını Supabase önbelleğinden birleştiriyoruz (hem Etik hem Marif için)
        try {
          const { data: supaCache } = await supabase.from('vega_efatura_cache').select('invoices').eq('company', company).single();
          let supaInvoices = supaCache?.invoices;
          if (typeof supaInvoices === 'string') {
            try { supaInvoices = JSON.parse(supaInvoices); } catch {}
          }
          if (!Array.isArray(supaInvoices) || supaInvoices.length === 0) {
            try {
              const staticRes = await fetch(`/data/${company}_incoming_cache.json`);
              if (staticRes.ok) {
                supaInvoices = await staticRes.json();
              }
            } catch {}
          }
          if (Array.isArray(supaInvoices) && supaInvoices.length > 0) {
            const supaGelen = supaInvoices.filter((i: any) => {
              if ((i.direction || 'gelen') !== 'gelen') return false;
              const invNo = (i.invoiceNo || '').trim().toUpperCase();
              return !invNo.startsWith('A000') && !invNo.startsWith('A00');
            });
            const liveRealGelen = finalData.filter((i: any) => {
              if ((i.direction || 'gelen') !== 'gelen') return false;
              const invNo = (i.invoiceNo || '').trim().toUpperCase();
              return !invNo.startsWith('A000') && !invNo.startsWith('A00');
            });
            const liveGiden = finalData.filter((i: any) => (i.direction || 'giden') === 'giden');
            const map = new Map();
            for (const g of liveGiden) map.set(g.invoiceNo, g);
            for (const g of supaGelen) map.set(g.invoiceNo, g);
            for (const g of liveRealGelen) map.set(g.invoiceNo, g);
            finalData = Array.from(map.values()).sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
          }
        } catch (e) {
          console.warn(`Supabase ${company} gelen önbellek birleştirme hatası:`, e);
        }

        // Yalnızca resmi e-Fatura ve e-Arşiv belgelerini al; dahili stok çıkış fişlerini (A000..., H...) kesinlikle dahil etme
        finalData = finalData.filter(isElectronicInvoice);
        
        setInvoices(finalData);
        const hasIncoming = finalData.some((i: any) => (i.direction || 'gelen') === 'gelen');
        const hasOutgoing = finalData.some((i: any) => (i.direction || 'gelen') === 'giden');
        setActiveTab(prevTab => {
          if (prevTab === 'giden' && hasOutgoing) return 'giden';
          if (prevTab === 'gelen' && hasIncoming) return 'gelen';
          return hasOutgoing ? 'giden' : (hasIncoming ? 'gelen' : prevTab);
        });
        const now = new Date();
        const nowIso = now.toISOString();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        setLastSyncTime(timeStr);
        setCacheSource('Canlı');
        setStoredCooldown(company, COOLDOWN_DURATION_SECONDS);
        setCooldownSeconds(COOLDOWN_DURATION_SECONDS);

        // Save immediately to local IndexedDB
        void setLocalCache(company, finalData, nowIso);
        // Backup to Supabase
        void saveSupabaseCache(company, finalData, user?.email);

        if (showNotification) {
          notify(`${company === 'etik' ? 'Etik' : 'Marif'} e-Fatura kayıtları güncellendi. (${finalData.length} kayıt)`, 'success');
        }
      }
    } catch (err: any) {
      console.warn('e-Faturalar canlı çekilemedi (önbellek devrede):', err);
      // Fallback: Supabase veya statik CDN önbelleğinden en güncel veriyi yükle
      try {
        const supaData = await getSupabaseCache(company);
        if (supaData && Array.isArray(supaData.invoices) && supaData.invoices.length > 0) {
          setInvoices(supaData.invoices);
          setCacheSource('Supabase');
          const d = supaData.updatedAt ? new Date(supaData.updatedAt) : new Date();
          setLastSyncTime(
            `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} (${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')})`
          );
          void setLocalCache(company, supaData.invoices, supaData.updatedAt);
          setStoredCooldown(company, COOLDOWN_DURATION_SECONDS);
          setCooldownSeconds(COOLDOWN_DURATION_SECONDS);
          if (showNotification) {
            notify(`${company === 'etik' ? 'Etik' : 'Marif'} güncel faturaları yüklendi. (${supaData.invoices.length} fatura)`, 'success');
          }
          return;
        }
      } catch (fallbackErr) {
        console.warn('Supabase fallback da başarısız oldu:', fallbackErr);
      }

      if (showNotification) {
        notify('Vega yerel sunucu servisine şu an ulaşılamıyor. Önbellekteki veriler gösterilmeye devam ediyor.', 'info');
      }
    } finally {
      setIsLoading(false);
      setIsSyncing(false);
    }
  };

  // Initial load: First check local cache (0ms), then Supabase, only fetch live if empty
  useEffect(() => {
    let isMounted = true;
    setInvoices([]);
    setActiveTab('giden');
    setLocalSearch('');
    setSearchQuery('');
    setLastSyncTime(null);
    setSelectedInvoice(null);
    setCacheSource(null);

    const loadData = async () => {
      setIsLoading(true);

      // 1. Try local IndexedDB cache (instant)
      let localData = null;
      try {
        localData = await getLocalCache(company);
        const cleanLocalInvoices = (localData?.invoices || []).filter(isElectronicInvoice);
        if (isMounted && localData && cleanLocalInvoices.length > 0) {
          setInvoices(cleanLocalInvoices);
          const hasIncoming = cleanLocalInvoices.some((i: any) => (i.direction || 'gelen') === 'gelen');
          const hasOutgoing = cleanLocalInvoices.some((i: any) => (i.direction || 'gelen') === 'giden');
          if (hasOutgoing) {
            setActiveTab('giden');
          } else if (hasIncoming) {
            setActiveTab('gelen');
          }
          setCacheSource('Önbellek');
          if (localData.updatedAt) {
            const d = new Date(localData.updatedAt);
            setLastSyncTime(
              `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} (${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')})`
            );
          }
          setIsLoading(false); // Render UI immediately without waiting!
        }
      } catch (err) {
        console.warn('Local cache read failed:', err);
      }

      // 2. Check Supabase cache
      try {
        const supaData = await getSupabaseCache(company);
        if (isMounted && supaData && Array.isArray(supaData.invoices) && supaData.invoices.length > 0) {
          const localTime = localData?.updatedAt ? new Date(localData.updatedAt).getTime() : 0;
          const supaTime = supaData.updatedAt ? new Date(supaData.updatedAt).getTime() : 0;
          const localCount = localData?.invoices?.length || 0;
          const supaCount = supaData.invoices.length;
          const localHasGelen = localData?.invoices?.some((i: any) => (i.direction || 'gelen') === 'gelen');
          const supaHasGelen = supaData.invoices.some((i: any) => (i.direction || 'gelen') === 'gelen');
          const localHasGiden = localData?.invoices?.some((i: any) => (i.direction || 'gelen') === 'giden');
          const supaHasGiden = supaData.invoices.some((i: any) => (i.direction || 'gelen') === 'giden');

          // If local had no data, Supabase is newer, counts differ, local is stale (>12h), local is missing giden/gelen, or Supabase has newer invoice dates
          const supaLatestDate = supaData.invoices[0]?.date || '';
          const localLatestDate = localData?.invoices?.[0]?.date || '';
          const isLocalOlderThanDay = !localData?.updatedAt || (Date.now() - localTime > 12 * 60 * 60 * 1000);
          const shouldUpdateFromSupabase =
            !localData ||
            isLocalOlderThanDay ||
            supaTime > localTime ||
            supaCount !== localCount ||
            (!localHasGelen && supaHasGelen) ||
            (!localHasGiden && supaHasGiden) ||
            supaLatestDate > localLatestDate;

          let currentInvoices = localData?.invoices || [];

          if (shouldUpdateFromSupabase) {
            const cleanSupaInvoices = (supaData.invoices || []).filter(isElectronicInvoice);
            currentInvoices = cleanSupaInvoices;
            setInvoices(cleanSupaInvoices);
            setActiveTab(prevTab => {
              const hasIncoming = cleanSupaInvoices.some((i: any) => (i.direction || 'gelen') === 'gelen');
              const hasOutgoing = cleanSupaInvoices.some((i: any) => (i.direction || 'gelen') === 'giden');
              if (prevTab === 'giden' && hasOutgoing) return 'giden';
              if (prevTab === 'gelen' && hasIncoming) return 'gelen';
              return hasOutgoing ? 'giden' : (hasIncoming ? 'gelen' : prevTab);
            });
            setCacheSource('Supabase');
            const d = new Date(supaData.updatedAt);
            setLastSyncTime(
              `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} (${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')})`
            );
            // Save to IndexedDB for next instant load
            void setLocalCache(company, supaData.invoices, supaData.updatedAt);
            setCooldownSeconds(getStoredCooldownRemaining(company));
          } else if (localData) {
            setCooldownSeconds(getStoredCooldownRemaining(company));
          }
          setIsLoading(false);

          // Otomatik İyileştirme (Self-Healing):
          // Eğer önbellekte giden veya gelen faturalardan biri eksikse, arka planda canlı Vega API'den çek
          const hasGiden = currentInvoices.some((i: any) => (i.direction || 'gelen') === 'giden');
          const hasGelen = currentInvoices.some((i: any) => (i.direction || 'gelen') === 'gelen');
          if (!hasGiden || !hasGelen) {
            void fetchLiveInvoices(false);
          }
          return;
        }
      } catch (err) {
        console.warn('Supabase cache check failed:', err);
      }

      // 3. Arka Planda Otomatik Canlı Senkronizasyon (Stale-While-Revalidate):
      // Yerel önbellek 5 dakikadan eskiyse, eksik yön varsa veya yerel veri yoksa canlı Vega API'den otomatik çek
      if (isMounted) {
        const localTime = localData?.updatedAt ? new Date(localData.updatedAt).getTime() : 0;
        const localHasGiden = localData?.invoices?.some((i: any) => (i.direction || 'gelen') === 'giden');
        const localHasGelen = localData?.invoices?.some((i: any) => (i.direction || 'gelen') === 'gelen');
        const isStale = !localData || (localData.invoices || []).length === 0 || !localHasGiden || !localHasGelen || (Date.now() - localTime > 5 * 60 * 1000);
        if (isStale) {
          void fetchLiveInvoices(false);
        }
      }
    };

    void loadData();

    return () => {
      isMounted = false;
    };
  }, [company]);

  // Kalıcı Güvence: Kullanıcı 'giden' veya 'gelen' sekmesine geçtiğinde,
  // eğer listede o yöne ait 0 fatura varsa, kullanıcının "0" görmesine izin verme;
  // arka planda canlı Vega API'den hemen eksik faturaları çekip tamamla!
  useEffect(() => {
    if (isLoading || isSyncing || invoices.length === 0) return;
    const countForTab = invoices.filter(i => (i.direction || 'gelen') === activeTab).length;
    if (countForTab === 0) {
      console.warn(`[E-FATURA] ${company} ${activeTab} sekmesinde 0 fatura tespit edildi, canlı sunucudan otomatik tamamlanıyor...`);
      void fetchLiveInvoices(false);
    }
  }, [activeTab, invoices.length, isLoading, isSyncing, company]);

  const handleCloseModal = () => {
    setSelectedInvoice(null);
    setDetails([]);
    setPdfBlobUrl(null);
    setViewerMode('standard');
    setIsPdfGenerating(false);
  };

  // Directly load official PDF/HTML with resilient fallback to StandardElectronicInvoice
  useEffect(() => {
    if (!selectedInvoice) {
      setPdfBlobUrl(null);
      setViewerMode('standard');
      setIsPdfGenerating(false);
      return;
    }

    const invNo = selectedInvoice.invoiceNo.trim();
    let isMounted = true;

    const loadPdf = async () => {
      setIsPdfGenerating(true);
      setPdfBlobUrl(null);
      setViewerMode('standard');

      // 1. Canlı resmi e-Fatura PDF belgesini doğrudan Vega Entegratör / Turhost gateway üzerinden çek
      const officialUrl = getInvoicePdfUrl(company, selectedInvoice);
      try {
        const res = await fetch(officialUrl);
        if (res.ok && isMounted) {
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType.includes('pdf') || contentType.includes('octet-stream')) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            setPdfBlobUrl(blobUrl);
            setViewerMode('pdf');
            setIsPdfGenerating(false);
            return;
          } else if (contentType.includes('html')) {
            const text = await res.text();
            // Kesinlikle sahte/sentetik dinamik HTML fatura tablosunu kabul etme
            if (!text.includes('id="root"') && !text.includes('<title>DARS</title>') && !text.includes('e-FATURA / e-ARŞİV BELGESİ')) {
              const blob = new Blob([text], { type: 'text/html;charset=utf-8' });
              const blobUrl = URL.createObjectURL(blob);
              setPdfBlobUrl(blobUrl);
              setViewerMode('html');
              setIsPdfGenerating(false);
              return;
            }
          }
        }
      } catch (err: any) {
        console.warn('Canlı resmi PDF çekilemedi:', err);
      }

      // 2. Statik yerel önbellek dosyası varsa kontrol et
      try {
        const headPdf = await fetch(`/invoices/${encodeURIComponent(invNo)}.pdf`, { method: 'HEAD' });
        const cType = (headPdf.headers.get('content-type') || '').toLowerCase();
        if (headPdf.ok && (cType.includes('pdf') || cType.includes('octet-stream')) && isMounted) {
          setPdfBlobUrl(`/invoices/${encodeURIComponent(invNo)}.pdf`);
          setViewerMode('pdf');
          setIsPdfGenerating(false);
          return;
        }
      } catch {}

      try {
        const headHtml = await fetch(`/invoices/${encodeURIComponent(invNo)}.html`, { method: 'GET' });
        if (headHtml.ok && isMounted) {
          const cType = (headHtml.headers.get('content-type') || '').toLowerCase();
          if (cType.includes('html')) {
            const text = await headHtml.text();
            if (!text.includes('id="root"') && !text.includes('<title>DARS</title>') && !text.includes('e-FATURA / e-ARŞİV BELGESİ') && isMounted) {
              const blob = new Blob([text], { type: 'text/html;charset=utf-8' });
              const blobUrl = URL.createObjectURL(blob);
              setPdfBlobUrl(blobUrl);
              setViewerMode('html');
              setIsPdfGenerating(false);
              return;
            }
          }
        }
      } catch {}

      // 3. Giden kutusu veya entegratörde henüz oluşmamış faturalar için:
      // Resmi şablonumuzla anında gerçek yüksek çözünürlüklü A4 PDF üret ve PDF görüntüleyicide aç
      try {
        const pdfBlob = await generateInvoicePdfBlob(selectedInvoice, details, company as 'etik' | 'marif');
        if (isMounted && pdfBlob && pdfBlob.size > 1000) {
          const blobUrl = URL.createObjectURL(pdfBlob);
          setPdfBlobUrl(blobUrl);
          setViewerMode('pdf');
          setIsPdfGenerating(false);
          return;
        }
      } catch (genErr) {
        console.warn('Otomatik PDF üretim hatası, standart HTML şablonuna geçiliyor:', genErr);
      }

      // 4. Son çare standart HTML görünümü
      if (isMounted) {
        setPdfBlobUrl(null);
        setViewerMode('standard');
        setIsPdfGenerating(false);
      }
    };

    void loadPdf();

    return () => {
      isMounted = false;
    };
  }, [selectedInvoice?.invoiceNo, selectedInvoice?.id, company, details]);

  const viewDetails = async (invoice: VegaEfatura) => {
    setSelectedInvoice(invoice);
    setModalTab('pdf');
    // If invoice already has embedded items (like portal incoming invoices)
    if (invoice.items && Array.isArray(invoice.items) && invoice.items.length > 0) {
      setDetails(invoice.items);
      return;
    }
    setDetailsLoading(true);
    try {
      const response = await fetch(`${TUNNEL_URL}/api/${company}/efaturalar/${invoice.id}/detay`);
      if (!response.ok) throw new Error('Detaylar alınamadı.');
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        setDetails(data);
      } else {
        setDetails([{
          id: 1,
          productCode: invoice.vkn || String(invoice.cariCode),
          productName: invoice.cariName || 'Fatura Bedeli',
          lineTutar: invoice.matrah || invoice.amount || 0,
          kdvTutar: invoice.kdv || 0,
        }]);
      }
    } catch (err) {
      console.warn('Fatura detayları canlı çekilemedi, özet gösteriliyor:', err);
      setDetails([{
        id: 1,
        productCode: invoice.vkn || String(invoice.cariCode),
        productName: invoice.cariName || 'Fatura Bedeli',
        lineTutar: invoice.matrah || invoice.amount || 0,
        kdvTutar: invoice.kdv || 0,
      }]);
    } finally {
      setDetailsLoading(false);
    }
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  };

  const formatCurrency = (val: number) => {
    const formatted = new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val || 0);
    return `${formatted} ₺`;
  };

  // Filtered invoices list with Search (Fatura No, Cari Adı, Cari Kod, VKN) & Date Range
  const filteredInvoices = useMemo(() => {
    const rawQ = searchQuery.trim();
    const qNorm = normalizeSearch(rawQ);

    return invoices.filter(inv => {
      // Yalnızca resmi e-Fatura ve e-Arşiv belgelerini listele, dahili stok çıkışlarını kesinlikle dahil etme
      if (!isElectronicInvoice(inv)) return false;

      const matchTab = (inv.direction || 'gelen') === activeTab;
      if (!matchTab) return false;

      // Date range filtering
      if (startDate || endDate) {
        const invDate = inv.date ? inv.date.slice(0, 10) : '';
        if (startDate && invDate < startDate) return false;
        if (endDate && invDate > endDate) return false;
      }

      // Sub-filter for Giden Kutusu vs Gönderilmiş Kutusu
      if (activeTab === 'giden' && gidenBoxFilter !== 'all') {
        const invDate = inv.date ? inv.date.slice(0, 10) : '';
        const todayStr = new Date().toISOString().slice(0, 10);
        const isToday = invDate === todayStr;
        if (gidenBoxFilter === 'outbox' && !isToday) return false;
        if (gidenBoxFilter === 'sent' && isToday) return false;
      }

      // Sub-filter for Kullanım Durumu (Kullanıldı / Kullanılmadı)
      if (activeTab === 'giden' && usedFilter !== 'all') {
        const isUsed = usedInvoiceMap.has(inv.invoiceNo);
        if (usedFilter === 'used' && !isUsed) return false;
        if (usedFilter === 'unused' && isUsed) return false;
      }

      // Search query filtering (Fatura No, Cari Adı, Cari Kod, VKN / TCKN)
      if (!qNorm) return true;
      const vkn = inv.vkn || (inv.cariCode ? cariVknMap.get(String(inv.cariCode).trim()) : '') || (inv.cariName ? cariNameVknMap.get(normalizeSearch(inv.cariName)) : '');
      const normInvoiceNo = normalizeSearch(inv.invoiceNo || '');
      const normCariName = normalizeSearch(inv.cariName || '');
      const normCariCode = normalizeSearch(String(inv.cariCode || ''));
      const normVkn = normalizeSearch(String(vkn || ''));

      return normInvoiceNo.includes(qNorm) || 
             normCariName.includes(qNorm) || 
             normCariCode.includes(qNorm) || 
             normVkn.includes(qNorm);
    }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.invoiceNo || '').localeCompare(a.invoiceNo || ''));
  }, [invoices, searchQuery, startDate, endDate, activeTab, cariVknMap, cariNameVknMap, gidenBoxFilter, usedFilter, usedInvoiceMap]);

  const gidenInvoices = useMemo(() => {
    return invoices.filter(i => isElectronicInvoice(i) && (i.direction || 'gelen') === 'giden');
  }, [invoices]);

  const usedCount = useMemo(() => {
    return gidenInvoices.filter(i => usedInvoiceMap.has(i.invoiceNo)).length;
  }, [gidenInvoices, usedInvoiceMap]);

  const unusedCount = useMemo(() => {
    return Math.max(0, gidenInvoices.length - usedCount);
  }, [gidenInvoices, usedCount]);

  // Date range quick presets helper
  const applyDatePreset = (preset: 'thisMonth' | 'thisYear' | 'last30' | 'clear') => {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');

    if (preset === 'thisYear') {
      setStartDate(`${y}-01-01`);
      setEndDate(`${y}-12-31`);
    } else if (preset === 'thisMonth') {
      const lastDay = new Date(y, today.getMonth() + 1, 0).getDate();
      setStartDate(`${y}-${m}-01`);
      setEndDate(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last30') {
      const past = new Date();
      past.setDate(today.getDate() - 30);
      const py = past.getFullYear();
      const pm = String(past.getMonth() + 1).padStart(2, '0');
      const pd = String(past.getDate()).padStart(2, '0');
      setStartDate(`${py}-${pm}-${pd}`);
      setEndDate(`${y}-${m}-${d}`);
    } else if (preset === 'clear') {
      setStartDate('');
      setEndDate('');
    }
  };

  // Total pages and paginated slice (50 items per page)
  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / pageSize));
  
  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredInvoices.slice(start, start + pageSize);
  }, [filteredInvoices, currentPage, pageSize]);

  // Dynamic pagination numbers with smart ellipsis
  const pageNumbers = useMemo(() => {
    const pages: (number | '...')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) {
        pages.push('...');
      }
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) {
        pages.push(i);
      }
      if (currentPage < totalPages - 2) {
        pages.push('...');
      }
      pages.push(totalPages);
    }
    return pages;
  }, [currentPage, totalPages]);

  // Totals calculations based on entire filtered list
  const totals = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, inv) => {
        acc.count += 1;
        acc.matrah += inv.matrah || 0;
        acc.kdv += inv.kdv || 0;
        acc.amount += inv.amount || 0;
        return acc;
      },
      { count: 0, matrah: 0, kdv: 0, amount: 0 }
    );
  }, [filteredInvoices]);

  return (
    <div className="space-y-6">
      {/* Top Section */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {company === 'etik' ? 'Etik e-Faturalar' : 'Marif e-Faturalar'}
          </h1>
          <p className="mt-1 text-sm text-gray-555">
            {company === 'etik' ? 'Etik (Vega Arctos)' : 'Marif (Mikrokom)'} entegratöründeki tüm e-Fatura ve e-Arşiv belgelerini listeler.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Cache Status Badge */}
          {cacheSource === 'Supabase' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 border border-blue-200 shadow-xs">
              <Database size={13} className="text-blue-600" />
              Supabase Yedekli
            </span>
          )}
          {cacheSource === 'Önbellek' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200 shadow-xs">
              <HardDrive size={13} className="text-emerald-600" />
              Hızlı Önbellek
            </span>
          )}
          {cacheSource === 'Canlı' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700 border border-green-200 shadow-xs">
              <CheckCircle2 size={13} className="text-green-600" />
              {company === 'etik' ? 'Canlı Vega' : 'Canlı Mikrokom'}
            </span>
          )}

          {lastSyncTime && (
            <span className="text-xs text-gray-500 font-medium">Son Güncelleme: {lastSyncTime}</span>
          )}
          <button
            onClick={() => void fetchLiveInvoices(true)}
            disabled={isSyncing || isLoading || cooldownSeconds > 0}
            className={`btn-primary flex h-[38px] items-center gap-1.5 px-4 ${
              cooldownSeconds > 0 ? 'opacity-70 cursor-not-allowed bg-gray-500 border-gray-500' : ''
            }`}
            title={
              cooldownSeconds > 0 
                ? (cooldownSeconds > 60 ? `Lütfen ${Math.ceil(cooldownSeconds / 60)} dakika bekleyin` : `Lütfen ${cooldownSeconds} saniye bekleyin`) 
                : `${company === 'etik' ? 'Vega' : 'Mikrokom'} canlı faturaları güncelle ve Supabase'e yedekle`
            }
          >
            <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
            {isSyncing 
              ? 'Güncelleniyor...' 
              : cooldownSeconds > 0 
                ? (cooldownSeconds > 60 ? `Bekleyin (${Math.ceil(cooldownSeconds / 60)} dk)` : `Bekleyin (${cooldownSeconds}s)`) 
                : 'Güncelle'}
          </button>
        </div>
      </div>

      {/* Giden/Gelen Tabs */}
      <div className="flex border-b border-gray-200">
        <button
          onClick={() => setActiveTab('giden')}
          className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'giden'
              ? 'border-[#f37021] text-[#f37021]'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
          }`}
        >
          <span>Giden Faturalar</span>
          <span className={`rounded-full px-2 py-0.5 text-xs ${
            activeTab === 'giden' ? 'bg-orange-100 text-[#f37021]' : 'bg-gray-100 text-gray-600'
          }`}>
            {invoices.filter(i => isElectronicInvoice(i) && (i.direction || 'gelen') === 'giden').length}
          </span>
        </button>
        <button
          onClick={() => setActiveTab('gelen')}
          className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'gelen'
              ? 'border-[#f37021] text-[#f37021]'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
          }`}
        >
          <span>Gelen Faturalar</span>
          <span className={`rounded-full px-2 py-0.5 text-xs ${
            activeTab === 'gelen' ? 'bg-orange-100 text-[#f37021]' : 'bg-gray-100 text-gray-600'
          }`}>
            {invoices.filter(i => isElectronicInvoice(i) && (i.direction || 'gelen') === 'gelen').length}
          </span>
        </button>
      </div>

      {/* Vega Arctos Giden Kutusu / Gönderilmiş Kutusu & Kullanım Durumu Seçenekleri */}
      {activeTab === 'giden' && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-2 bg-gray-100/80 p-1.5 rounded-xl border border-gray-200 w-fit">
            <span className="text-xs font-bold text-gray-500 px-2 uppercase tracking-wider">{company === 'etik' ? 'Vega Kutusu:' : 'Mikrokom Kutusu:'}</span>
            <button
              type="button"
              onClick={() => setGidenBoxFilter('all')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                gidenBoxFilter === 'all'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Tüm Gidenler
            </button>
            <button
              type="button"
              onClick={() => setGidenBoxFilter('outbox')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                gidenBoxFilter === 'outbox'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-amber-800 hover:bg-amber-50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-300"></span>
              Giden Kutusu (Gönderim Bekleyen)
            </button>
            <button
              type="button"
              onClick={() => setGidenBoxFilter('sent')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                gidenBoxFilter === 'sent'
                  ? 'bg-[#1f4e79] text-white shadow-xs'
                  : 'text-[#1f4e79] hover:bg-blue-50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-blue-300"></span>
              Gönderilmiş Kutusu (GİB'e İletilenler)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-gray-100/80 p-1.5 rounded-xl border border-gray-200 w-fit">
            <span className="text-xs font-bold text-gray-500 px-2 uppercase tracking-wider">Kullanım Durumu:</span>
            <button
              type="button"
              onClick={() => setUsedFilter('all')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                usedFilter === 'all'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Tümü
            </button>
            <button
              type="button"
              onClick={() => setUsedFilter('used')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                usedFilter === 'used'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              Kullanılanlar ({usedCount})
            </button>
            <button
              type="button"
              onClick={() => setUsedFilter('unused')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                usedFilter === 'unused'
                  ? 'bg-gray-700 text-white shadow-xs'
                  : 'text-gray-600 hover:bg-gray-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-gray-400"></span>
              Kullanılmayanlar ({unusedCount})
            </button>
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-gray-400 font-semibold uppercase">Toplam Adet</span>
          <div className="mt-1 text-2xl font-bold text-gray-900">{totals.count} Adet</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-gray-400 font-semibold uppercase">Toplam Matrah</span>
          <div className="mt-1 text-2xl font-bold text-gray-800">{formatCurrency(totals.matrah)}</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-gray-400 font-semibold uppercase">Toplam KDV</span>
          <div className="mt-1 text-2xl font-bold text-gray-700">{formatCurrency(totals.kdv)}</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-gray-400 font-semibold uppercase">Genel Toplam (Ödenecek)</span>
          <div className="mt-1 text-2xl font-bold text-[#e30613]">{formatCurrency(totals.amount)}</div>
        </div>
      </div>

      {/* Main Card */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
        {/* Search & Date Range Header */}
        <div className="border-b border-gray-200 p-4 bg-white flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Fatura no, cari adı veya VKN / TCKN ile ara..."
              value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-8 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => setLocalSearch('')}
                className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 p-0.5"
                title="Aramayı temizle"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* Date Range Filter (Sağına Eklendi) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50/70 px-3 py-1.5 text-xs text-gray-700 shadow-2xs">
              <Calendar size={15} className="text-gray-500" />
              <span className="font-semibold text-gray-600">Tarih:</span>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 focus:border-brand-500 focus:outline-none"
                title="Başlangıç Tarihi"
              />
              <span className="text-gray-400 font-medium">—</span>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 focus:border-brand-500 focus:outline-none"
                title="Bitiş Tarihi"
              />
              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => applyDatePreset('clear')}
                  className="ml-1 rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-red-600 transition-colors"
                  title="Tarih aralığını temizle"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {/* Quick Presets */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => applyDatePreset('thisYear')}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  startDate.startsWith(String(new Date().getFullYear())) && endDate.startsWith(String(new Date().getFullYear()))
                    ? 'border-[#f37021] bg-orange-50 text-[#f37021] font-semibold'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                }`}
              >
                Bu Yıl
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('thisMonth')}
                className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
              >
                Bu Ay
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('last30')}
                className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
              >
                Son 30 Gün
              </button>
              {(startDate || endDate || localSearch || usedFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    applyDatePreset('clear');
                    setLocalSearch('');
                    setSearchQuery('');
                    setUsedFilter('all');
                  }}
                  className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-100 transition-colors"
                  title="Tüm filtreleri sıfırla"
                >
                  Filtreleri Sıfırla
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Invoices Table */}
        <div className="overflow-x-auto">
          {isLoading && invoices.length === 0 ? (
            <div className="py-20 text-center text-gray-555 flex flex-col items-center justify-center gap-2">
              <RefreshCw className="animate-spin text-[#f37021]" size={32} />
              <span>Vega veritabanından faturalar çekiliyor...</span>
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="py-20 text-center text-gray-400">
              Bu sekmede uyuşan fatura kaydı bulunamadı.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase text-gray-700">
                  <th className="px-6 py-4">Tarih</th>
                  <th className="px-6 py-4">Fatura No</th>
                  <th className="px-6 py-4">Cari Hesap</th>
                  <th className="px-6 py-4 text-right">Matrah (Net)</th>
                  <th className="px-6 py-4 text-right">KDV</th>
                  <th className="px-6 py-4 text-right text-sm font-extrabold uppercase text-gray-900 tracking-wide">
                    Genel Toplam
                  </th>
                  {activeTab === 'giden' && (
                    <th className="px-6 py-4 text-center">Kullanıldı</th>
                  )}
                  <th className="px-6 py-4 text-center">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm text-gray-900">
                {paginatedInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-gray-50 transition-colors">
                    <td className="whitespace-nowrap px-6 py-4 font-medium text-gray-500">
                      {formatDate(inv.date)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 font-semibold text-[#e30613]">
                      <div className="flex items-center gap-1.5">
                        <span>{inv.invoiceNo}</span>
                        {(() => {
                          const no = inv.invoiceNo.trim().toUpperCase();
                          const isToday = inv.date?.slice(0, 10) === new Date().toISOString().slice(0, 10);
                          if (no.startsWith('ETS') || no.startsWith('MAR')) {
                            return (
                              <>
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 border border-blue-200">e-Fatura</span>
                                {activeTab === 'giden' && (
                                  isToday ? (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-300">Giden Kutusu</span>
                                  ) : (
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">Gönderilmiş</span>
                                  )
                                )}
                              </>
                            );
                          }
                          if (no.startsWith('EAS') || no.startsWith('EAR') || no.startsWith('MAE')) {
                            return (
                              <>
                                <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800 border border-purple-200">e-Arşiv</span>
                                {activeTab === 'giden' && (
                                  isToday ? (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-300">Giden Kutusu</span>
                                  ) : (
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">Gönderilmiş</span>
                                  )
                                )}
                              </>
                            );
                          }
                          if (no.startsWith('EVF')) {
                            return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">Gelen</span>;
                          }
                          if (no.startsWith('EIS') || no.startsWith('EİS')) {
                            return <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 border border-indigo-200">e-İrsaliye</span>;
                          }
                          return null;
                        })()}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-gray-900">{inv.cariName}</div>
                      <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-500">
                        <span>Kod: {inv.cariCode}</span>
                        {(() => {
                          const vkn = inv.vkn || (inv.cariCode ? cariVknMap.get(String(inv.cariCode).trim()) : '') || (inv.cariName ? cariNameVknMap.get(normalizeSearch(inv.cariName)) : '');
                          if (!vkn) return null;
                          return (
                            <>
                              <span className="text-gray-300">•</span>
                              <span className="font-mono text-gray-700 bg-gray-100 px-1.5 py-0.5 rounded text-[11px] font-medium border border-gray-200">
                                VKN: {vkn}
                              </span>
                            </>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right font-medium text-gray-600">
                      {formatCurrency(inv.matrah)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right font-medium text-gray-500">
                      {formatCurrency(inv.kdv)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right text-base font-bold text-gray-950">
                      {formatCurrency(inv.amount)}
                    </td>
                    {activeTab === 'giden' && (() => {
                      const isUsed = usedInvoiceMap.has(inv.invoiceNo);
                      const isToggling = togglingInvoiceNo === inv.invoiceNo;
                      return (
                        <td className="whitespace-nowrap px-6 py-4 text-center">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => void toggleInvoiceUsed(inv)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer select-none border shadow-xs ${
                              isUsed
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 hover:border-emerald-400'
                                : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100 hover:text-gray-800'
                            }`}
                            title={isUsed ? 'Kullanıldı olarak işaretli (İptal etmek için tıklayın)' : 'Kullanıldı olarak işaretle'}
                          >
                            <input
                              type="checkbox"
                              checked={isUsed}
                              readOnly
                              className="h-3.5 w-3.5 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer pointer-events-none"
                            />
                            <span>{isUsed ? 'Kullanıldı' : 'Kullanılmadı'}</span>
                          </button>
                        </td>
                      );
                    })()}
                    <td className="whitespace-nowrap px-6 py-4 text-center">
                      <div className="flex items-center justify-center gap-3">
                        <button
                          onClick={() => void viewDetails(inv)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-800 hover:underline"
                        >
                          <Eye size={14} />
                          Detay
                        </button>
                        <button
                          type="button"
                          onClick={() => void viewDetails(inv)}
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#1f4e79] hover:text-[#163a5c] hover:underline"
                          title="Faturayı Görüntüle ve PDF İndir"
                        >
                          <FileText size={13} />
                          PDF
                        </button>
                        <a
                          href={`${TUNNEL_URL}/api/${company}/efaturalar/${inv.invoiceNo}/xml`}
                          download
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-600 hover:text-emerald-800 hover:underline"
                        >
                          <Download size={13} />
                          XML
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Bar */}
        {filteredInvoices.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-gray-200 px-6 py-3.5 bg-gray-50/70">
            <div className="text-sm text-gray-600">
              Toplam <span className="font-semibold text-gray-900">{filteredInvoices.length}</span> faturadan{' '}
              <span className="font-semibold text-gray-900">{(currentPage - 1) * pageSize + 1}</span> -{' '}
              <span className="font-semibold text-gray-900">
                {Math.min(currentPage * pageSize, filteredInvoices.length)}
              </span>{' '}
              arası gösteriliyor{' '}
              <span className="text-gray-400 font-normal">
                (Sayfa {currentPage} / {totalPages})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* First Page */}
              <button
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                title="İlk Sayfa"
              >
                <ChevronsLeft size={16} />
              </button>

              {/* Previous Page */}
              <button
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft size={14} />
                Önceki
              </button>

              {/* Page Number Pills */}
              <div className="flex items-center gap-1">
                {pageNumbers.map((p, idx) => {
                  if (p === '...') {
                    return (
                      <span key={`ellipsis-${idx}`} className="px-1 text-xs text-gray-400 font-medium">
                        ...
                      </span>
                    );
                  }
                  const pageNum = p as number;
                  const isCurrent = pageNum === currentPage;
                  return (
                    <button
                      key={`page-${pageNum}`}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-semibold transition-colors ${
                        isCurrent
                          ? 'bg-[#f37021] text-white shadow-xs'
                          : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              {/* Next Page */}
              <button
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                Sonraki
                <ChevronRight size={14} />
              </button>

              {/* Last Page */}
              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                title="Son Sayfa"
              >
                <ChevronsRight size={16} />
              </button>

              {/* Quick Jump Input */}
              {totalPages > 5 && (
                <div className="ml-2 flex items-center gap-1 text-xs text-gray-500">
                  <span>Git:</span>
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={jumpPage}
                    onChange={e => setJumpPage(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        const target = parseInt(jumpPage, 10);
                        if (!isNaN(target) && target >= 1 && target <= totalPages) {
                          setCurrentPage(target);
                          setJumpPage('');
                        }
                      }
                    }}
                    placeholder={String(currentPage)}
                    className="h-8 w-14 rounded-lg border border-gray-300 px-1 text-center text-xs text-gray-800 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Details Modal with Full PDF / A4 Visual Preview */}
      <Modal
        open={selectedInvoice !== null}
        onClose={handleCloseModal}
        title={selectedInvoice ? `${selectedInvoice.invoiceNo} - Fatura Detayı ve Önizleme` : 'Fatura Detayı'}
        size="4xl"
      >
        {selectedInvoice && (
          <div className="space-y-4">
              {/* Modal Top Action & Navigation Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 pb-3">
                {/* View Tabs */}
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
                  <button
                    onClick={() => setModalTab('pdf')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      modalTab === 'pdf'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Eye size={14} className="text-[#1f4e79]" />
                    InvoiceViewer (Resmi Belge)
                  </button>
                  <button
                    onClick={() => setModalTab('table')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      modalTab === 'table'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Database size={14} className="text-emerald-600" />
                    Kalem Tablosu
                  </button>
                </div>

                {/* Print & Download Action Buttons */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      if (viewerMode === 'pdf' && pdfBlobUrl) {
                        const iframe = document.querySelector('iframe');
                        if (iframe && iframe.contentWindow) {
                          iframe.contentWindow.print();
                          return;
                        }
                      }
                      window.print();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-sm hover:bg-gray-50 transition-colors"
                    title="Faturayı Yazdır"
                  >
                    <Printer size={14} />
                    Yazdır
                  </button>

                  {/* PDF İndir Button */}
                  <button
                    type="button"
                    onClick={async () => {
                      if (pdfBlobUrl) {
                        const a = document.createElement('a');
                        a.href = pdfBlobUrl;
                        a.download = `${selectedInvoice.invoiceNo.trim()}.pdf`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                      } else {
                        await downloadInvoicePdf(selectedInvoice, details, company as 'etik' | 'marif');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f4e79] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#163a5c] transition-colors cursor-pointer"
                    title="Resmi Elektronik Fatura PDF İndir"
                  >
                    <Download size={14} />
                    PDF İndir
                  </button>

                  {/* XML İndir Button */}
                  <button
                    onClick={() => downloadInvoiceXml(selectedInvoice, details, company)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
                    title="Resmi UBL-TR 2.1 Formatında XML İndir"
                  >
                    <Download size={14} />
                    XML İndir
                  </button>

                  {/* HTML İndir Button */}
                  <button
                    onClick={() => downloadInvoiceHtml(selectedInvoice, details, company)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors"
                    title="Resmi Elektronik Belge HTML İndir"
                  >
                    <Download size={14} />
                    HTML İndir
                  </button>

                  {/* Giden Fatura İçin Kullanıldı Butonu */}
                  {selectedInvoice.direction === 'giden' && (() => {
                    const isUsed = usedInvoiceMap.has(selectedInvoice.invoiceNo);
                    const isToggling = togglingInvoiceNo === selectedInvoice.invoiceNo;
                    return (
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void toggleInvoiceUsed(selectedInvoice)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors border cursor-pointer ${
                          isUsed
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                        }`}
                        title={isUsed ? 'Kullanıldı olarak işaretli (İptal etmek için tıklayın)' : 'Kullanıldı olarak işaretle'}
                      >
                        <input
                          type="checkbox"
                          checked={isUsed}
                          readOnly
                          className="h-3.5 w-3.5 rounded text-emerald-600 focus:ring-emerald-500 pointer-events-none"
                        />
                        <span>{isUsed ? 'Kullanıldı' : 'Kullanıldı İşaretle'}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>



              {/* TAB 1: Official e-Fatura / e-Arşiv Document Viewer */}
              {modalTab === 'pdf' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-gray-500 px-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                        <CheckCircle2 size={12} />
                        {viewerMode === 'pdf'
                          ? 'Resmi Elektronik PDF Belgesi'
                          : viewerMode === 'html'
                          ? 'Resmi Elektronik Belge Görünümü'
                          : 'Resmi Standart e-Fatura Görünümü (UBL-TR 2.1)'}
                      </span>
                    </div>
                    <a
                      href={pdfBlobUrl || '#'}
                      onClick={(e) => {
                        if (!pdfBlobUrl) {
                          e.preventDefault();
                          void downloadInvoicePdf(selectedInvoice, details, company as 'etik' | 'marif');
                        }
                      }}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#1f4e79] hover:underline cursor-pointer"
                    >
                      <ExternalLink size={12} />
                      Yeni Pencerede Tam Boyut Aç
                    </a>
                  </div>

                  {isPdfGenerating ? (
                    <div className="rounded-xl border border-gray-200 bg-gray-50 p-12 text-center flex flex-col items-center justify-center gap-3 h-[75vh]">
                      <RefreshCw className="animate-spin text-[#1f4e79]" size={36} />
                      <div className="text-sm font-bold text-gray-800">
                        Resmi e-Fatura Belgesi Hazırlanıyor...
                      </div>
                      <p className="text-xs text-gray-500 font-mono">
                        {selectedInvoice.invoiceNo}
                      </p>
                    </div>
                  ) : viewerMode === 'standard' || !pdfBlobUrl ? (
                    <div className="overflow-y-auto max-h-[75vh] p-2 bg-slate-100/70 rounded-xl border border-gray-200">
                      <StandardElectronicInvoice
                        invoice={selectedInvoice}
                        details={details}
                        company={company}
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-gray-300 overflow-hidden bg-gray-100 h-[75vh]">
                      <iframe
                        src={pdfBlobUrl}
                        title={`${selectedInvoice.invoiceNo} Belgesi`}
                        className="w-full h-full border-0"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Structured Data Items Table */}
              {modalTab === 'table' && (
                <div className="space-y-4">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-lg bg-gray-50 p-3">
                      <span className="text-xs text-gray-400">Cari Ünvan</span>
                      <div className="mt-0.5 text-sm font-semibold text-gray-900">{selectedInvoice.cariName}</div>
                    </div>
                    <div className="rounded-lg bg-gray-50 p-3">
                      <span className="text-xs text-gray-400">Fatura Tarihi</span>
                      <div className="mt-0.5 text-sm font-semibold text-gray-900">{formatDate(selectedInvoice.date)}</div>
                    </div>
                    <div className="rounded-lg bg-gray-50 p-3">
                      <span className="text-xs text-gray-400">Genel Toplam</span>
                      <div className="mt-0.5 text-sm font-bold text-[#e30613]">{formatCurrency(selectedInvoice.amount)}</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 overflow-hidden bg-white shadow-sm">
                    <div className="overflow-x-auto max-h-[45vh]">
                      {detailsLoading ? (
                        <div className="py-20 text-center text-gray-500 flex flex-col items-center justify-center gap-2">
                          <RefreshCw className="animate-spin text-[#f37021]" size={28} />
                          <span>Fatura satırları yükleniyor...</span>
                        </div>
                      ) : details.length === 0 ? (
                        <div className="py-20 text-center text-gray-400">
                          Fatura hareket satırı bulunamadı.
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase text-gray-600">
                              <th className="px-4 py-3">Malın Cinsi / Hizmet</th>
                              <th className="px-4 py-3 text-right">Net Tutar</th>
                              <th className="px-4 py-3 text-right">KDV Tutarı</th>
                              <th className="px-4 py-3 text-right">Tevkifat</th>
                              <th className="px-4 py-3 text-right">ÖTV</th>
                              <th className="px-4 py-3 text-right">Toplam</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 text-xs text-gray-800">
                            {details.map((line, idx) => (
                              <tr key={line.id || idx} className="hover:bg-gray-50 transition-colors">
                                <td className="px-4 py-3 font-medium text-gray-900">
                                  {line.productName || '—'}
                                </td>
                                <td className="px-4 py-3 text-right text-gray-600">
                                  {formatCurrency(line.lineTutar)}
                                </td>
                                <td className="px-4 py-3 text-right text-gray-500">
                                  {formatCurrency(line.kdvTutar)}
                                </td>
                                <td className="px-4 py-3 text-right text-gray-400">
                                  {(line.tevkifatTutar ?? 0) > 0 ? formatCurrency(line.tevkifatTutar!) : '—'}
                                </td>
                                <td className="px-4 py-3 text-right text-gray-400">
                                  {(line.otv ?? 0) > 0 ? formatCurrency(line.otv!) : '—'}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold text-gray-900">
                                  {formatCurrency(line.lineTutar + line.kdvTutar)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>

                  {/* Total Footer Summary */}
                  <div className="flex flex-col items-end gap-1.5 border-t border-gray-150 pt-4 text-sm">
                    <div className="flex gap-10">
                      <span className="text-gray-500">Matrah (KDV Matrahı):</span>
                      <span className="font-semibold text-gray-800">{formatCurrency(selectedInvoice.matrah)}</span>
                    </div>
                    <div className="flex gap-10">
                      <span className="text-gray-500">Hesaplanan KDV:</span>
                      <span className="font-semibold text-gray-800">{formatCurrency(selectedInvoice.kdv)}</span>
                    </div>
                    <div className="flex gap-10 border-t border-gray-200 pt-1.5 text-base font-bold">
                      <span className="text-gray-900">Ödenecek Tutar:</span>
                      <span className="text-[#e30613]">{formatCurrency(selectedInvoice.amount)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
        )}
      </Modal>
    </div>
  );
}
