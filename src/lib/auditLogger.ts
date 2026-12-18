/**
 * DARS Centralized Audit & Activity Logger (Web + Shared Formatters)
 * Records INSERT / UPDATE / DELETE / EXPORT / PRINT / USER_MGMT actions
 * and enforces strict admin/berkant access rules.
 */

const DARS_API_URL = 'https://amasyaetas.com/dars/';
const DARS_API_KEY = 'etas_dars_sec_89234710';
const DEFAULT_ORG_ID = '13b8da90-27d1-440d-a8f4-eb50dadd6391';

const ADMIN_ID = '291129b0-b5be-447e-97e1-51c613446aa3';
const BERKANT_ID = '9c242e61-e15f-41b5-b1e6-60a02baed90a';

export const AUDIT_IGNORED_TABLES = new Set([
  'activity_logs',
  'user_login_logs',
  'credit_card_reminder_logs',
  'vehicle_reminder_logs',
  'uyap_sync_logs',
  'whatsapp_gateway_sessions',
]);

export const AUDIT_TABLE_LABELS: Record<string, string> = {
  ebs_checks: 'Çek & Senet İşlemleri',
  cekten_hesabi: 'Çekten & Takas Hesabı',
  credit_cards: 'Kredi Kartları',
  statements: 'Kredi Kartı Ekstreleri',
  transactions: 'Kredi Kartı Harcamaları',
  payments: 'Kredi Kartı Ödemeleri',
  cashbox_ana_kasa_reports: 'Ana Kasa Günlük Rapor',
  cashbox_giris_cikis_reports: 'Giriş Çıkış Raporu',
  cashbox_gunluk_hesap_reports: 'Günlük Hesap Raporu',
  main_cashbox_transactions: 'Ana Kasa Hareketleri',
  pos_reports: 'Günlük POS Takip',
  bank_accounts: 'Banka Hesapları',
  bank_transactions: 'Banka Hesap Hareketleri',
  efatura_kullanildi: 'E-Fatura Kullanıldı Takibi',
  vega_efatura_cache: 'E-Faturalar',
  vega_cariler: 'Muhasebe Cari Hesaplar',
  vega_cari_hareketler: 'Cari Hesap Hareketleri',
  vega_personel: 'Personel Kartları',
  vega_personel_hareketler: 'Personel Hareketleri',
  acik_mal_odemeleri: 'Açık Mal Ödemeleri',
  company_bills: 'Kurum Faturaları (Abone)',
  company_bill_invoices: 'Kurum Fatura Ödemeleri',
  vehicles: 'Araç Yönetimi',
  drivers: 'Şoför Yönetimi',
  traffic_fines: 'Trafik Cezaları',
  hgs_passages: 'HGS Geçişleri',
  vehicle_fuel_entries: 'Yakıt Takibi',
  vehicle_expenses: 'Araç Giderleri',
  sanayi_giderleri: 'Sanayi Giderleri',
  tenders: 'İhaleler',
  tender_documents: 'İhale Evrakları',
  ekap_candidates: 'EKAP İhale Adayları',
  ekap_scan_requests: 'EKAP Tarama Talepleri',
  kesim_listesi: 'Kesim Listesi',
  branch_details: 'Şubelerimiz',
  real_estates: 'Gayrimenkul Listesi',
  reconciliations: 'Dış Muhasebe Mutabakat',
  tax_declarations: 'Vergi Beyannameleri',
  legal_cases: 'Hukuk Dava Dosyaları',
  legal_hearings: 'Duruşma Takvimi',
  legal_documents: 'Hukuk Evrakları',
  calendar_notes: 'Takvim & Hatırlatmalar',
  module_documents: 'Evraklar & Belgeler',
  findeks_check_inquiries: 'Findeks Çek Sorgulama',
  findeks_settings: 'Findeks Ayarları',
  profiles: 'Kullanıcı Profilleri',
  organization_members: 'Kullanıcı Yetkileri',
  organization_invitations: 'Kullanıcı Davetleri',
  organizations: 'Şirket Bilgileri',
  staff_users: 'Kullanıcı & Şifre Yönetimi',
  whatsapp_chats: 'WhatsApp Sohbetleri',
  whatsapp_messages: 'WhatsApp Mesajları',
  whatsapp_tasks: 'WhatsApp Görevleri',
  whatsapp_group_rules: 'WhatsApp Kuralları',
  whatsapp_incoming_media: 'WhatsApp Belgeleri',
  export_document: 'Dışa Aktarma / İndirme',
  print_document: 'Yazdırma İşlemi',
  page_visit: 'Sayfa / Modül Gezinmesi',
  system_backup: 'Sistem Yedeği',
};

export const AUDIT_FIELD_LABELS: Record<string, string> = {
  amount: 'Tutar',
  current_amount: 'Güncel Tutar',
  paid_amount: 'Ödenen Tutar',
  current_debt: 'Güncel Borç',
  statement_debt: 'Ekstre Borcu',
  minimum_payment: 'Asgari Ödeme',
  remaining_debt: 'Kalan Borç',
  total_debt: 'Toplam Borç',
  limit: 'Kart Limiti',
  card_limit: 'Kart Limiti',
  available_limit: 'Kullanılabilir Limit',
  balance: 'Bakiye',
  total_amount: 'Toplam Tutar',
  price: 'Fiyat',
  unit_price: 'Birim Fiyat',
  check_no: 'Çek No',
  check_type: 'Çek Türü',
  document_type: 'Belge Türü',
  bank_name: 'Banka Adı',
  bank: 'Banka',
  bank_branch: 'Banka Şubesi',
  kesideci: 'Keşideci',
  creditor: 'Alacaklı / Cari',
  debtor: 'Borçlu',
  ciro_edilen: 'Ciro Edilen',
  tahsildar_banka: 'Tahsildar Banka',
  ozel_alan: 'Takas / Özel Alan',
  due_date: 'Vade / Son Ödeme Tarihi',
  issue_date: 'Düzenleme Tarihi',
  report_date: 'Rapor Tarihi',
  payment_date: 'Ödeme Tarihi',
  paid_at: 'Ödenme Zamanı',
  last_paid_at: 'Son Ödeme Zamanı',
  invoice_date: 'Fatura Tarihi',
  deadline_at: 'İhale Son Tarihi',
  date: 'Tarih',
  status: 'Durum',
  bill_status: 'Fatura Durumu',
  card_name: 'Kart Adı',
  cardName: 'Kart Adı',
  owner_name: 'Kart Sahibi',
  statement_day: 'Hesap Kesim Günü',
  due_day: 'Son Ödeme Günü',
  invoice_no: 'Fatura No',
  is_used: 'Kullanıldı Durumu',
  used_by: 'İşaretleyen Kullanıcı',
  company: 'Şirket',
  name: 'Ad / Başlık',
  full_name: 'Ad Soyad',
  title: 'Başlık',
  description: 'Açıklama',
  notes: 'Notlar',
  note: 'Not',
  content: 'İçerik',
  completed: 'Tamamlandı',
  category: 'Kategori',
  subscriber_no: 'Abone No',
  auto_payment: 'Otomatik Ödeme',
  auto_payment_bank: 'Otomatik Ödeme Bankası',
  payment_method: 'Ödeme Yöntemi',
  period: 'Dönem',
  plate: 'Plaka',
  brand: 'Marka',
  model: 'Model',
  year: 'Model Yılı',
  km: 'Kilometre',
  driver_name: 'Şoför Adı',
  phone: 'Telefon',
  institution: 'Kurum',
  tender_number: 'İhale Kayıt No (İKN)',
  cari_name: 'Cari Adı',
  cari_code: 'Cari Kodu',
  weight: 'Ağırlık (Kg)',
  quantity: 'Adet / Miktar',
  role: 'Yetki Rolü',
  active: 'Aktif Durumu',
  email: 'Kullanıcı / E-Posta',
  username: 'Kullanıcı Adı',
  file_name: 'Dosya Adı',
  module_name: 'Modül / Sayfa',
  page_path: 'Sayfa Adresi (URL)',
  previous_page: 'Önceki Sayfa',
  screen_id: 'Ekran Kodu',
  export_format: 'Dosya Formatı',
  front_rows: 'Ön Yüz Satırları',
  back_rows: 'Arka Sayfa Verileri',
  giris_rows: 'Giriş Hareketleri',
  cikis_rows: 'Çıkış Hareketleri',
  kasa_rows: 'Ana Kasa Hesapları',
  pos_rows: 'POS Satırları',
};

const CURRENCY_FIELDS = new Set([
  'amount',
  'current_amount',
  'paid_amount',
  'current_debt',
  'statement_debt',
  'minimum_payment',
  'remaining_debt',
  'total_debt',
  'limit',
  'card_limit',
  'available_limit',
  'balance',
  'total_amount',
  'price',
  'unit_price',
]);

let cachedClientIp: string | null = null;
let ipFetchPromise: Promise<string> | null = null;
let hooksInstalled = false;
let lastPrintAuditTs = 0;
let lastExportSignature = '';
let lastExportTs = 0;
let lastVisitedWebPath = '';
let lastVisitedWebTs = 0;

export interface ActiveAuditUser {
  id: string | null;
  name: string;
  email: string;
  role: string;
  rawRole: string;
  organizationId: string;
}

function normalizeAuditKey(val?: string | null): string {
  if (!val) return '';
  return String(val)
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/@.*$/, '')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, '');
}

/**
 * Strict whitelist check: ONLY the 'admin' and 'berkant' accounts pass.
 * No other staff member passes even if assigned an admin-like role.
 */
export function isStrictIdentityAdminOrBerkant(user?: {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  username?: string | null;
} | null): boolean {
  if (!user) return false;
  if (user.id === BERKANT_ID || user.id === ADMIN_ID) return true;

  const emailRaw = String(user.email || '').trim().toLowerCase();
  const keyEmail = normalizeAuditKey(user.email);
  const keyUser = normalizeAuditKey(user.username);
  const keyName = normalizeAuditKey(user.name);

  if (keyEmail === 'berkant' || keyUser === 'berkant' || keyName === 'berkant') {
    return true;
  }

  if (
    keyEmail === 'admin' ||
    keyUser === 'admin' ||
    keyName === 'admin' ||
    emailRaw === 'admin@dars.local' ||
    emailRaw === 'admin@ops360.local' ||
    emailRaw === 'admin@ets360.local'
  ) {
    return true;
  }

  return false;
}

export function getActiveAuditUser(): ActiveAuditUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('dars_cached_auth_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed) return null;
    return {
      id: parsed.id || null,
      name: parsed.name || parsed.email || 'Kullanıcı',
      email: parsed.email || parsed.username || 'kullanici',
      role: parsed.role || '',
      rawRole: parsed.rawRole || '',
      organizationId: parsed.organizationId || DEFAULT_ORG_ID,
    };
  } catch {
    return null;
  }
}

export function isCachedUserStrictAdminOrBerkant(): boolean {
  return isStrictIdentityAdminOrBerkant(getActiveAuditUser());
}

export async function getAuditClientIp(): Promise<string> {
  if (cachedClientIp) return cachedClientIp;
  if (ipFetchPromise) return ipFetchPromise;

  ipFetchPromise = (async () => {
    try {
      const res = await fetch('https://api.ipify.org?format=json', {
        signal: AbortSignal.timeout(2500),
      });
      const data = await res.json();
      if (data?.ip) {
        cachedClientIp = String(data.ip).trim();
        return cachedClientIp;
      }
    } catch {}

    try {
      const res = await fetch('https://www.cloudflare.com/cdn-cgi/trace', {
        signal: AbortSignal.timeout(2500),
      });
      const text = await res.text();
      const match = text.match(/ip=(.*)/);
      if (match?.[1]) {
        cachedClientIp = match[1].trim();
        return cachedClientIp;
      }
    } catch {}

    return 'Bilinmiyor';
  })().finally(() => {
    ipFetchPromise = null;
  });

  return ipFetchPromise;
}

export function getAuditDeviceInfo(): string {
  if (typeof window === 'undefined' || !navigator) return 'Web Tarayıcı';
  const ua = navigator.userAgent || '';
  let os = 'Masaüstü';
  let browser = 'Tarayıcı';

  if (ua.includes('Windows NT 10.0')) os = 'Windows 10/11';
  else if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('iPhone')) os = 'iPhone (iOS)';
  else if (ua.includes('iPad')) os = 'iPad (iOS)';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('Macintosh') || ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';

  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Google Chrome';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari';
  else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';

  return `${os} • ${browser}`;
}

export function resolveModuleLabelFromPathname(pathname?: string): string {
  const p = (pathname || (typeof window !== 'undefined' ? window.location.pathname : '') || '').toLowerCase();
  if (p.startsWith('/ana-kasa/giris-cikis')) return 'Ana Kasa — Giriş Çıkış';
  if (p.startsWith('/ana-kasa/gunluk-hesap')) return 'Ana Kasa — Günlük Hesap';
  if (p.startsWith('/ana-kasa/pos-cihazlari') || p.startsWith('/pos-cihazlari')) return 'Ana Kasa — POS Cihazları';
  if (p.startsWith('/ana-kasa/rapor') || p === '/ana-kasa') return 'Ana Kasa Günlük Rapor';
  if (p.startsWith('/pos')) return 'Günlük POS Takip';
  if (p.startsWith('/cekler/musteri')) return 'Müşteri Çekleri';
  if (p.startsWith('/cekler/takas')) return 'Takas Çekleri';
  if (p.startsWith('/cekler')) return 'Çek & Senet İşlemleri';
  if (p.startsWith('/finans/cekten-hesabi')) return 'Çekten & Takas Hesabı';
  if (p.startsWith('/finans/kredi-kartlari/ekstreler')) return 'Kredi Kartı Ekstreleri';
  if (p.startsWith('/finans/kredi-kartlari/yeni')) return 'Yeni Kredi Kartı Ekleme';
  if (/^\/finans\/kredi-kartlari\/[^/]+\/ekstreler/.test(p)) return 'Kredi Kartı Ekstre Detayı';
  if (/^\/finans\/kredi-kartlari\/[^/]+\/duzenle/.test(p)) return 'Kredi Kartı Düzenleme';
  if (/^\/finans\/kredi-kartlari\/[^/]+/.test(p)) return 'Kredi Kartı Detayı';
  if (p.startsWith('/finans/kredi-kartlari')) return 'Kredi Kartları';
  if (p.startsWith('/finans/ekstreler')) return 'Kredi Kartı Ekstreleri';
  if (p.startsWith('/finans/banka-hesap-hareketleri')) return 'Banka Hesap Hareketleri';
  if (p.startsWith('/finans/banka-hesaplari')) return 'Banka Hesapları';
  if (/^\/finans\/faturalar\/[^/]+/.test(p)) return 'Kurum Faturası Detayı';
  if (p.startsWith('/finans/faturalar')) return 'Kurum Faturaları';
  if (p.startsWith('/finans/cek-vade')) return 'Çek Vade Hesaplama';
  if (p.startsWith('/finans/pos-fark')) return 'POS Fark Hesaplama';
  if (p.startsWith('/finans/findeks')) return 'Findeks Risk & Çek';
  if (p.startsWith('/e-fatura/etik')) return 'Etik E-Fatura';
  if (p.startsWith('/e-fatura/marif')) return 'Marif E-Fatura';
  if (p.startsWith('/muhasebe/cariler')) return 'Muhasebe Cari Hesaplar';
  if (p.startsWith('/muhasebe/stoklar')) return 'Muhasebe Stoklar';
  if (p.startsWith('/muhasebe/vega-son-islemler')) return 'Vega Son İşlemler';
  if (p.startsWith('/muhasebe/acik-mal') || p.startsWith('/kesim-listesi/acik-mal')) return 'Açık Mal Ödemeleri';
  if (p.startsWith('/muhasebe/personel')) return 'Personel Muhasebesi';
  if (p.startsWith('/muhasebe')) return 'Muhasebe';
  if (p.startsWith('/arac-yonetimi/yakit')) return 'Araç — Yakıt Takibi';
  if (p.startsWith('/arac-yonetimi/sanayi')) return 'Araç — Sanayi Giderleri';
  if (p.startsWith('/arac-yonetimi/trafik-cezalari')) return 'Araç — Trafik Cezaları';
  if (p.startsWith('/arac-yonetimi/hgs')) return 'Araç — HGS & Cezalar';
  if (p.startsWith('/arac-yonetimi/soforler')) return 'Araç — Şoför Yönetimi';
  if (p.startsWith('/arac-yonetimi/guncel-fiyat') || p.startsWith('/arac-yonetimi/arac-listesi')) return 'Araç — Güncel Fiyat Listesi';
  if (p.startsWith('/arac-yonetimi/yeni')) return 'Yeni Araç Ekleme';
  if (/^\/arac-yonetimi\/[^/]+/.test(p)) return 'Araç Detayı';
  if (p.startsWith('/arac-yonetimi')) return 'Araç Yönetimi';
  if (p.startsWith('/kesim-listesi/cari')) return 'Kesim Listesi — Cari Döküm';
  if (p.startsWith('/kesim-listesi')) return 'Kesim Listesi';
  if (p.startsWith('/ihaleler/dogrudan-temin')) return 'İhaleler — Doğrudan Temin';
  if (p.startsWith('/ihaleler/mektup-listesi')) return 'İhaleler — Teminat Mektupları';
  if (p.startsWith('/ihaleler')) return 'İhaleler';
  if (p.startsWith('/subeler/')) {
    const branchKey = p.split('/')[2] || '';
    const branchNames: Record<string, string> = {
      merkez: 'Merkez Şube',
      merzifon: 'Merzifon Şube',
      ilkadim: 'İlkadım Şube',
      atakum: 'Atakum Şube',
      sucukhane: 'Sucukhane Şube',
      depo: 'Depo Şube',
    };
    return `Şubelerimiz — ${branchNames[branchKey] || branchKey.toUpperCase()}`;
  }
  if (p.startsWith('/subeler')) return 'Şubelerimiz';
  if (p.startsWith('/gayrimenkul')) return 'Gayrimenkul Listesi';
  if (p.startsWith('/dis-muhasebe/beyannameler')) return 'Dış Muhasebe — Beyannameler';
  if (p.startsWith('/dis-muhasebe/mutabakatlar')) return 'Dış Muhasebe — Mutabakatlar';
  if (p.startsWith('/dis-muhasebe/mizan')) return 'Dış Muhasebe — Mizan';
  if (p.startsWith('/dis-muhasebe')) return 'Dış Muhasebe — Veri Gönderimi';
  if (p.startsWith('/hukuk/takvim')) return 'Hukuk — Duruşma Takvimi';
  if (p.startsWith('/hukuk/uyap')) return 'Hukuk — UYAP Senkron';
  if (p.startsWith('/hukuk/avukatlar')) return 'Hukuk — Avukatlar';
  if (p.startsWith('/hukuk')) return 'Hukuk — Dava Dosyaları';
  if (p.startsWith('/raporlama')) return 'Raporlama';
  if (p.startsWith('/ay-sonu')) return 'Ay Sonu';
  if (p.startsWith('/takvim')) return 'Takvim';
  if (p.startsWith('/ai-asistan')) return 'AI Asistan';
  if (p.startsWith('/bildirimler')) return 'Bildirimler';
  if (p.startsWith('/whatsapp')) return 'WhatsApp Operasyon';
  if (p.startsWith('/belgeler') || p.startsWith('/evraklar')) return 'Evraklar';
  if (p.startsWith('/kullanicilar') || p.startsWith('/ayarlar/kullanicilar')) return 'Kullanıcı Yönetimi';
  if (p.startsWith('/aktivite-gunlugu')) return 'Aktivite Günlüğü';
  if (p.startsWith('/sifre-degistir')) return 'Şifre Değiştirme';
  if (p.startsWith('/ayarlar/yedekler')) return 'Ayarlar — Sistem Yedekleri';
  if (p.startsWith('/ayarlar')) return 'Ayarlar';
  if (p.startsWith('/dashboard') || p === '/') return 'Dashboard (Ana Sayfa)';
  return `Web Sayfası (${p})`;
}

export function formatMoneyTry(val: any): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? '—');
  return (
    num.toLocaleString('tr-TR', {
      minimumFractionDigits: num % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }) + ' ₺'
  );
}

export function formatDateTrShort(val: any): string {
  if (!val) return '';
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return s;
}

export function formatAuditFieldValue(field: string, val: any): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Evet' : 'Hayır';
  if ((field.startsWith('is_') || field === 'completed' || field === 'active' || field === 'auto_payment') && (val === 1 || val === '1' || val === 0 || val === '0')) {
    return val === 1 || val === '1' ? 'Evet' : 'Hayır';
  }
  if (CURRENCY_FIELDS.has(field) && (typeof val === 'number' || (typeof val === 'string' && val.trim() !== '' && !Number.isNaN(Number(val))))) {
    return formatMoneyTry(val);
  }
  if ((field.endsWith('_date') || field === 'date') && typeof val === 'string') {
    return formatDateTrShort(val);
  }
  if (Array.isArray(val)) {
    return `${val.length} satır / öğe`;
  }
  if (typeof val === 'object') {
    const keys = Object.keys(val);
    if (keys.length === 0) return 'Boş nesne';
    const preview = keys
      .slice(0, 4)
      .map((k) => `${AUDIT_FIELD_LABELS[k] || k}: ${ typeof val[k] === 'object' ? '...' : String(val[k]) }`)
      .join(', ');
    return keys.length > 4 ? `${preview} (+${keys.length - 4} alan)` : preview;
  }
  return String(val);
}

export function getAuditTableLabel(tableName?: string | null): string {
  if (!tableName) return 'Sistem';
  return AUDIT_TABLE_LABELS[tableName] || tableName;
}

export function getAuditFieldLabel(fieldName: string): string {
  return AUDIT_FIELD_LABELS[fieldName] || fieldName;
}

export function computeRecordChanges(
  oldData?: Record<string, any> | null,
  newData?: Record<string, any> | null
): Array<{ field: string; label: string; oldVal: string; newVal: string }> {
  const o = oldData && typeof oldData === 'object' ? oldData : {};
  const n = newData && typeof newData === 'object' ? newData : {};
  const allKeys = Array.from(new Set([...Object.keys(o), ...Object.keys(n)]));
  const ignored = new Set(['id', 'organization_id', 'created_at', 'updated_at', '_audit_meta']);
  const changes: Array<{ field: string; label: string; oldVal: string; newVal: string }> = [];

  for (const key of allKeys) {
    if (ignored.has(key)) continue;
    const rawOld = o[key];
    const rawNew = n[key];

    // Normalize '0'/'1' vs boolean equivalents so false-positive diffs aren't shown
    const normOld = rawOld === '0' ? false : rawOld === '1' ? true : rawOld;
    const normNew = rawNew === '0' ? false : rawNew === '1' ? true : rawNew;

    if (JSON.stringify(normOld ?? null) !== JSON.stringify(normNew ?? null)) {
      changes.push({
        field: key,
        label: getAuditFieldLabel(key),
        oldVal: formatAuditFieldValue(key, rawOld),
        newVal: formatAuditFieldValue(key, rawNew),
      });
    }
  }
  return changes;
}

/**
 * Generates a rich, human-readable Turkish summary for any audit log entry.
 */
export function buildAuditSummary(
  tableName: string,
  actionType: string,
  oldData?: Record<string, any> | null,
  newData?: Record<string, any> | null,
  existingSummary?: string | null
): string {
  if (existingSummary && existingSummary.trim()) return existingSummary.trim();

  const ref = (newData && Object.keys(newData).length > 0 ? newData : oldData) || {};
  const actionVerb =
    actionType === 'INSERT'
      ? 'eklendi'
      : actionType === 'DELETE'
      ? 'silindi'
      : actionType === 'EXPORT'
      ? 'dışa aktarıldı / indirildi'
      : actionType === 'PRINT'
      ? 'yazdırıldı'
      : 'güncellendi';

  if (tableName === 'page_visit') {
    const mod = ref.module_name || 'Sayfa';
    const prev = ref.previous_page ? `${ref.previous_page} → ` : '';
    return `${prev}${mod} sayfasını görüntüledi`;
  }

  if (tableName === 'export_document') {
    const file = ref.file_name || ref.title || 'Dosya';
    const mod = ref.module_name ? `${ref.module_name} modülünden ` : '';
    return `${mod}"${file}" dosyası indirildi`;
  }

  if (tableName === 'print_document') {
    const mod = ref.module_name || 'Sayfa';
    const detail = ref.title ? ` (${ref.title})` : '';
    return `${mod} ekranında yazdırma işlemi yapıldı${detail}`;
  }

  if (tableName === 'ebs_checks') {
    const no = ref.check_no ? `#${ref.check_no} nolu ` : '';
    const party = ref.creditor || ref.kesideci || ref.debtor || '';
    const bank = ref.bank_name ? ` (${ref.bank_name})` : '';
    const amt = ref.amount ? ` — ${formatMoneyTry(ref.amount)}` : '';
    if (actionType === 'UPDATE' && oldData && newData) {
      if (oldData.ozel_alan !== newData.ozel_alan && String(newData.ozel_alan || '').toUpperCase().includes('TAKAS')) {
        return `${no}${party}${bank} çeki${amt} Takas durumuna taşındı (${oldData.ozel_alan || 'Yok'} → ${newData.ozel_alan})`;
      }
      if (oldData.status !== newData.status && newData.status) {
        return `${no}${party}${bank} çek durumu değiştirildi${amt}: ${oldData.status || '—'} → ${newData.status}`;
      }
    }
    return `${no}${party}${bank} çek kaydı ${actionVerb}${amt}`.trim();
  }

  if (tableName === 'credit_cards') {
    const cardTitle = ref.card_name || ref.cardName || ref.bank || 'Kredi Kartı';
    if (actionType === 'UPDATE' && oldData && newData && oldData.current_debt !== undefined && newData.current_debt !== undefined && Number(oldData.current_debt) !== Number(newData.current_debt)) {
      return `${cardTitle} borç bilgisi güncellendi: ${formatMoneyTry(oldData.current_debt)} → ${formatMoneyTry(newData.current_debt)}`;
    }
    return `${cardTitle} kart kaydı ${actionVerb}`;
  }

  if (tableName === 'payments') {
    const amt = ref.amount ? formatMoneyTry(ref.amount) : '';
    const desc = ref.description || ref.notes || 'Kredi kartı ödemesi';
    return `${desc} ${actionVerb}${amt ? ` (${amt})` : ''}`;
  }

  if (tableName === 'statements') {
    const period = ref.period || formatDateTrShort(ref.due_date) || '';
    const debt = ref.statement_debt ?? ref.remaining_debt ?? ref.amount;
    return `Kredi kartı ekstresi ${period ? `(${period}) ` : ''}${actionVerb}${debt !== undefined ? ` — ${formatMoneyTry(debt)}` : ''}`;
  }

  if (tableName === 'efatura_kullanildi') {
    const inv = ref.invoice_no || ref.id || 'Fatura';
    const isUsed = ref.is_used === true || ref.is_used === 1 || ref.is_used === '1' || actionType === 'INSERT';
    if (actionType === 'DELETE' || !isUsed) {
      return `${inv} nolu E-Fatura "Kullanılmadı" durumuna alındı`;
    }
    return `${inv} nolu E-Fatura "Kullanıldı" olarak işaretlendi`;
  }

  if (
    tableName === 'cashbox_ana_kasa_reports' ||
    tableName === 'cashbox_giris_cikis_reports' ||
    tableName === 'cashbox_gunluk_hesap_reports' ||
    tableName === 'pos_reports'
  ) {
    const dt = formatDateTrShort(ref.report_date || ref.date);
    const label = getAuditTableLabel(tableName);
    return `${dt ? `${dt} tarihli ` : ''}${label} verisi ${actionVerb}`;
  }

  if (tableName === 'company_bills' || tableName === 'company_bill_invoices') {
    const title = ref.name || ref.invoice_no || ref.subscriber_no || getAuditTableLabel(tableName);
    const amt = ref.current_amount ?? ref.amount ?? ref.paid_amount;
    const st = ref.bill_status || ref.status;
    return `${title} kaydı ${actionVerb}${st ? ` (Durum: ${st})` : ''}${amt ? ` — ${formatMoneyTry(amt)}` : ''}`;
  }

  if (tableName === 'calendar_notes') {
    const dt = formatDateTrShort(ref.date);
    const txt = String(ref.content || ref.title || 'Takvim notu').slice(0, 60);
    return `${dt ? `${dt} tarihli ` : ''}takvim notu ${actionVerb}: "${txt}"`;
  }

  if (tableName === 'vehicles' || tableName === 'traffic_fines' || tableName === 'hgs_passages' || tableName === 'vehicle_fuel_entries' || tableName === 'sanayi_giderleri') {
    const plate = ref.plate ? `${ref.plate} plakalı ` : '';
    const amt = ref.amount || ref.total_amount ? ` (${formatMoneyTry(ref.amount || ref.total_amount)})` : '';
    return `${plate}${getAuditTableLabel(tableName)} kaydı ${actionVerb}${amt}`;
  }

  if (tableName === 'tenders' || tableName === 'ekap_candidates') {
    const title = ref.title || ref.tender_number || ref.institution || 'İhale';
    return `"${String(title).slice(0, 65)}" ihale kaydı ${actionVerb}`;
  }

  if (tableName === 'kesim_listesi') {
    const cari = ref.cari_name || ref.name || ref.customer_name || '';
    const amt = ref.total_amount || ref.amount ? ` (${formatMoneyTry(ref.total_amount || ref.amount)})` : '';
    return `${cari ? `${cari} — ` : ''}Kesim listesi kaydı ${actionVerb}${amt}`;
  }

  if (tableName === 'staff_users' || tableName === 'profiles' || tableName === 'organization_members') {
    const target = ref.full_name || ref.name || ref.email || ref.username || 'Kullanıcı';
    return `Kullanıcı / yetki işlemi (${target}) ${actionVerb}`;
  }

  if (ref._batch_count) {
    return `${getAuditTableLabel(tableName)} modülünde toplu işlem yapıldı (${ref._batch_count} kayıt)`;
  }

  const fallbackLabel =
    ref.title ||
    ref.name ||
    ref.full_name ||
    ref.cari_name ||
    ref.invoice_no ||
    ref.check_no ||
    ref.plate ||
    ref.file_name ||
    '';
  const changes = actionType === 'UPDATE' ? computeRecordChanges(oldData, newData) : [];
  const diffHint =
    changes.length > 0
      ? ` (${changes
          .slice(0, 2)
          .map((c) => `${c.label}: ${c.oldVal} → ${c.newVal}`)
          .join(', ')})`
      : '';

  return `${getAuditTableLabel(tableName)}${fallbackLabel ? ` — "${String(fallbackLabel).slice(0, 50)}"` : ''} kaydı ${actionVerb}${diffHint}`;
}

export function isSystemSyncLog(log: {
  platform?: string | null;
  user_email?: string | null;
  user_name?: string | null;
}): boolean {
  if (log.platform === 'system') return true;
  const u = `${log.user_email || ''} ${log.user_name || ''}`.toLowerCase();
  return u.includes('sync') || u.includes('sistem /') || u.includes('otomatik');
}

export function inferLogPlatform(log: {
  platform?: string | null;
  device_info?: string | null;
  user_email?: string | null;
  user_name?: string | null;
}): 'web' | 'mobile' | 'system' {
  if (isSystemSyncLog(log)) return 'system';
  const p = String(log.platform || '').toLowerCase().trim();
  if (p === 'mobile' || p === 'mobil' || p === 'ios') return 'mobile';
  const dev = String(log.device_info || '').toLowerCase();
  if (dev.includes('dars mobil') || dev.includes('mobil uygulama')) return 'mobile';
  if (p === 'web') return 'web';
  return 'web';
}

/**
 * Directly posts an audit log entry to the MySQL backend without re-triggering DarsQueryBuilder.
 */
export async function recordAuditEvent(params: {
  action_type: 'INSERT' | 'UPDATE' | 'DELETE' | 'EXPORT' | 'PRINT' | 'VIEW';
  table_name: string;
  record_id?: string | null;
  old_data?: Record<string, any> | null;
  new_data?: Record<string, any> | null;
  summary?: string | null;
  platform?: 'web' | 'mobile' | 'system';
  explicit_user?: {
    id?: string | null;
    email?: string | null;
    name?: string | null;
    organizationId?: string | null;
  } | null;
}): Promise<void> {
  try {
    if (AUDIT_IGNORED_TABLES.has(params.table_name)) return;

    const activeUser = params.explicit_user || getActiveAuditUser();
    // If there is no logged-in user in browser session (e.g. pre-login background check), skip noisy anon logs
    if (!activeUser?.email && params.platform !== 'system') return;

    // For UPDATE, skip if no real business field changed
    if (params.action_type === 'UPDATE' && params.old_data && params.new_data) {
      const diffs = computeRecordChanges(params.old_data, params.new_data);
      if (diffs.length === 0 && !params.summary) return;
    }

    const ip = await getAuditClientIp();
    const device = getAuditDeviceInfo();
    const platform = params.platform || 'web';
    const summary = buildAuditSummary(
      params.table_name,
      params.action_type,
      params.old_data,
      params.new_data,
      params.summary
    );

    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'log_' + Math.random().toString(36).slice(2) + Date.now().toString(36);

    const payload = {
      action: 'rest_insert',
      table: 'activity_logs',
      data: {
        id,
        organization_id: activeUser?.organizationId || DEFAULT_ORG_ID,
        user_id: activeUser?.id || null,
        user_email: activeUser?.email || 'Sistem',
        user_name: activeUser?.name || activeUser?.email || 'Sistem',
        action_type: params.action_type,
        table_name: params.table_name,
        record_id: String(params.record_id || params.new_data?.id || params.old_data?.id || id),
        old_data: params.old_data || null,
        new_data: params.new_data || null,
        platform,
        ip_address: ip,
        device_info: device,
        summary,
        created_at: new Date().toISOString(),
      },
    };

    await fetch(DARS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-DARS-KEY': DARS_API_KEY,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.warn('[DARS Audit] Log yazılamadı:', err);
  }
}

export function recordPageVisitAudit(
  pathname: string,
  explicitUser?: { id?: string | null; email?: string | null; name?: string | null; organizationId?: string | null } | null
): void {
  if (!pathname) return;
  const cleanPath = pathname.trim();
  const lower = cleanPath.toLowerCase();

  // Skip login route, redirect-only parent prefixes, and self-inspection of /aktivite-gunlugu
  if (
    lower === '/login' ||
    lower === '/finans' ||
    lower === '/dis-muhasebe' ||
    lower === '/hukuk' ||
    lower === '/ana-kasa' ||
    lower.startsWith('/aktivite-gunlugu')
  ) {
    return;
  }

  const normalizedPath = lower === '/' ? '/dashboard' : cleanPath;
  const now = Date.now();
  if (normalizedPath === lastVisitedWebPath && now - lastVisitedWebTs < 15000) {
    return;
  }

  const prevLabel = lastVisitedWebPath ? resolveModuleLabelFromPathname(lastVisitedWebPath) : null;
  const moduleName = resolveModuleLabelFromPathname(normalizedPath);
  lastVisitedWebPath = normalizedPath;
  lastVisitedWebTs = now;

  void recordAuditEvent({
    action_type: 'VIEW',
    table_name: 'page_visit',
    record_id: normalizedPath,
    new_data: {
      module_name: moduleName,
      page_path: normalizedPath,
      ...(prevLabel && prevLabel !== moduleName ? { previous_page: prevLabel } : {}),
    },
    summary:
      prevLabel && prevLabel !== moduleName
        ? `${prevLabel} → ${moduleName} sayfasına geçiş yaptı`
        : `${moduleName} sayfasını görüntüledi`,
    platform: 'web',
    explicit_user: explicitUser || undefined,
  });
}

export function recordExportAudit(fileName: string, format?: string, customModule?: string): void {
  const now = Date.now();
  const moduleName = customModule || resolveModuleLabelFromPathname();
  const sig = `${moduleName}::${fileName}`;
  if (sig === lastExportSignature && now - lastExportTs < 2500) return;
  lastExportSignature = sig;
  lastExportTs = now;

  const ext = format || (fileName.includes('.') ? fileName.split('.').pop()?.toUpperCase() : 'DOSYA') || 'DOSYA';
  void recordAuditEvent({
    action_type: 'EXPORT',
    table_name: 'export_document',
    record_id: fileName,
    new_data: {
      file_name: fileName,
      export_format: ext,
      module_name: moduleName,
    },
    summary: `${moduleName} ekranından "${fileName}" (${ext}) dosyası indirildi`,
    platform: 'web',
  });
}

export function recordPrintAudit(customTitle?: string, customModule?: string): void {
  const now = Date.now();
  if (now - lastPrintAuditTs < 3000) return;
  lastPrintAuditTs = now;

  const moduleName = customModule || resolveModuleLabelFromPathname();
  void recordAuditEvent({
    action_type: 'PRINT',
    table_name: 'print_document',
    record_id: moduleName,
    new_data: {
      module_name: moduleName,
      title: customTitle || document?.title || moduleName,
    },
    summary: `${moduleName} ekranında yazdırma çıktısı alındı${customTitle ? ` (${customTitle})` : ''}`,
    platform: 'web',
  });
}

/**
 * Installs browser-wide hooks for file downloads (<a download>, XLSX.writeFile, XML/CSV/Backup)
 * and print actions (window.print, beforeprint, official e-Fatura PDF views).
 */
export function installGlobalWebAuditHooks(): void {
  if (hooksInstalled || typeof window === 'undefined') return;
  hooksInstalled = true;

  // 1. Intercept programmatic & user-clicked <a download="..."> downloads (catches XLSX.writeFile, XML, CSV, JSON backups)
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (...args: any[]) {
    try {
      const dl = this.getAttribute('download') || this.download;
      const href = this.getAttribute('href') || this.href || '';
      if (dl) {
        recordExportAudit(dl);
      } else if (href && (href.includes('get_invoice_pdf') || /\.(xlsx|xls|pdf|xml|csv)(\?|$)/i.test(href))) {
        const invMatch = href.match(/invoice_no=([^&]+)/i);
        const name = invMatch ? `${decodeURIComponent(invMatch[1])}.pdf` : href.split('/').pop()?.split('?')[0] || 'Belge';
        recordExportAudit(name);
      }
    } catch {}
    return origAnchorClick.apply(this, args as any);
  };

  document.addEventListener(
    'click',
    (e) => {
      try {
        const target = e.target as HTMLElement | null;
        const anchor = target?.closest?.('a') as HTMLAnchorElement | null;
        if (!anchor) return;
        const dl = anchor.getAttribute('download');
        const href = anchor.getAttribute('href') || '';
        if (dl) {
          recordExportAudit(dl);
        } else if (href && (href.includes('get_invoice_pdf') || /\.(xlsx|xls|pdf|xml|csv)(\?|$)/i.test(href))) {
          const invMatch = href.match(/invoice_no=([^&]+)/i);
          const name = invMatch ? `${decodeURIComponent(invMatch[1])}.pdf` : href.split('/').pop()?.split('?')[0] || 'Belge';
          recordExportAudit(name);
        }
      } catch {}
    },
    true
  );

  // 2. Intercept window.open for official e-Fatura PDF viewer / popup print windows
  const origWindowOpen = window.open;
  window.open = function (url?: string | URL, target?: string, features?: string) {
    const win = origWindowOpen.call(window, url as any, target, features);
    try {
      const urlStr = url ? String(url) : '';
      if (urlStr.includes('get_invoice_pdf')) {
        const invMatch = urlStr.match(/invoice_no=([^&]+)/i);
        const compMatch = urlStr.match(/company=([^&]+)/i);
        const invNo = invMatch ? decodeURIComponent(invMatch[1]) : 'E-Fatura';
        const comp = compMatch ? decodeURIComponent(compMatch[1]).toUpperCase() : '';
        recordExportAudit(`${invNo}.pdf`, 'PDF', comp ? `${comp} E-Fatura` : undefined);
      } else if (win && (!urlStr || urlStr === 'about:blank')) {
        // Popup print window (used by Checks, Cashbox, Invoices custom print templates)
        try {
          const origPopupPrint = win.print;
          if (typeof origPopupPrint === 'function') {
            win.print = function () {
              recordPrintAudit();
              return origPopupPrint.apply(win);
            };
          }
        } catch {}
      }
    } catch {}
    return win;
  };

  // 3. Intercept main window.print & beforeprint
  const origPrint = window.print;
  if (typeof origPrint === 'function') {
    window.print = function () {
      recordPrintAudit();
      return origPrint.apply(window);
    };
  }
  window.addEventListener('beforeprint', () => {
    recordPrintAudit();
  });
}
