import { useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Download, ChevronDown, Filter, Pencil, Zap, Droplets, Flame, Wifi, RefreshCw, FileText, Upload, Eye } from 'lucide-react';
import * as XLSX from 'xlsx';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../lib/toast';
import { supabase, normalizeFileName } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import { useBills } from '../data/store';
import { billCategoryConfig, billStatusLabels, formatTRY, formatDateTR, resolveBillDueDate } from '../data/labels';
import { BillDueDateCell } from '../components/BillDueDateCell';
import { BillRowMenu } from '../components/BillRowMenu';
import { BillModal } from '../components/BillModal';
import { InvoiceModal } from '../components/InvoiceModal';
import type { CompanyBill, BillFormInput, InvoiceFormInput } from '../types';

function InlineTextCell({
  value,
  displayValue,
  onSave,
  className = "",
  inputClassName = "",
  placeholder = "—"
}: {
  value: string;
  displayValue: React.ReactNode;
  onSave: (val: string) => void;
  className?: string;
  inputClassName?: string;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [tempVal, setTempVal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  const startEdit = () => {
    setTempVal(value);
    setEditing(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      onSave(tempVal);
      setEditing(false);
    } else if (e.key === "Escape") {
      setEditing(false);
    }
  };

  const handleBlur = () => {
    onSave(tempVal);
    setEditing(false);
  };

  if (editing) {
    return (
      <td className={`table-td !px-2 !py-1.5 ${className}`}>
        <input
          ref={inputRef}
          type="text"
          className={`input !py-1 !px-1.5 !text-sm w-full ${inputClassName}`}
          value={tempVal}
          onChange={(e) => setTempVal(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          autoFocus
        />
      </td>
    );
  }

  const isRightOrCenter = className.includes('text-right') || className.includes('text-center') || className.includes('justify-end') || className.includes('justify-center');
  const justifyClass = 
    className.includes('text-right') || className.includes('justify-end') ? 'justify-end' :
    className.includes('text-center') || className.includes('justify-center') ? 'justify-center' :
    'justify-between';

  return (
    <td className={`table-td !px-2 ${className} relative overflow-visible ${isRightOrCenter ? 'pr-8' : ''}`}>
      <div className={`flex items-center ${justifyClass} w-full gap-1 group/item`}>
        <span className="truncate">{displayValue || <span className="text-gray-400 font-medium">{placeholder}</span>}</span>
        <button
          onClick={startEdit}
          className="p-1 text-gray-400 hover:text-brand-600 hover:bg-gray-100 rounded opacity-0 group-hover/item:opacity-100 transition-opacity absolute right-1 top-1/2 -translate-y-1/2 shrink-0"
          title="Düzenle"
        >
          <Pencil size={14} />
        </button>
      </div>
    </td>
  );
}

export function BillListPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { user } = useAuth();
  const [uploadingBillId, setUploadingBillId] = useState<string | null>(null);

  const handleOpenBillDoc = async (filePath: string) => {
    try {
      const { data, error } = await supabase.storage.from('operations-documents').createSignedUrl(filePath, 3600);
      if (error || !data?.signedUrl) throw new Error(error?.message || 'Dosya açılamadı');
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      notify(err.message || 'Belge görüntülenemedi.', 'error');
    }
  };

  const handleUploadBillDoc = async (bill: CompanyBill, file?: File) => {
    if (!file) return;
    const orgId = user?.organizationId || '13b8da90-27d1-440d-a8f4-eb50dadd6391';
    setUploadingBillId(bill.id);
    try {
      const norm = normalizeFileName(file.name);
      const path = `${orgId}/modules/company_bills/${bill.id}-${Date.now()}-${norm}`;
      const { error: upErr } = await supabase.storage.from('operations-documents').upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: true
      });
      if (upErr) throw upErr;
      await updateBill(bill.id, { filePath: path, fileName: file.name });
      await supabase.from('module_documents').insert({
        organization_id: orgId,
        module: 'company_bills',
        file_name: file.name,
        file_path: path,
        note: `${bill.name} (${bill.subscriberNo || ''}) fatura belgesi`
      });
      notify('Fatura PDF/görsel belgesi yüklendi.', 'success');
    } catch (err: any) {
      notify(err.message || 'Belge yüklenemedi.', 'error');
    } finally {
      setUploadingBillId(null);
    }
  };
  const {
    bills,
    loading,
    isOffline,
    refresh,
    addBill,
    updateBill,
    deleteBill,
    toggleBillStatus,
    addInvoice
  } = useBills();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedAutoPayment, setSelectedAutoPayment] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);

  // Modals
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<CompanyBill | null>(null);
  const [invoiceModalBill, setInvoiceModalBill] = useState<CompanyBill | null>(null);

  const resolvedMap = useMemo(() => {
    return new Map(bills.map((b) => [b.id, resolveBillDueDate(b)]));
  }, [bills]);

  // Filtering & Sorting
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      const resolved = resolvedMap.get(b.id) ?? resolveBillDueDate(b);
      if (search) {
        const q = search.toLocaleLowerCase('tr-TR');
        const match =
          b.name.toLocaleLowerCase('tr-TR').includes(q) ||
          b.subscriberNo.toLocaleLowerCase('tr-TR').includes(q) ||
          (b.autoPaymentBank || '').toLocaleLowerCase('tr-TR').includes(q) ||
          (b.notes || '').toLocaleLowerCase('tr-TR').includes(q);
        if (!match) return false;
      }
      if (selectedCategory !== 'all' && b.category !== selectedCategory) return false;
      if (selectedAutoPayment === 'auto' && !b.autoPayment) return false;
      if (selectedAutoPayment === 'manual' && b.autoPayment) return false;
      if (selectedStatus !== 'all') {
        if (selectedStatus === 'gecikmede') {
          if (resolved.effectiveStatus === 'odendi' || resolved.diffDays > 3) return false;
        } else if (resolved.effectiveStatus !== selectedStatus) {
          return false;
        }
      }
      return true;
    }).sort((a, b) => {
      const resA = resolvedMap.get(a.id) ?? resolveBillDueDate(a);
      const resB = resolvedMap.get(b.id) ?? resolveBillDueDate(b);

      // 1. Ödenecekler üstte, bu dönem Ödenenler en altta
      const isPaidA = resA.effectiveStatus === 'odendi';
      const isPaidB = resB.effectiveStatus === 'odendi';
      if (!isPaidA && isPaidB) return -1;
      if (isPaidA && !isPaidB) return 1;

      // 2. Son 3 gün kalan (veya bugün son günü olan: diffDays <= 3) yaklaşan son ödemeler en üst sıraya çıkar
      const isUrgent3DaysA = resA.diffDays >= 0 && resA.diffDays <= 3;
      const isUrgent3DaysB = resB.diffDays >= 0 && resB.diffDays <= 3;
      if (isUrgent3DaysA && !isUrgent3DaysB) return -1;
      if (!isUrgent3DaysA && isUrgent3DaysB) return 1;

      // 3. Yaklaşan son ödeme tarihine göre artan sıra (günü geçenler bir sonraki aya yenilendiği için alt listeye iner)
      if (resA.diffDays !== resB.diffDays) return resA.diffDays - resB.diffDays;

      // 4. Aynı gün vadeli olanlarda tutara göre büyükten küçüğe
      if (b.currentAmount !== a.currentAmount) return b.currentAmount - a.currentAmount;

      return a.name.localeCompare(b.name, 'tr-TR');
    });
  }, [bills, resolvedMap, search, selectedCategory, selectedAutoPayment, selectedStatus]);

  // KPIs
  const kpis = useMemo(() => {
    const totalCount = bills.length;
    const unpaidBills = bills.filter((b) => (resolvedMap.get(b.id)?.effectiveStatus ?? b.billStatus) !== 'odendi');
    const totalUnpaidAmount = unpaidBills.reduce((sum, b) => sum + (b.currentAmount || 0), 0);

    const paidThisMonth = bills.filter((b) => {
      const eff = resolvedMap.get(b.id)?.effectiveStatus ?? b.billStatus;
      return eff === 'odendi';
    }).reduce((sum, b) => sum + (b.currentAmount || 0), 0);

    const in7Days = unpaidBills.filter((b) => {
      const diff = resolvedMap.get(b.id)?.diffDays ?? 999;
      return diff >= 0 && diff <= 7;
    });
    const in7DaysAmount = in7Days.reduce((sum, b) => sum + (b.currentAmount || 0), 0);

    const urgent3DaysCount = unpaidBills.filter((b) => {
      const diff = resolvedMap.get(b.id)?.diffDays ?? 999;
      return diff >= 0 && diff <= 3;
    }).length;

    return {
      totalCount,
      totalUnpaidAmount,
      paidThisMonth,
      in7DaysCount: in7Days.length,
      in7DaysAmount,
      overdueCount: urgent3DaysCount,
    };
  }, [bills, resolvedMap]);

  // Excel Export
  const exportToExcel = () => {
    try {
      const rows = filteredBills.map((b, idx) => {
        const resolved = resolvedMap.get(b.id) ?? resolveBillDueDate(b);
        return {
          'Sıra': idx + 1,
          'Fatura / Kurum Adı': b.name,
          'Abone / Tesisat No': b.subscriberNo,
          'Hizmet Türü': billCategoryConfig[b.category]?.label || b.category,
          'Otomatik Talimat': b.autoPayment ? (b.autoPaymentBank || 'Var') : 'Yok',
          'Son Ödeme Tarihi': formatDateTR(resolved.date),
          'Fatura Tutarı': b.currentAmount,
          'Durum': billStatusLabels[resolved.effectiveStatus]?.label || resolved.effectiveStatus,
          'Notlar': b.notes || ''
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Faturalar');
      XLSX.writeFile(wb, `Sirket_Faturalari_${new Date().toISOString().slice(0, 10)}.xlsx`);
      notify('Excel dosyası başarıyla indirildi.', 'success');
    } catch {
      notify('Excel dışa aktarma hatası.', 'error');
    }
  };

  // PDF Export
  const exportToPdf = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Şirket Faturaları Listesi</title>
          <style>
            body { font-family: 'Calibri', 'Inter', sans-serif; padding: 20px; font-size: 13px; color: #111; }
            h2 { margin: 0 0 4px 0; font-size: 18px; }
            p { margin: 0 0 16px 0; color: #666; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background: #f3f4f6; color: #dc2626; font-weight: bold; border: 1px solid #d1d5db; padding: 8px; text-align: left; font-size: 12px; }
            td { border: 1px solid #e5e7eb; padding: 6px 8px; font-size: 12px; }
            .text-right { text-align: right; }
            .text-center { text-align: center; }
            .font-bold { font-weight: bold; }
          </style>
        </head>
        <body>
          <h2>Şirket Faturaları ve Abonelik Listesi</h2>
          <p>Rapor Tarihi: ${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR')}</p>
          <table>
            <thead>
              <tr>
                <th style="width: 30px;" class="text-center">#</th>
                <th>Kurum / Fatura Adı</th>
                <th>Abone No</th>
                <th>Tür</th>
                <th class="text-center">Otomatik Talimat</th>
                <th class="text-center">Son Ödeme</th>
                <th class="text-right">Tutar</th>
                <th class="text-center">Durum</th>
              </tr>
            </thead>
            <tbody>
              ${filteredBills.map((b, idx) => {
                const resolved = resolvedMap.get(b.id) ?? resolveBillDueDate(b);
                return `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="font-bold">${b.name}</td>
                  <td>${b.subscriberNo || '—'}</td>
                  <td>${billCategoryConfig[b.category]?.label || b.category}</td>
                  <td class="text-center">${b.autoPayment ? (b.autoPaymentBank || 'Var') : 'Yok'}</td>
                  <td class="text-center">${formatDateTR(resolved.date)}</td>
                  <td class="text-right font-bold">${formatTRY(b.currentAmount)}</td>
                  <td class="text-center">${billStatusLabels[resolved.effectiveStatus]?.label || resolved.effectiveStatus}</td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(() => { window.close(); }, 500);
            }
          </script>
        </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
    notify('PDF baskı penceresi açıldı.', 'success');
  };

  const handleSaveBill = async (input: BillFormInput) => {
    if (editingBill) {
      await updateBill(editingBill.id, input);
    } else {
      await addBill(input);
    }
  };

  const handleSaveInvoice = async (input: InvoiceFormInput) => {
    await addInvoice(input);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Faturalar"
        description="Şirketin tüm kurum faturalarını, abone numaralarını, son ödeme tarihlerini ve cari ekstrelerini yönetin."
        actions={
          <div className="flex items-center gap-2">
            <div className="relative">
              <button
                className="btn-secondary flex items-center gap-1.5"
                onClick={() => setActionsMenuOpen(!actionsMenuOpen)}
              >
                İşlemler
                <ChevronDown
                  size={16}
                  className={`transition-transform duration-200 ${actionsMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {actionsMenuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setActionsMenuOpen(false)} />
                  <div className="absolute right-0 mt-2 w-52 rounded-xl border border-gray-100 bg-white p-1 shadow-lg ring-1 ring-black/5 z-20 flex flex-col">
                    <button
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 text-left transition-colors"
                      onClick={() => {
                        exportToExcel();
                        setActionsMenuOpen(false);
                      }}
                    >
                      <Download size={14} className="text-gray-400" /> Excel Dışa Aktar
                    </button>
                    <button
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 text-left transition-colors"
                      onClick={() => {
                        exportToPdf();
                        setActionsMenuOpen(false);
                      }}
                    >
                      <Download size={14} className="text-gray-400" /> PDF Dışa Aktar
                    </button>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              className="btn-secondary flex items-center gap-1.5"
              onClick={() => refresh()}
              disabled={loading}
              title="Bulut veritabanından güncel verileri çek"
            >
              <RefreshCw size={14} className={loading ? "animate-spin text-blue-600" : "text-gray-500"} />
              <span className="hidden sm:inline">Verileri Yenile</span>
            </button>

            <button
              className="btn-primary flex items-center gap-1.5"
              onClick={() => {
                setEditingBill(null);
                setBillModalOpen(true);
              }}
            >
              <Plus size={16} />
              Yeni Fatura / Kurum Ekle
            </button>
          </div>
        }
      />

      {isOffline && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-amber-50/90 border border-amber-200 rounded-xl text-amber-900 text-sm shadow-sm">
          <div className="flex items-start gap-2.5">
            <span className="text-xl shrink-0 mt-0.5">⚠️</span>
            <div>
              <p className="font-semibold text-amber-950">Bulut Veritabanı (Supabase) Bağlantısı Bekleniyor</p>
              <p className="text-xs text-amber-800 mt-0.5">
                Daha önce manuel girdiğiniz tüm faturalar veritabanınızda güvendedir. Ücretsiz plan nedeniyle uyku moduna geçen Supabase projesini uyandırmak için panele girip <strong>"Restore Project"</strong> butonuna basabilirsiniz.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <a
              href="https://supabase.com/dashboard/project/zubhjybqzcpplultpsgt"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors shadow-sm"
            >
              Supabase Paneline Git ↗
            </a>
            <button
              onClick={() => refresh()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 transition-colors shadow-sm disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
              Yeniden Dene
            </button>
          </div>
        </div>
      )}

      {/* KPI Cards (Clean, Minimalist Design) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="card p-4">
          <span className="text-xs font-medium text-gray-500 block">Toplam Fatura</span>
          <p className="mt-2 text-xl font-bold text-gray-900">{kpis.totalCount} Kurum</p>
          <p className="text-[11px] text-gray-400 mt-0.5">kayıtlı abonelik</p>
        </div>

        <div className="card p-4">
          <span className="text-xs font-medium text-gray-500 block">Ödenecek Tutar</span>
          <p className="mt-2 text-xl font-bold text-red-600" style={{ fontFamily: 'Calibri, sans-serif' }}>
            {formatTRY(kpis.totalUnpaidAmount)}
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5">bekleyen faturalar</p>
        </div>

        <div className="card p-4">
          <span className="text-xs font-medium text-gray-500 block">Bu Ay Ödenen</span>
          <p className="mt-2 text-xl font-bold text-emerald-700" style={{ fontFamily: 'Calibri, sans-serif' }}>
            {formatTRY(kpis.paidThisMonth)}
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5">ödenmiş faturalar</p>
        </div>

        <div className="card p-4">
          <span className="text-xs font-medium text-gray-500 block">7 Gün İçinde Vade</span>
          <p className="mt-2 text-xl font-bold text-amber-700" style={{ fontFamily: 'Calibri, sans-serif' }}>
            {formatTRY(kpis.in7DaysAmount)}
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5">{kpis.in7DaysCount} fatura yaklaşıyor</p>
        </div>

        <div className="card p-4">
          <span className="text-xs font-medium text-gray-500 block">Son 3 Gün (Kritik Vade)</span>
          <p className="mt-2 text-xl font-bold text-red-700">{kpis.overdueCount} Adet</p>
          <p className="text-[11px] text-gray-400 mt-0.5">yaklaşan son ödeme</p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="card p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-80">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                className="input w-full pl-9 pr-4 text-sm"
                placeholder="Fatura adı, abone no veya açıklama ara..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                  selectedCategory === 'all'
                    ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Tümü
              </button>
              <button
                type="button"
                onClick={() => setSelectedCategory(selectedCategory === 'elektrik' ? 'all' : 'elektrik')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                  selectedCategory === 'elektrik'
                    ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                }`}
              >
                <Zap size={13} />
                Elektrik
              </button>
              <button
                type="button"
                onClick={() => setSelectedCategory(selectedCategory === 'su' ? 'all' : 'su')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                  selectedCategory === 'su'
                    ? 'border-sky-500 bg-sky-500 text-white shadow-sm'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-sky-50 hover:text-sky-700 hover:border-sky-200'
                }`}
              >
                <Droplets size={13} />
                Su
              </button>
              <button
                type="button"
                onClick={() => setSelectedCategory(selectedCategory === 'dogalgaz' ? 'all' : 'dogalgaz')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                  selectedCategory === 'dogalgaz'
                    ? 'border-orange-500 bg-orange-500 text-white shadow-sm'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-200'
                }`}
              >
                <Flame size={13} />
                Doğalgaz
              </button>
              <button
                type="button"
                onClick={() => setSelectedCategory(selectedCategory === 'internet_telefon' ? 'all' : 'internet_telefon')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                  selectedCategory === 'internet_telefon'
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
                }`}
              >
                <Wifi size={13} />
                İnternet / Tel
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5">
              <Filter size={14} className="text-gray-400" />
              <select
                className="bg-transparent text-xs font-semibold text-gray-700 focus:outline-none cursor-pointer"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                <option value="all">Tüm Hizmetler</option>
                {Object.entries(billCategoryConfig).map(([k, cfg]) => (
                  <option key={k} value={k}>{cfg.label}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5">
              <select
                className="bg-transparent text-xs font-semibold text-gray-700 focus:outline-none cursor-pointer"
                value={selectedAutoPayment}
                onChange={(e) => setSelectedAutoPayment(e.target.value)}
              >
                <option value="all">Tüm Talimatlar</option>
                <option value="auto">Otomatik Talimatlı</option>
                <option value="manual">Talimatsız (Manuel)</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5">
              <select
                className="bg-transparent text-xs font-semibold text-gray-700 focus:outline-none cursor-pointer"
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
              >
                <option value="all">Tüm Durumlar</option>
                <option value="odenecek">Ödenecekler</option>
                <option value="odendi">Ödenenler</option>
                <option value="gecikmede">Gecikmede Olanlar</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main Table (Clean, Corporate, Minimalist) */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead>
              <tr className="bg-gray-50/80">
                <th className="table-th w-10 text-center font-bold text-red-600 !text-sm">#</th>
                <th className="table-th text-left font-bold text-red-600 !text-sm">Fatura / Kurum Adı</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Abone / Tesisat No</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Hizmet Türü</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Otomatik Talimat</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Son Ödeme Tarihi</th>
                <th className="table-th text-right font-bold text-red-600 !text-sm">Fatura Tutarı</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Belge</th>
                <th className="table-th text-center font-bold text-red-600 !text-sm">Durum & İşlem</th>
                <th className="table-th w-12 text-center font-bold text-red-600 !text-sm">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {loading && bills.length === 0 ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="table-td text-center"><div className="h-4 w-4 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td"><div className="h-4 w-36 bg-gray-200 rounded" /></td>
                    <td className="table-td text-center"><div className="h-4 w-24 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td text-center"><div className="h-4 w-16 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td text-center"><div className="h-4 w-20 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td text-center"><div className="h-4 w-20 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td text-right"><div className="h-4 w-20 bg-gray-200 rounded ml-auto" /></td>
                    <td className="table-td text-center"><div className="h-4 w-12 bg-gray-100 rounded mx-auto" /></td>
                    <td className="table-td text-center"><div className="h-5 w-20 bg-gray-100 rounded-full mx-auto" /></td>
                    <td className="table-td text-center"><div className="h-4 w-4 bg-gray-100 rounded mx-auto" /></td>
                  </tr>
                ))
              ) : filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-gray-400">
                    Kayıtlı fatura veya filtreye uyan sonuç bulunamadı.
                  </td>
                </tr>
              ) : (
                filteredBills.map((b, index) => {
                  const catLabel = billCategoryConfig[b.category]?.label || b.category;
                  const resolved = resolvedMap.get(b.id) ?? resolveBillDueDate(b);
                  const isUrgent3Days = resolved.effectiveStatus !== 'odendi' && resolved.diffDays >= 0 && resolved.diffDays <= 3;

                  return (
                    <tr
                      key={b.id}
                      className={`transition-colors group/row ${
                        isUrgent3Days
                          ? 'bg-red-50/40 hover:bg-red-50/70'
                          : 'hover:bg-gray-50/60'
                      }`}
                    >
                      {/* # */}
                      <td className="table-td text-center text-gray-400 font-medium text-xs !px-1">
                        {index + 1}
                      </td>

                      {/* Name with clickable blue link */}
                      <td className="table-td !py-2.5">
                        <div className="min-w-0">
                          <button
                            onClick={() => navigate(`/finans/faturalar/${b.id}`)}
                            className="font-bold text-blue-600 hover:text-blue-800 hover:underline text-left block truncate text-[15px]"
                            title="Cari hareketlerini ve geçmiş faturaları görüntüle"
                          >
                            {b.name}
                          </button>
                          {b.notes && (
                            <div className="text-[11px] text-gray-400 truncate max-w-[240px] mt-0.5" title={b.notes}>
                              {b.notes}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Subscriber No (Inline edit) */}
                      <InlineTextCell
                        value={b.subscriberNo}
                        displayValue={
                          <span className="font-mono text-sm font-semibold text-gray-800">
                            {b.subscriberNo || <span className="text-gray-300 font-normal">Girilmedi</span>}
                          </span>
                        }
                        onSave={(val) => updateBill(b.id, { subscriberNo: val })}
                        className="text-center"
                        inputClassName="text-center font-mono"
                        placeholder="Abone no..."
                      />

                      {/* Category */}
                      <td className="table-td text-center">
                        <span className="text-xs font-medium text-gray-700">
                          {catLabel}
                        </span>
                      </td>

                      {/* Otomatik Talimat */}
                      <InlineTextCell
                        value={b.autoPayment ? (b.autoPaymentBank || 'Var') : ''}
                        displayValue={
                          b.autoPayment ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200/60">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                              <span className="truncate max-w-[140px]">{b.autoPaymentBank || 'Talimatlı'}</span>
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400 font-medium">Yok</span>
                          )
                        }
                        onSave={(val) => {
                          const trimmed = val.trim();
                          if (!trimmed || trimmed.toLocaleLowerCase('tr-TR') === 'yok' || trimmed === '-') {
                            updateBill(b.id, { autoPayment: false, autoPaymentBank: '' });
                          } else {
                            updateBill(b.id, { autoPayment: true, autoPaymentBank: trimmed.toLocaleLowerCase('tr-TR') === 'var' ? '' : trimmed });
                          }
                        }}
                        className="text-center"
                        inputClassName="text-center text-xs font-medium"
                        placeholder="Talimat bankası..."
                      />

                      {/* Due Date */}
                      <td className="table-td text-center !px-2">
                        <BillDueDateCell
                          dueDate={resolved.date}
                          billStatus={resolved.effectiveStatus}
                          lastPaidAt={b.lastPaidAt}
                          adjusted={resolved.adjusted}
                          nominalDay={resolved.nominalDay}
                        />
                      </td>

                      {/* Amount */}
                      <InlineTextCell
                        value={String(b.currentAmount)}
                        displayValue={
                          <span className="font-bold text-gray-900 text-base" style={{ fontFamily: 'Calibri, sans-serif' }}>
                            {formatTRY(b.currentAmount)}
                          </span>
                        }
                        onSave={(val) => {
                          const clean = val.replace(/[^0-9.,]/g, '').replace(',', '.');
                          const num = parseFloat(clean) || 0;
                          updateBill(b.id, { currentAmount: num });
                        }}
                        className="text-right"
                        inputClassName="text-right font-bold"
                      />

                      {/* Belge (PDF / Görsel) */}
                      <td className="table-td text-center !px-2">
                        <div className="inline-flex items-center justify-center gap-1">
                          {b.filePath && (
                            <button
                              type="button"
                              onClick={() => void handleOpenBillDoc(b.filePath!)}
                              className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
                              title={b.fileName ? `Belgeyi Aç (${b.fileName})` : 'Fatura Belgesini Aç'}
                            >
                              <Eye size={14} />
                            </button>
                          )}
                          <label
                            className={`p-1.5 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600 cursor-pointer transition-colors ${uploadingBillId === b.id ? 'opacity-50 pointer-events-none' : ''}`}
                            title={b.filePath ? 'Yeni PDF / Görsel Yükle (Değiştir)' : 'Fatura PDF / Dekont Görseli Yükle'}
                          >
                            {b.filePath ? <FileText size={14} /> : <Upload size={14} />}
                            <input
                              hidden
                              type="file"
                              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleUploadBillDoc(b, f);
                                e.currentTarget.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </td>

                      {/* Status Button */}
                      <td className="table-td text-center !px-2">
                        <button
                          onClick={() => toggleBillStatus(b.id)}
                          className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                            resolved.effectiveStatus === 'odendi'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
                          }`}
                          title="Durumu değiştirmek için tıklayın"
                        >
                          {resolved.effectiveStatus === 'odendi' ? 'Ödendi' : 'Ödenecek'}
                        </button>
                      </td>

                      {/* Actions */}
                      <td className="table-td text-center !px-1">
                        <BillRowMenu
                          bill={b}
                          onEdit={() => {
                            setEditingBill(b);
                            setBillModalOpen(true);
                          }}
                          onDelete={() => deleteBill(b.id)}
                          onToggleStatus={() => toggleBillStatus(b.id)}
                          onAddInvoice={() => setInvoiceModalBill(b)}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bill Modal */}
      <BillModal
        open={billModalOpen}
        onClose={() => {
          setBillModalOpen(false);
          setEditingBill(null);
        }}
        onSubmit={handleSaveBill}
        bill={editingBill}
      />

      {/* Invoice Modal */}
      {invoiceModalBill && (
        <InvoiceModal
          open={Boolean(invoiceModalBill)}
          onClose={() => setInvoiceModalBill(null)}
          onSubmit={handleSaveInvoice}
          billId={invoiceModalBill.id}
          billName={invoiceModalBill.name}
        />
      )}
    </div>
  );
}
