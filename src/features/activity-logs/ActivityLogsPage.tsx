import { useState, useEffect, useMemo, useCallback } from 'react';
import { Navigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  History,
  Search,
  RefreshCw,
  Eye,
  Plus,
  Edit,
  Trash2,
  Calendar,
  FileText,
  ArrowRight,
  AlertCircle,
  Globe,
  Laptop,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  Download,
  Printer,
  Users,
  Layers,
  LogOut,
  Clock,
  Filter,
  Bot,
  Compass,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Modal } from '../../components/ui/Modal';
import { useAuth, isStrictAdminOrBerkant } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../lib/toast';
import {
  AUDIT_TABLE_LABELS,
  buildAuditSummary,
  computeRecordChanges,
  formatAuditFieldValue,
  getAuditFieldLabel,
  getAuditTableLabel,
  inferLogPlatform,
  isSystemSyncLog,
} from '../../lib/auditLogger';

interface AuditLog {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  user_email: string | null;
  user_name?: string | null;
  action_type: 'INSERT' | 'UPDATE' | 'DELETE' | 'EXPORT' | 'PRINT' | string;
  table_name: string;
  record_id: string;
  old_data: Record<string, any> | null;
  new_data: Record<string, any> | null;
  platform?: string | null;
  ip_address?: string | null;
  device_info?: string | null;
  summary?: string | null;
  created_at: string;
}

interface LoginLog {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  user_email: string;
  user_name: string | null;
  ip_address: string | null;
  device_info: string | null;
  user_agent: string | null;
  status: 'success' | 'failed' | string;
  event_type?: 'login' | 'session_resume' | 'logout' | 'failed_login' | string | null;
  platform?: string | null;
  created_at: string;
}

type PlatformScope = 'web' | 'mobile' | 'all';
type MainTab = 'unified' | 'page_visits' | 'audit_logs' | 'login_logs' | 'user_summary';

const ACTION_META: Record<
  string,
  { label: string; cls: string; icon: typeof Plus }
> = {
  INSERT: {
    label: 'Yeni Kayıt',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: Plus,
  },
  UPDATE: {
    label: 'Güncelleme',
    cls: 'bg-blue-50 text-blue-700 border-blue-200',
    icon: Edit,
  },
  DELETE: {
    label: 'Silme',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: Trash2,
  },
  EXPORT: {
    label: 'İndirme / Dışa Aktarma',
    cls: 'bg-violet-50 text-violet-700 border-violet-200',
    icon: Download,
  },
  PRINT: {
    label: 'Yazdırma',
    cls: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Printer,
  },
  VIEW: {
    label: 'Sayfa Gezinmesi',
    cls: 'bg-teal-50 text-teal-700 border-teal-200',
    icon: Compass,
  },
};

function getLoginEventMeta(log: LoginLog) {
  if (log.status === 'failed' || log.event_type === 'failed_login') {
    return {
      label: 'Hatalı Şifre Denemesi',
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
      icon: XCircle,
    };
  }
  if (log.event_type === 'logout') {
    return {
      label: 'Çıkış Yapıldı',
      cls: 'bg-slate-100 text-slate-700 border-slate-300',
      icon: LogOut,
    };
  }
  if (log.event_type === 'session_resume') {
    return {
      label: 'Oturum Başlangıcı',
      cls: 'bg-sky-50 text-sky-700 border-sky-200',
      icon: Clock,
    };
  }
  return {
    label: 'Şifre ile Giriş',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  };
}

function formatDateTimeTr(dateStr?: string | null): string {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(dateStr);
  }
}

function getTodayIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cleanUserDisplay(name?: string | null, email?: string | null): string {
  if (name && name.trim()) return name.trim();
  if (!email) return 'Bilinmiyor';
  return email.replace(/@(dars|ops360|ets360)\.local$/i, '').trim();
}

export function ActivityLogsPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  // Strict security gate: ONLY 'admin' and 'berkant'
  const hasAccess = useMemo(() => isStrictAdminOrBerkant(user), [user]);

  // Platform Scope: Default 'web' on Web portal, with optional tabs for 'mobile' and 'all'
  const [platformScope, setPlatformScope] = useState<PlatformScope>('web');
  const [showSystemSyncs, setShowSystemSyncs] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>('unified');

  // Raw datasets
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>([]);
  const [loading, setLoading] = useState(true);

  // Shared / Active Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserFilter, setSelectedUserFilter] = useState('all');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [loginStatusFilter, setLoginStatusFilter] = useState<'all' | 'success' | 'failed' | 'logout'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Detail & Cleanup Modals
  const [selectedAuditLog, setSelectedAuditLog] = useState<AuditLog | null>(null);
  const [selectedLoginLog, setSelectedLoginLog] = useState<LoginLog | null>(null);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);

  const fetchAllLogs = useCallback(async () => {
    if (!hasAccess) return;
    setLoading(true);
    try {
      const [auditRes, loginRes] = await Promise.all([
        supabase
          .from('activity_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(2000),
        supabase
          .from('user_login_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1500),
      ]);

      if (!auditRes.error && Array.isArray(auditRes.data)) {
        setAuditLogs(auditRes.data as AuditLog[]);
      }
      if (!loginRes.error && Array.isArray(loginRes.data)) {
        setLoginLogs(loginRes.data as LoginLog[]);
      }
    } catch (err) {
      console.error('Günlük kayıtları yüklenemedi:', err);
      notify('Aktivite günlükleri yüklenirken bir hata oluştu.', 'error');
    } finally {
      setLoading(false);
    }
  }, [hasAccess, notify]);

  useEffect(() => {
    if (hasAccess) {
      void fetchAllLogs();
    }
  }, [hasAccess, fetchAllLogs]);

  const handleCopyIp = (ip: string) => {
    navigator.clipboard.writeText(ip);
    setCopiedIp(ip);
    setTimeout(() => setCopiedIp(null), 1800);
  };

  // Platform counts (for header switcher badges)
  const platformCounts = useMemo(() => {
    let webCount = 0;
    let mobileCount = 0;
    let systemCount = 0;

    for (const a of auditLogs) {
      const p = inferLogPlatform(a);
      if (p === 'system') systemCount++;
      else if (p === 'mobile') mobileCount++;
      else webCount++;
    }
    for (const l of loginLogs) {
      const p = inferLogPlatform(l);
      if (p === 'mobile') mobileCount++;
      else webCount++;
    }
    return {
      web: webCount,
      mobile: mobileCount,
      all: webCount + mobileCount + (showSystemSyncs ? systemCount : 0),
      system: systemCount,
    };
  }, [auditLogs, loginLogs, showSystemSyncs]);

  // Distinct Users list for dropdown filter
  const availableUsers = useMemo(() => {
    const map = new Map<string, string>();
    const add = (email?: string | null, name?: string | null, isSys?: boolean) => {
      if (isSys && !showSystemSyncs) return;
      const key = (email || name || '').toLowerCase().trim().replace(/@.*$/, '');
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, cleanUserDisplay(name, email));
      }
    };
    auditLogs.forEach((a) => add(a.user_email, a.user_name, isSystemSyncLog(a)));
    loginLogs.forEach((l) => add(l.user_email, l.user_name, false));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'tr'));
  }, [auditLogs, loginLogs, showSystemSyncs]);

  // Distinct Modules list (merges observed tables + known labels)
  const availableModules = useMemo(() => {
    const map = new Map<string, string>();
    Object.entries(AUDIT_TABLE_LABELS).forEach(([k, v]) => map.set(k, v));
    auditLogs.forEach((a) => {
      if (a.table_name && !map.has(a.table_name)) {
        map.set(a.table_name, getAuditTableLabel(a.table_name));
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'tr'));
  }, [auditLogs]);

  // Filtered Audit Logs
  const filteredAuditLogs = useMemo(() => {
    const q = searchQuery.toLocaleLowerCase('tr').trim();
    return auditLogs.filter((log) => {
      const isSys = isSystemSyncLog(log);
      if (isSys && !showSystemSyncs) return false;

      const plat = inferLogPlatform(log);
      if (!isSys) {
        if (platformScope === 'web' && plat !== 'web') return false;
        if (platformScope === 'mobile' && plat !== 'mobile') return false;
      } else if (platformScope === 'mobile') {
        return false;
      }

      if (selectedUserFilter !== 'all') {
        const uKey = (log.user_email || log.user_name || '').toLowerCase().trim().replace(/@.*$/, '');
        if (uKey !== selectedUserFilter) return false;
      }

      if (moduleFilter !== 'all' && log.table_name !== moduleFilter) {
        return false;
      }

      if (actionFilter !== 'all' && log.action_type !== actionFilter) {
        return false;
      }

      const logDate = (log.created_at || '').slice(0, 10);
      if (startDate && logDate < startDate) return false;
      if (endDate && logDate > endDate) return false;

      if (q) {
        const summary = buildAuditSummary(log.table_name, log.action_type, log.old_data, log.new_data, log.summary);
        const hay = `${log.user_name || ''} ${log.user_email || ''} ${getAuditTableLabel(log.table_name)} ${summary} ${log.record_id || ''} ${log.ip_address || ''} ${JSON.stringify(log.new_data || '')} ${JSON.stringify(log.old_data || '')}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    auditLogs,
    showSystemSyncs,
    platformScope,
    selectedUserFilter,
    moduleFilter,
    actionFilter,
    startDate,
    endDate,
    searchQuery,
  ]);

  // Filtered Login Logs
  const filteredLoginLogs = useMemo(() => {
    const q = searchQuery.toLocaleLowerCase('tr').trim();
    return loginLogs.filter((log) => {
      const plat = inferLogPlatform(log);
      if (platformScope === 'web' && plat !== 'web') return false;
      if (platformScope === 'mobile' && plat !== 'mobile') return false;

      if (selectedUserFilter !== 'all') {
        const uKey = (log.user_email || log.user_name || '').toLowerCase().trim().replace(/@.*$/, '');
        if (uKey !== selectedUserFilter) return false;
      }

      if (loginStatusFilter === 'failed' && log.status !== 'failed') return false;
      if (loginStatusFilter === 'logout' && log.event_type !== 'logout') return false;
      if (loginStatusFilter === 'success' && (log.status !== 'success' || log.event_type === 'logout')) return false;

      const logDate = (log.created_at || '').slice(0, 10);
      if (startDate && logDate < startDate) return false;
      if (endDate && logDate > endDate) return false;

      if (q) {
        const hay = `${log.user_name || ''} ${log.user_email || ''} ${log.ip_address || ''} ${log.device_info || ''} ${log.event_type || ''}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    loginLogs,
    platformScope,
    selectedUserFilter,
    loginStatusFilter,
    startDate,
    endDate,
    searchQuery,
  ]);

  // Filtered Data/Export/Print Logs vs Page Visit Logs
  const dataMutationAuditLogs = useMemo(
    () => filteredAuditLogs.filter((l) => l.action_type !== 'VIEW' && l.table_name !== 'page_visit'),
    [filteredAuditLogs]
  );

  const pageVisitLogs = useMemo(
    () => filteredAuditLogs.filter((l) => l.action_type === 'VIEW' || l.table_name === 'page_visit'),
    [filteredAuditLogs]
  );

  // Unified Timeline Stream
  const unifiedStream = useMemo(() => {
    type UnifiedItem =
      | { kind: 'audit'; id: string; created_at: string; platform: 'web' | 'mobile' | 'system'; audit: AuditLog }
      | { kind: 'login'; id: string; created_at: string; platform: 'web' | 'mobile' | 'system'; login: LoginLog };

    const items: UnifiedItem[] = [];

    if (actionFilter !== 'LOGIN_ONLY') {
      for (const a of filteredAuditLogs) {
        items.push({
          kind: 'audit',
          id: `a_${a.id}`,
          created_at: a.created_at,
          platform: inferLogPlatform(a),
          audit: a,
        });
      }
    }

    if (moduleFilter === 'all' && (actionFilter === 'all' || actionFilter === 'LOGIN_ONLY')) {
      for (const l of filteredLoginLogs) {
        items.push({
          kind: 'login',
          id: `l_${l.id}`,
          created_at: l.created_at,
          platform: inferLogPlatform(l),
          login: l,
        });
      }
    }

    items.sort((x, y) => (y.created_at || '').localeCompare(x.created_at || ''));
    return items;
  }, [filteredAuditLogs, filteredLoginLogs, moduleFilter, actionFilter]);

  // Per-User Activity Summary
  const userSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        userKey: string;
        displayName: string;
        email: string;
        lastSeen: string;
        lastIp: string;
        lastDevice: string;
        lastPlatform: 'web' | 'mobile' | 'system';
        pageVisits: number;
        dataChanges: number;
        exportsAndPrints: number;
        logins: number;
        failedLogins: number;
        webTotal: number;
        mobileTotal: number;
      }
    >();

    const ensure = (email?: string | null, name?: string | null) => {
      const key = (email || name || 'bilinmiyor').toLowerCase().trim().replace(/@.*$/, '');
      if (!map.has(key)) {
        map.set(key, {
          userKey: key,
          displayName: cleanUserDisplay(name, email),
          email: email || key,
          lastSeen: '',
          lastIp: '—',
          lastDevice: '—',
          lastPlatform: 'web',
          pageVisits: 0,
          dataChanges: 0,
          exportsAndPrints: 0,
          logins: 0,
          failedLogins: 0,
          webTotal: 0,
          mobileTotal: 0,
        });
      }
      return map.get(key)!;
    };

    for (const a of filteredAuditLogs) {
      if (isSystemSyncLog(a)) continue;
      const row = ensure(a.user_email, a.user_name);
      const plat = inferLogPlatform(a);
      if (a.action_type === 'VIEW' || a.table_name === 'page_visit') row.pageVisits++;
      else if (a.action_type === 'EXPORT' || a.action_type === 'PRINT') row.exportsAndPrints++;
      else row.dataChanges++;
      if (plat === 'mobile') row.mobileTotal++;
      else row.webTotal++;
      if (!row.lastSeen || a.created_at > row.lastSeen) {
        row.lastSeen = a.created_at;
        if (a.ip_address) row.lastIp = a.ip_address;
        if (a.device_info) row.lastDevice = a.device_info;
        row.lastPlatform = plat;
      }
    }

    for (const l of filteredLoginLogs) {
      const row = ensure(l.user_email, l.user_name);
      const plat = inferLogPlatform(l);
      if (l.status === 'failed') row.failedLogins++;
      else row.logins++;
      if (plat === 'mobile') row.mobileTotal++;
      else row.webTotal++;
      if (!row.lastSeen || l.created_at > row.lastSeen) {
        row.lastSeen = l.created_at;
        if (l.ip_address) row.lastIp = l.ip_address;
        if (l.device_info) row.lastDevice = l.device_info;
        row.lastPlatform = plat;
      }
    }

    return Array.from(map.values()).sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
  }, [filteredAuditLogs, filteredLoginLogs]);

  // Top KPI Statistics
  const kpiStats = useMemo(() => {
    const today = getTodayIsoDate(0);
    const todayActions =
      filteredAuditLogs.filter((a) => (a.created_at || '').startsWith(today)).length +
      filteredLoginLogs.filter((l) => (l.created_at || '').startsWith(today)).length;
    const failedCount = filteredLoginLogs.filter((l) => l.status === 'failed').length;
    const exportPrintCount = filteredAuditLogs.filter(
      (a) => a.action_type === 'EXPORT' || a.action_type === 'PRINT'
    ).length;
    const activeUsersToday = new Set([
      ...filteredAuditLogs
        .filter((a) => (a.created_at || '').startsWith(today) && !isSystemSyncLog(a))
        .map((a) => (a.user_email || '').toLowerCase().replace(/@.*$/, '')),
      ...filteredLoginLogs
        .filter((l) => (l.created_at || '').startsWith(today) && l.status === 'success')
        .map((l) => (l.user_email || '').toLowerCase().replace(/@.*$/, '')),
    ]);
    activeUsersToday.delete('');

    return {
      totalStream: unifiedStream.length,
      todayActions,
      activeUsersToday: activeUsersToday.size,
      exportPrintCount,
      failedCount,
    };
  }, [filteredAuditLogs, filteredLoginLogs, unifiedStream.length]);

  const changesList = useMemo(() => {
    if (!selectedAuditLog || selectedAuditLog.action_type !== 'UPDATE') return [];
    return computeRecordChanges(selectedAuditLog.old_data, selectedAuditLog.new_data);
  }, [selectedAuditLog]);

  // Delete single log entry
  const handleDeleteSingleAudit = async (id: string) => {
    if (!window.confirm('Bu aktivite kaydını kalıcı olarak silmek istediğinize emin misiniz?')) return;
    const { error } = await supabase.from('activity_logs').delete().eq('id', id);
    if (error) {
      notify('Kayıt silinemedi: ' + error.message, 'error');
      return;
    }
    setAuditLogs((prev) => prev.filter((x) => x.id !== id));
    if (selectedAuditLog?.id === id) setSelectedAuditLog(null);
    notify('Aktivite kaydı silindi.', 'success');
  };

  const handleDeleteSingleLogin = async (id: string) => {
    if (!window.confirm('Bu oturum kaydını kalıcı olarak silmek istediğinize emin misiniz?')) return;
    const { error } = await supabase.from('user_login_logs').delete().eq('id', id);
    if (error) {
      notify('Kayıt silinemedi: ' + error.message, 'error');
      return;
    }
    setLoginLogs((prev) => prev.filter((x) => x.id !== id));
    if (selectedLoginLog?.id === id) setSelectedLoginLog(null);
    notify('Oturum kaydı silindi.', 'success');
  };

  // Bulk cleanup options
  const handleBulkCleanup = async (mode: 'older_30' | 'older_90' | 'system_syncs' | 'filtered') => {
    setCleanupBusy(true);
    try {
      if (mode === 'system_syncs') {
        const sysIds = auditLogs.filter((a) => isSystemSyncLog(a)).map((a) => a.id);
        if (sysIds.length === 0) {
          notify('Silinecek arka plan senkron kaydı bulunamadı.', 'info');
          setCleanupBusy(false);
          return;
        }
        if (!window.confirm(`${sysIds.length} adet arka plan sistem senkron kaydını temizlemek istiyor musunuz?`)) {
          setCleanupBusy(false);
          return;
        }
        for (let i = 0; i < sysIds.length; i += 200) {
          await supabase.from('activity_logs').delete().in('id', sysIds.slice(i, i + 200));
        }
        notify(`${sysIds.length} adet arka plan senkron logu temizlendi.`, 'success');
      } else if (mode === 'older_30' || mode === 'older_90') {
        const days = mode === 'older_30' ? 30 : 90;
        const cutoff = getTodayIsoDate(-days);
        const oldAuditIds = auditLogs.filter((a) => (a.created_at || '').slice(0, 10) < cutoff).map((a) => a.id);
        const oldLoginIds = loginLogs.filter((l) => (l.created_at || '').slice(0, 10) < cutoff).map((l) => l.id);
        const total = oldAuditIds.length + oldLoginIds.length;
        if (total === 0) {
          notify(`${days} günden eski kayıt bulunamadı.`, 'info');
          setCleanupBusy(false);
          return;
        }
        if (!window.confirm(`${days} günden eski toplam ${total} adet log kaydını kalıcı olarak silmek istiyor musunuz?`)) {
          setCleanupBusy(false);
          return;
        }
        for (let i = 0; i < oldAuditIds.length; i += 200) {
          await supabase.from('activity_logs').delete().in('id', oldAuditIds.slice(i, i + 200));
        }
        for (let i = 0; i < oldLoginIds.length; i += 200) {
          await supabase.from('user_login_logs').delete().in('id', oldLoginIds.slice(i, i + 200));
        }
        notify(`${total} adet eski log kaydı temizlendi.`, 'success');
      } else if (mode === 'filtered') {
        const aIds = filteredAuditLogs.map((a) => a.id);
        const lIds = filteredLoginLogs.map((l) => l.id);
        const total = aIds.length + lIds.length;
        if (total === 0) {
          notify('Ekranda silinecek filtrelenmiş kayıt yok.', 'info');
          setCleanupBusy(false);
          return;
        }
        if (
          !window.confirm(
            `Şu an filtrelenmiş olan ${aIds.length} işlem kaydı ve ${lIds.length} oturum kaydını (toplam ${total} kayıt) silmek istediğinize emin misiniz?`
          )
        ) {
          setCleanupBusy(false);
          return;
        }
        for (let i = 0; i < aIds.length; i += 200) {
          await supabase.from('activity_logs').delete().in('id', aIds.slice(i, i + 200));
        }
        for (let i = 0; i < lIds.length; i += 200) {
          await supabase.from('user_login_logs').delete().in('id', lIds.slice(i, i + 200));
        }
        notify(`${total} adet log kaydı temizlendi.`, 'success');
      }
      setCleanupModalOpen(false);
      await fetchAllLogs();
    } catch (err: any) {
      notify('Temizleme sırasında hata: ' + (err?.message || err), 'error');
    } finally {
      setCleanupBusy(false);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    const rows = unifiedStream.map((item) => {
      if (item.kind === 'audit') {
        const a = item.audit;
        return {
          'Tarih & Saat': formatDateTimeTr(a.created_at),
          Platform: item.platform === 'mobile' ? 'Mobil' : item.platform === 'system' ? 'Sistem' : 'Web',
          Kullanıcı: cleanUserDisplay(a.user_name, a.user_email),
          'İşlem Türü': ACTION_META[a.action_type]?.label || a.action_type,
          Modül: getAuditTableLabel(a.table_name),
          'İşlem Özeti': buildAuditSummary(a.table_name, a.action_type, a.old_data, a.new_data, a.summary),
          'IP Adresi': a.ip_address || '—',
          Cihaz: a.device_info || '—',
        };
      } else {
        const l = item.login;
        const meta = getLoginEventMeta(l);
        return {
          'Tarih & Saat': formatDateTimeTr(l.created_at),
          Platform: item.platform === 'mobile' ? 'Mobil' : 'Web',
          Kullanıcı: cleanUserDisplay(l.user_name, l.user_email),
          'İşlem Türü': meta.label,
          Modül: 'Oturum & Güvenlik',
          'İşlem Özeti': `${cleanUserDisplay(l.user_name, l.user_email)} — ${meta.label}`,
          'IP Adresi': l.ip_address || '—',
          Cihaz: l.device_info || '—',
        };
      }
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Aktivite_Gunlugu');
    const scopeLabel = platformScope === 'web' ? 'Web' : platformScope === 'mobile' ? 'Mobil' : 'Tum';
    XLSX.writeFile(wb, `DARS_Aktivite_Gunlugu_${scopeLabel}_${getTodayIsoDate(0)}.xlsx`);
  };

  if (!hasAccess) {
    return <Navigate to="/dashboard" replace />;
  }

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedUserFilter('all');
    setModuleFilter('all');
    setActionFilter('all');
    setLoginStatusFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    selectedUserFilter !== 'all' ||
    moduleFilter !== 'all' ||
    actionFilter !== 'all' ||
    loginStatusFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Aktivite ve Güvenlik Günlüğü"
        description="Yalnızca Admin ve Berkant yetkisine özel; giriş/çıkış, hatalı şifre, veri değişiklikleri ve dosya indirme/yazdırma denetim merkezi."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={unifiedStream.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition-colors"
            >
              <Download size={14} />
              Excel İndir
            </button>
            <button
              type="button"
              onClick={() => setCleanupModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors"
            >
              <Trash2 size={14} />
              Günlüğü Temizle
            </button>
            <button
              type="button"
              onClick={() => void fetchAllLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors shadow-xs"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-brand-600' : ''} />
              Canlı Yenile
            </button>
          </div>
        }
      />

      {/* Platform Switcher Bar (Default: Web Günlüğü, optional switch to Mobil Günlüğü or Tümü) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-gray-200 bg-white p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPlatformScope('web')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-all ${
              platformScope === 'web'
                ? 'bg-[#002d59] text-white shadow-sm'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <Laptop size={15} />
            <span>Web Sitesi Günlüğü</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] ${
                platformScope === 'web' ? 'bg-white/20 text-white' : 'bg-white text-gray-700'
              }`}
            >
              {platformCounts.web}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPlatformScope('mobile')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-all ${
              platformScope === 'mobile'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <Smartphone size={15} />
            <span>Mobil Uygulama Günlüğü</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] ${
                platformScope === 'mobile' ? 'bg-white/20 text-white' : 'bg-white text-gray-700'
              }`}
            >
              {platformCounts.mobile}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPlatformScope('all')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-all ${
              platformScope === 'all'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Layers size={15} />
            <span>Birleşik (Web + Mobil)</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] ${
                platformScope === 'all' ? 'bg-white/20 text-white' : 'bg-white text-gray-700'
              }`}
            >
              {platformCounts.all}
            </span>
          </button>
        </div>

        {/* Optional Background Robot Sync Toggle */}
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer select-none bg-gray-50 px-3 py-1.5 rounded-lg border border-gray-200">
          <input
            type="checkbox"
            checked={showSystemSyncs}
            onChange={(e) => setShowSystemSyncs(e.target.checked)}
            className="rounded border-gray-300 text-brand-600 focus:ring-brand-500"
          />
          <Bot size={14} className="text-gray-500" />
          <span>Sistem Senkronlarını Göster ({platformCounts.system})</span>
        </label>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Listelenen Hareket</span>
            <History size={16} className="text-brand-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-gray-900">{kpiStats.totalStream}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">
            {platformScope === 'web' ? 'Web platformu' : platformScope === 'mobile' ? 'Mobil platform' : 'Tüm platformlar'}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Bugünkü İşlemler</span>
            <Clock size={16} className="text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-sky-700">{kpiStats.todayActions}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">Bugün kaydedilen</div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Bugün Aktif Personel</span>
            <Users size={16} className="text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-700">{kpiStats.activeUsersToday}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">Farklı kullanıcı</div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>İndirme & Yazdırma</span>
            <Download size={16} className="text-violet-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-violet-700">{kpiStats.exportPrintCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">Excel / PDF / Çıktı</div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Hatalı Giriş Denemesi</span>
            <AlertCircle size={16} className="text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-rose-700">{kpiStats.failedCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">Güvenlik uyarısı</div>
        </div>
      </div>

      {/* View Sub-Tabs */}
      <div className="flex flex-wrap border-b border-gray-200 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('unified')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs sm:text-sm font-bold transition-colors ${
            activeTab === 'unified'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Layers size={16} />
          <span>Canlı Birleşik Akış</span>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-700">
            {unifiedStream.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('page_visits')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs sm:text-sm font-bold transition-colors ${
            activeTab === 'page_visits'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Compass size={16} />
          <span>Sayfa Gezinmeleri</span>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-700">
            {pageVisitLogs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit_logs')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs sm:text-sm font-bold transition-colors ${
            activeTab === 'audit_logs'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <History size={16} />
          <span>Veri & Dışa Aktarma Logları</span>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-700">
            {dataMutationAuditLogs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('login_logs')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs sm:text-sm font-bold transition-colors ${
            activeTab === 'login_logs'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <ShieldCheck size={16} />
          <span>Giriş, Oturum & IP Kayıtları</span>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-700">
            {filteredLoginLogs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('user_summary')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs sm:text-sm font-bold transition-colors ${
            activeTab === 'user_summary'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Users size={16} />
          <span>Personel Bazlı Özet</span>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-700">
            {userSummaryRows.length}
          </span>
        </button>
      </div>

      {/* Universal Filter Bar */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Keyword Search */}
          <div className="relative md:col-span-4">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Kullanıcı, çek no, fatura, cari, IP veya özet ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-gray-50 py-2 pl-9 pr-3 text-xs sm:text-sm focus:border-brand-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* User Dropdown */}
          <div className="md:col-span-2">
            <select
              value={selectedUserFilter}
              onChange={(e) => setSelectedUserFilter(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-medium text-gray-700 focus:border-brand-500 focus:outline-none"
            >
              <option value="all">Tüm Kullanıcılar</option>
              {availableUsers.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Module Filter (relevant for unified & audit_logs) */}
          {activeTab !== 'login_logs' && (
            <div className="md:col-span-3">
              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-medium text-gray-700 focus:border-brand-500 focus:outline-none"
              >
                <option value="all">Tüm Modüller</option>
                {availableModules.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Action / Status Filter */}
          {activeTab === 'login_logs' ? (
            <div className="md:col-span-3">
              <select
                value={loginStatusFilter}
                onChange={(e) => setLoginStatusFilter(e.target.value as any)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-medium text-gray-700 focus:border-brand-500 focus:outline-none"
              >
                <option value="all">Tüm Oturum Olayları</option>
                <option value="success">Başarılı Giriş & Oturum Açılışları</option>
                <option value="logout">Çıkış İşlemleri</option>
                <option value="failed">Hatalı Şifre Denemeleri</option>
              </select>
            </div>
          ) : (
            <div className="md:col-span-3">
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-xs sm:text-sm font-medium text-gray-700 focus:border-brand-500 focus:outline-none"
              >
                <option value="all">Tüm İşlem Türleri</option>
                <option value="VIEW">Sayfa / Modül Gezinmesi</option>
                <option value="INSERT">Yeni Kayıt Ekleme</option>
                <option value="UPDATE">Kayıt Güncelleme</option>
                <option value="DELETE">Kayıt Silme</option>
                <option value="EXPORT">Dosya İndirme (Excel / PDF / XML)</option>
                <option value="PRINT">Yazdırma Çıktısı</option>
                {activeTab === 'unified' && <option value="LOGIN_ONLY">Sadece Oturum / Giriş Kayıtları</option>}
              </select>
            </div>
          )}
        </div>

        {/* Date Range + Quick Preset Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-gray-500 mr-1 inline-flex items-center gap-1">
              <Filter size={12} /> Hızlı Tarih:
            </span>
            {[
              { label: 'Bugün', s: getTodayIsoDate(0), e: getTodayIsoDate(0) },
              { label: 'Dün', s: getTodayIsoDate(-1), e: getTodayIsoDate(-1) },
              { label: 'Son 7 Gün', s: getTodayIsoDate(-7), e: getTodayIsoDate(0) },
              { label: 'Son 30 Gün', s: getTodayIsoDate(-30), e: getTodayIsoDate(0) },
            ].map((p) => {
              const active = startDate === p.s && endDate === p.e;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setStartDate(p.s);
                    setEndDate(p.e);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-brand-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}

            <div className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1 ml-1">
              <Calendar size={13} className="text-gray-400" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="border-0 bg-transparent p-0 text-xs font-medium text-gray-700 focus:outline-none"
              />
              <span className="text-xs text-gray-400">—</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="border-0 bg-transparent p-0 text-xs font-medium text-gray-700 focus:outline-none"
              />
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              Filtreleri Sıfırla
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: UNIFIED STREAM */}
      {activeTab === 'unified' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
          <div className="overflow-x-auto min-h-[380px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-3.5 py-3 font-bold w-[155px]">Tarih & Saat</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">Platform</th>
                  <th className="px-3.5 py-3 font-bold w-[150px]">Kullanıcı</th>
                  <th className="px-3 py-3 font-bold w-[150px]">İşlem Türü</th>
                  <th className="px-3.5 py-3 font-bold w-[170px]">Modül</th>
                  <th className="px-3.5 py-3 font-bold">Açıklama / İşlem Özeti</th>
                  <th className="px-3 py-3 font-bold w-[130px]">IP Adresi</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-400">
                      <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-brand-500" />
                      Günlük kayıtları yükleniyor...
                    </td>
                  </tr>
                ) : unifiedStream.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-400">
                      Seçili platform ve filtrelere uygun aktivite kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  unifiedStream.map((item) => {
                    if (item.kind === 'audit') {
                      const a = item.audit;
                      const meta = ACTION_META[a.action_type] || {
                        label: a.action_type,
                        cls: 'bg-gray-100 text-gray-700 border-gray-200',
                        icon: AlertCircle,
                      };
                      const Icon = meta.icon;
                      const summary = buildAuditSummary(a.table_name, a.action_type, a.old_data, a.new_data, a.summary);
                      return (
                        <tr key={item.id} className="hover:bg-gray-50/70 transition-colors">
                          <td className="px-3.5 py-3 font-medium text-gray-600 whitespace-nowrap">
                            {formatDateTimeTr(a.created_at)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {item.platform === 'mobile' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 border border-indigo-200">
                                <Smartphone size={11} /> Mobil
                              </span>
                            ) : item.platform === 'system' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-[10.5px] font-bold text-gray-600 border border-gray-200">
                                <Bot size={11} /> Sistem
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 border border-sky-200">
                                <Laptop size={11} /> Web
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 font-bold text-gray-900">
                            {cleanUserDisplay(a.user_name, a.user_email)}
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${meta.cls}`}>
                              <Icon size={11} />
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 font-semibold text-gray-700">
                            {getAuditTableLabel(a.table_name)}
                          </td>
                          <td className="px-3.5 py-3 text-gray-800 font-medium max-w-md">
                            <span className="line-clamp-2">{summary}</span>
                          </td>
                          <td className="px-3 py-3 font-mono text-[11px] text-gray-600 whitespace-nowrap">
                            {a.ip_address || '—'}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSelectedAuditLog(a)}
                                className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                                title="Değişiklik Detayını Gör"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSingleAudit(a.id)}
                                className="rounded p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                                title="Bu Kaydı Sil"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    } else {
                      const l = item.login;
                      const meta = getLoginEventMeta(l);
                      const Icon = meta.icon;
                      return (
                        <tr
                          key={item.id}
                          className={`hover:bg-gray-50/70 transition-colors ${
                            l.status === 'failed' ? 'bg-rose-50/30' : ''
                          }`}
                        >
                          <td className="px-3.5 py-3 font-medium text-gray-600 whitespace-nowrap">
                            {formatDateTimeTr(l.created_at)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {item.platform === 'mobile' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 border border-indigo-200">
                                <Smartphone size={11} /> Mobil
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 border border-sky-200">
                                <Laptop size={11} /> Web
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 font-bold text-gray-900">
                            {cleanUserDisplay(l.user_name, l.user_email)}
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${meta.cls}`}>
                              <Icon size={11} />
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 font-semibold text-gray-600">Oturum & Güvenlik</td>
                          <td className="px-3.5 py-3 text-gray-700">
                            {meta.label} — <span className="text-gray-500">{l.device_info || 'Cihaz bilgisi yok'}</span>
                          </td>
                          <td className="px-3 py-3 font-mono text-[11px] text-gray-700 whitespace-nowrap">
                            {l.ip_address || '—'}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSelectedLoginLog(l)}
                                className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                                title="Oturum Detayını Gör"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSingleLogin(l.id)}
                                className="rounded p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                                title="Bu Kaydı Sil"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 1.5: PAGE VISITS */}
      {activeTab === 'page_visits' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
          <div className="overflow-x-auto min-h-[380px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-3.5 py-3 font-bold w-[160px]">Ziyaret Zamanı</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">Platform</th>
                  <th className="px-3.5 py-3 font-bold w-[155px]">Kullanıcı</th>
                  <th className="px-3.5 py-3 font-bold w-[220px]">Açılan Sayfa / Modül</th>
                  <th className="px-3.5 py-3 font-bold">Gezinme Akışı (Önceki → Yeni)</th>
                  <th className="px-3 py-3 font-bold w-[165px]">IP & Cihaz</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-gray-400">
                      <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-brand-500" />
                      Sayfa gezinme kayıtları yükleniyor...
                    </td>
                  </tr>
                ) : pageVisitLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-gray-400">
                      Seçili platform ve filtrede henüz sayfa gezinme kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  pageVisitLogs.map((log) => {
                    const plat = inferLogPlatform(log);
                    const modName = log.new_data?.module_name || getAuditTableLabel(log.table_name);
                    const pathInfo = log.new_data?.page_path || log.new_data?.screen_id || log.record_id || '';
                    const summary = buildAuditSummary(log.table_name, log.action_type, log.old_data, log.new_data, log.summary);
                    return (
                      <tr key={log.id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="px-3.5 py-3 font-medium text-gray-600 whitespace-nowrap">
                          {formatDateTimeTr(log.created_at)}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {plat === 'mobile' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 border border-indigo-200">
                              <Smartphone size={11} /> Mobil
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 border border-sky-200">
                              <Laptop size={11} /> Web
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-3 font-bold text-gray-900">
                          {cleanUserDisplay(log.user_name, log.user_email)}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="inline-flex items-center gap-1.5 font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5">
                            <Compass size={12} />
                            <span>{modName}</span>
                          </div>
                          {pathInfo && <div className="font-mono text-[10.5px] text-gray-400 mt-0.5">{pathInfo}</div>}
                        </td>
                        <td className="px-3.5 py-3 text-gray-800 font-medium">{summary}</td>
                        <td className="px-3 py-3 text-[11px] text-gray-500">
                          <div className="font-mono text-gray-700">{log.ip_address || '—'}</div>
                          {log.device_info && <div className="truncate max-w-[155px]">{log.device_info}</div>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedAuditLog(log)}
                              className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                              title="Detay"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSingleAudit(log.id)}
                              className="rounded p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Sil"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {activeTab === 'audit_logs' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
          <div className="overflow-x-auto min-h-[380px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-3.5 py-3 font-bold w-[155px]">İşlem Tarihi</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">Platform</th>
                  <th className="px-3.5 py-3 font-bold w-[150px]">Kullanıcı</th>
                  <th className="px-3 py-3 font-bold w-[145px]">İşlem Türü</th>
                  <th className="px-3.5 py-3 font-bold w-[175px]">Modül</th>
                  <th className="px-3.5 py-3 font-bold">İşlem Özeti & Değişiklik</th>
                  <th className="px-3 py-3 font-bold w-[130px]">IP / Cihaz</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">İncele</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-400">
                      <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-brand-500" />
                      Veri değişiklik kayıtları yükleniyor...
                    </td>
                  </tr>
                ) : dataMutationAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-400">
                      Filtrelere uygun veri değişikliği veya dışa aktarma kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  dataMutationAuditLogs.map((log) => {
                    const meta = ACTION_META[log.action_type] || {
                      label: log.action_type,
                      cls: 'bg-gray-100 text-gray-700 border-gray-200',
                      icon: AlertCircle,
                    };
                    const Icon = meta.icon;
                    const plat = inferLogPlatform(log);
                    const summary = buildAuditSummary(log.table_name, log.action_type, log.old_data, log.new_data, log.summary);
                    return (
                      <tr key={log.id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="px-3.5 py-3 font-medium text-gray-600 whitespace-nowrap">
                          {formatDateTimeTr(log.created_at)}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {plat === 'mobile' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 border border-indigo-200">
                              <Smartphone size={11} /> Mobil
                            </span>
                          ) : plat === 'system' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-[10.5px] font-bold text-gray-600 border border-gray-200">
                              <Bot size={11} /> Sistem
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 border border-sky-200">
                              <Laptop size={11} /> Web
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-3 font-bold text-gray-900">
                          {cleanUserDisplay(log.user_name, log.user_email)}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${meta.cls}`}>
                            <Icon size={11} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 font-semibold text-gray-700">
                          {getAuditTableLabel(log.table_name)}
                        </td>
                        <td className="px-3.5 py-3 text-gray-800 font-medium max-w-md">
                          <span className="line-clamp-2">{summary}</span>
                        </td>
                        <td className="px-3 py-3 text-[11px] text-gray-500">
                          <div className="font-mono text-gray-700">{log.ip_address || '—'}</div>
                          {log.device_info && <div className="truncate max-w-[130px]">{log.device_info}</div>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedAuditLog(log)}
                              className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                              title="Eski / Yeni Değer Farkını İncele"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSingleAudit(log.id)}
                              className="rounded p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Sil"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: LOGIN & SESSION LOGS */}
      {activeTab === 'login_logs' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
          <div className="overflow-x-auto min-h-[380px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 font-bold w-[165px]">Tarih & Saat</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">Platform</th>
                  <th className="px-4 py-3 font-bold">Kullanıcı</th>
                  <th className="px-4 py-3 font-bold w-[175px]">IP Adresi</th>
                  <th className="px-4 py-3 font-bold w-[230px]">Cihaz & Tarayıcı</th>
                  <th className="px-4 py-3 font-bold w-[175px] text-center">Oturum Olayı</th>
                  <th className="px-3 py-3 font-bold w-[85px] text-center">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-gray-400">
                      <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-brand-500" />
                      Giriş ve oturum kayıtları yükleniyor...
                    </td>
                  </tr>
                ) : filteredLoginLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-gray-400">
                      Filtrelere uygun giriş veya oturum kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  filteredLoginLogs.map((log) => {
                    const meta = getLoginEventMeta(log);
                    const Icon = meta.icon;
                    const plat = inferLogPlatform(log);
                    return (
                      <tr
                        key={log.id}
                        className={`hover:bg-gray-50/70 transition-colors ${
                          log.status === 'failed' ? 'bg-rose-50/30' : ''
                        }`}
                      >
                        <td className="px-4 py-3 font-medium text-gray-600 whitespace-nowrap">
                          {formatDateTimeTr(log.created_at)}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {plat === 'mobile' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 border border-indigo-200">
                              <Smartphone size={11} /> Mobil
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800 border border-sky-200">
                              <Laptop size={11} /> Web
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-gray-900">{cleanUserDisplay(log.user_name, log.user_email)}</div>
                          <div className="text-[11px] text-gray-400">{log.user_email}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-1.5 rounded-md bg-gray-100 px-2 py-1 font-mono text-[11px] text-gray-800">
                            <Globe size={11} className="text-gray-500" />
                            <span>{log.ip_address || '—'}</span>
                            {log.ip_address && log.ip_address !== 'Bilinmiyor' && (
                              <button
                                type="button"
                                onClick={() => handleCopyIp(log.ip_address!)}
                                className="ml-0.5 text-gray-400 hover:text-gray-700"
                                title="IP Kopyala"
                              >
                                {copiedIp === log.ip_address ? (
                                  <Check size={11} className="text-emerald-600" />
                                ) : (
                                  <Copy size={11} />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium text-gray-700">{log.device_info || 'Bilinmiyor'}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${meta.cls}`}>
                            <Icon size={11} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedLoginLog(log)}
                              className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                              title="Detay"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSingleLogin(log.id)}
                              className="rounded p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Sil"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PER-USER SUMMARY */}
      {activeTab === 'user_summary' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 font-bold">Personel / Kullanıcı</th>
                  <th className="px-4 py-3 font-bold">Son Görülme</th>
                  <th className="px-4 py-3 font-bold">Son IP & Cihaz</th>
                  <th className="px-3 py-3 font-bold text-center">Giriş / Oturum</th>
                  <th className="px-3 py-3 font-bold text-center">Gezilen Sayfa</th>
                  <th className="px-3 py-3 font-bold text-center">Veri İşlemi</th>
                  <th className="px-3 py-3 font-bold text-center">İndirme / Çıktı</th>
                  <th className="px-3 py-3 font-bold text-center">Hatalı Şifre</th>
                  <th className="px-3 py-3 font-bold text-center">Web / Mobil</th>
                  <th className="px-4 py-3 font-bold text-right">Hareketleri Gör</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {userSummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-gray-400">
                      Kullanıcı özeti bulunamadı.
                    </td>
                  </tr>
                ) : (
                  userSummaryRows.map((u) => (
                    <tr key={u.userKey} className="hover:bg-gray-50/70 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-gray-900 text-sm">{u.displayName}</div>
                        <div className="text-[11px] text-gray-400">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-700 whitespace-nowrap">
                        {formatDateTimeTr(u.lastSeen)}
                      </td>
                      <td className="px-4 py-3 text-[11px]">
                        <div className="font-mono font-semibold text-gray-800">{u.lastIp}</div>
                        <div className="text-gray-500 truncate max-w-[190px]">{u.lastDevice}</div>
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-emerald-700">{u.logins}</td>
                      <td className="px-3 py-3 text-center font-bold text-teal-700">{u.pageVisits}</td>
                      <td className="px-3 py-3 text-center font-bold text-blue-700">{u.dataChanges}</td>
                      <td className="px-3 py-3 text-center font-bold text-violet-700">{u.exportsAndPrints}</td>
                      <td className="px-3 py-3 text-center">
                        {u.failedLogins > 0 ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-extrabold text-rose-700">
                            {u.failedLogins}
                          </span>
                        ) : (
                          <span className="text-gray-400">0</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center text-[11px] font-semibold text-gray-600">
                        {u.webTotal} Web / {u.mobileTotal} Mobil
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUserFilter(u.userKey);
                            setActiveTab('unified');
                          }}
                          className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100"
                        >
                          Dökümü Aç →
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AUDIT DETAIL MODAL */}
      <Modal
        open={Boolean(selectedAuditLog)}
        onClose={() => setSelectedAuditLog(null)}
        title="İşlem ve Değişiklik Detayı"
        size="lg"
      >
        {selectedAuditLog && (
          <div className="space-y-4">
            <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3.5 text-sm font-bold text-gray-900">
              {buildAuditSummary(
                selectedAuditLog.table_name,
                selectedAuditLog.action_type,
                selectedAuditLog.old_data,
                selectedAuditLog.new_data,
                selectedAuditLog.summary
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg bg-gray-50 p-4 text-xs border border-gray-200">
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Kullanıcı</span>
                <span className="text-gray-900 font-bold text-sm">
                  {cleanUserDisplay(selectedAuditLog.user_name, selectedAuditLog.user_email)}
                </span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Tarih & Saat</span>
                <span className="text-gray-900 font-bold">{formatDateTimeTr(selectedAuditLog.created_at)}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Platform</span>
                <span className="text-gray-900 font-bold uppercase">
                  {inferLogPlatform(selectedAuditLog) === 'mobile'
                    ? 'Mobil Uygulama'
                    : inferLogPlatform(selectedAuditLog) === 'system'
                    ? 'Sistem Otomasyonu'
                    : 'Web Portalı'}
                </span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Modül</span>
                <span className="text-gray-900 font-bold">{getAuditTableLabel(selectedAuditLog.table_name)}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">IP Adresi</span>
                <span className="text-gray-900 font-mono font-bold">{selectedAuditLog.ip_address || '—'}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Cihaz / Tarayıcı</span>
                <span className="text-gray-900 font-bold">{selectedAuditLog.device_info || '—'}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                <FileText size={14} />
                Alan Bazlı Veri Detayları
              </h3>

              {selectedAuditLog.action_type === 'UPDATE' ? (
                <div className="border border-gray-200 rounded-lg overflow-hidden text-xs">
                  <div className="grid grid-cols-3 bg-gray-50 p-2.5 font-bold text-gray-600 border-b border-gray-200">
                    <div>Değişen Alan</div>
                    <div>Eski Değer</div>
                    <div>Yeni Değer</div>
                  </div>
                  <div className="divide-y divide-gray-100 bg-white max-h-80 overflow-y-auto">
                    {changesList.length === 0 ? (
                      <p className="p-4 text-center text-gray-400">
                        Alan düzeyinde fark detayı bulunmuyor.
                      </p>
                    ) : (
                      changesList.map((ch) => (
                        <div key={ch.field} className="grid grid-cols-3 p-2.5 items-center gap-2">
                          <div className="font-bold text-gray-800">{ch.label}</div>
                          <div className="text-rose-700 bg-rose-50/60 px-2 py-1 rounded line-through break-words">
                            {ch.oldVal}
                          </div>
                          <div className="text-emerald-800 bg-emerald-50/70 px-2 py-1 rounded font-bold flex items-center gap-1 break-words">
                            <ArrowRight size={12} className="text-emerald-600 shrink-0" />
                            <span>{ch.newVal}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="border border-gray-200 rounded-lg p-3 bg-gray-50/40 text-xs max-h-80 overflow-y-auto">
                  <table className="w-full text-left">
                    <tbody className="divide-y divide-gray-100">
                      {Object.entries(
                        (selectedAuditLog.action_type === 'DELETE'
                          ? selectedAuditLog.old_data
                          : selectedAuditLog.new_data) || {}
                      ).map(([key, val]) => {
                        if (['id', 'organization_id', 'created_at', 'updated_at'].includes(key)) return null;
                        return (
                          <tr key={key}>
                            <td className="py-1.5 pr-3 font-bold text-gray-600 w-1/3">
                              {getAuditFieldLabel(key)}
                            </td>
                            <td
                              className={`py-1.5 font-semibold break-words ${
                                selectedAuditLog.action_type === 'DELETE'
                                  ? 'text-rose-700 line-through'
                                  : 'text-gray-900'
                              }`}
                            >
                              {formatAuditFieldValue(key, val)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => void handleDeleteSingleAudit(selectedAuditLog.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 size={13} />
                Bu Kaydı Sil
              </button>
              <button
                type="button"
                onClick={() => setSelectedAuditLog(null)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
              >
                Kapat
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* LOGIN DETAIL MODAL */}
      <Modal
        open={Boolean(selectedLoginLog)}
        onClose={() => setSelectedLoginLog(null)}
        title="Oturum ve Güvenlik Detayı"
        size="md"
      >
        {selectedLoginLog && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-4 text-xs border border-gray-200">
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Kullanıcı</span>
                <span className="text-gray-900 font-bold text-sm">
                  {cleanUserDisplay(selectedLoginLog.user_name, selectedLoginLog.user_email)}
                </span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Tarih & Saat</span>
                <span className="text-gray-900 font-bold">{formatDateTimeTr(selectedLoginLog.created_at)}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Platform</span>
                <span className="text-gray-900 font-bold">
                  {inferLogPlatform(selectedLoginLog) === 'mobile' ? 'Mobil Uygulama' : 'Web Portalı'}
                </span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Olay</span>
                <span className="text-gray-900 font-bold">{getLoginEventMeta(selectedLoginLog).label}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">IP Adresi</span>
                <span className="text-gray-900 font-mono font-bold">{selectedLoginLog.ip_address || '—'}</span>
              </div>
              <div>
                <span className="text-gray-400 block font-semibold uppercase mb-0.5">Cihaz Bilgisi</span>
                <span className="text-gray-900 font-bold">{selectedLoginLog.device_info || '—'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs">
              <span className="text-gray-400 block font-semibold uppercase mb-1">Tarayıcı / User-Agent</span>
              <div className="font-mono text-gray-700 break-all bg-white p-2 rounded border border-gray-150">
                {selectedLoginLog.user_agent || 'Bilinmiyor'}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => void handleDeleteSingleLogin(selectedLoginLog.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 size={13} />
                Bu Kaydı Sil
              </button>
              <button
                type="button"
                onClick={() => setSelectedLoginLog(null)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
              >
                Kapat
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* CLEANUP MODAL (Admin & Berkant Only) */}
      <Modal
        open={cleanupModalOpen}
        onClose={() => !cleanupBusy && setCleanupModalOpen(false)}
        title="Aktivite Günlüğü Temizleme Seçenekleri"
        size="md"
      >
        <div className="space-y-3 text-xs">
          <p className="text-gray-600 leading-relaxed">
            Eski veya gereksiz log kayıtlarını aşağıdaki seçeneklerden biriyle güvenli şekilde temizleyebilirsiniz:
          </p>

          <button
            type="button"
            disabled={cleanupBusy}
            onClick={() => void handleBulkCleanup('older_90')}
            className="w-full flex items-center justify-between rounded-xl border border-gray-200 bg-white p-3.5 text-left hover:border-brand-400 hover:bg-brand-50/30 transition-colors"
          >
            <div>
              <div className="font-bold text-gray-900 text-sm">90 Günden Eski Logları Temizle</div>
              <div className="text-gray-500 mt-0.5">Son 3 ayın kayıtlarını korur, daha eski kayıtları siler.</div>
            </div>
            <Trash2 size={16} className="text-gray-400" />
          </button>

          <button
            type="button"
            disabled={cleanupBusy}
            onClick={() => void handleBulkCleanup('older_30')}
            className="w-full flex items-center justify-between rounded-xl border border-gray-200 bg-white p-3.5 text-left hover:border-brand-400 hover:bg-brand-50/30 transition-colors"
          >
            <div>
              <div className="font-bold text-gray-900 text-sm">30 Günden Eski Logları Temizle</div>
              <div className="text-gray-500 mt-0.5">Son 1 ayın kayıtlarını korur, daha eski kayıtları siler.</div>
            </div>
            <Trash2 size={16} className="text-gray-400" />
          </button>

          <button
            type="button"
            disabled={cleanupBusy}
            onClick={() => void handleBulkCleanup('system_syncs')}
            className="w-full flex items-center justify-between rounded-xl border border-gray-200 bg-white p-3.5 text-left hover:border-amber-400 hover:bg-amber-50/30 transition-colors"
          >
            <div>
              <div className="font-bold text-gray-900 text-sm">Arka Plan Sistem Senkron Kayıtlarını Temizle</div>
              <div className="text-gray-500 mt-0.5">
                Kullanıcı hareketlerine dokunmaz; yalnızca eski otomatik EBS/Sistem senkron kayıtlarını ({platformCounts.system} kayıt) siler.
              </div>
            </div>
            <Bot size={16} className="text-amber-600" />
          </button>

          <button
            type="button"
            disabled={cleanupBusy}
            onClick={() => void handleBulkCleanup('filtered')}
            className="w-full flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 text-left hover:bg-rose-50 transition-colors"
          >
            <div>
              <div className="font-bold text-rose-800 text-sm">
                Şu An Ekranda Filtrelenen Kayıtları Sil ({filteredAuditLogs.length + filteredLoginLogs.length} Kayıt)
              </div>
              <div className="text-rose-600/80 mt-0.5">
                Seçili platform ({platformScope === 'web' ? 'Web' : platformScope === 'mobile' ? 'Mobil' : 'Tümü'}) ve tarih/kullanıcı filtresindeki kayıtları siler.
              </div>
            </div>
            <Trash2 size={16} className="text-rose-600" />
          </button>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={cleanupBusy}
              onClick={() => setCleanupModalOpen(false)}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
            >
              Vazgeç
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
