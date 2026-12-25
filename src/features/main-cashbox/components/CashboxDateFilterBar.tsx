import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  X, 
  RefreshCw, 
  ArrowRight,
  Maximize2,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from 'lucide-react';

export interface SearchResultItem {
  date: string;
  category: string;
  description: string;
  bankOrType?: string;
  amount: string | number;
}

export const shiftDate = (dateStr: string, days: number): string => {
  if (!dateStr) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

export const getTodayStr = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const getYesterdayStr = (): string => {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const formatDateTr = (dateStr?: string | null): string => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    return `${d}.${m}.${y}`;
  }
  return String(dateStr);
};

const formatMoney = (val: number): string => {
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(val);
};

const parseNum = (val: string | number | undefined | null): number => {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return val;
  const clean = String(val).replace(/\./g, '').replace(/,/g, '.').trim();
  const n = parseFloat(clean);
  return isNaN(n) ? 0 : n;
};

type SortField = 'date' | 'category' | 'description' | 'bankOrType' | 'amount';
type SortDirection = 'asc' | 'desc';

interface SortConfig {
  field: SortField;
  dir: SortDirection;
}

const toSortableDateKey = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  const trMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (trMatch) {
    const [, d, m, y] = trMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return s;
};

const sortSearchItems = (items: SearchResultItem[], config: SortConfig): SearchResultItem[] => {
  const factor = config.dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    let cmp = 0;
    switch (config.field) {
      case 'date':
        cmp = toSortableDateKey(a.date).localeCompare(toSortableDateKey(b.date));
        break;
      case 'category':
        cmp = (a.category || '').localeCompare(b.category || '', 'tr-TR');
        break;
      case 'description':
        cmp = (a.description || '').localeCompare(b.description || '', 'tr-TR');
        break;
      case 'bankOrType':
        cmp = (a.bankOrType || '').localeCompare(b.bankOrType || '', 'tr-TR');
        break;
      case 'amount':
        cmp = parseNum(a.amount) - parseNum(b.amount);
        break;
    }
    if (cmp !== 0) return cmp * factor;
    return toSortableDateKey(b.date).localeCompare(toSortableDateKey(a.date));
  });
};

interface CashboxDateFilterBarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  isRange: boolean;
  setIsRange: (isRange: boolean) => void;
  startDate: string;
  setStartDate: (date: string) => void;
  endDate: string;
  setEndDate: (date: string) => void;
  placeholder?: string;
  onPrevDay?: () => void;
  onNextDay?: () => void;
  onToday?: () => void;
  // Live search results
  searchResults?: SearchResultItem[];
  isSearching?: boolean;
  onSelectResult?: (date: string) => void;
  extraActions?: React.ReactNode;
  moduleTitle?: string;
}

export function CashboxDateFilterBar({
  searchQuery,
  setSearchQuery,
  selectedDate,
  setSelectedDate,
  isRange,
  setIsRange,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  placeholder = 'Açıklama, cari veya banka ara... (örn: tarım, akbank, celo)',
  onPrevDay,
  onNextDay,
  onToday,
  searchResults,
  isSearching = false,
  onSelectResult,
  extraActions,
  moduleTitle
}: CashboxDateFilterBarProps) {
  const handlePrev = () => {
    if (onPrevDay) {
      onPrevDay();
    } else {
      setSelectedDate(shiftDate(selectedDate, -1));
      setIsRange(false);
    }
  };

  const handleNext = () => {
    if (onNextDay) {
      onNextDay();
    } else {
      setSelectedDate(shiftDate(selectedDate, 1));
      setIsRange(false);
    }
  };

  const handleCurrentDay = () => {
    if (onToday) {
      onToday();
    } else {
      setSelectedDate(getTodayStr());
      setIsRange(false);
    }
  };

  const [isDetailedOpen, setIsDetailedOpen] = useState(false);
  const [detailFilter, setDetailFilter] = useState('');
  const [inlineSort, setInlineSort] = useState<SortConfig>({ field: 'date', dir: 'desc' });
  const [cikisSort, setCikisSort] = useState<SortConfig>({ field: 'date', dir: 'desc' });
  const [girisSort, setGirisSort] = useState<SortConfig>({ field: 'date', dir: 'desc' });

  const toggleSort = (
    setter: React.Dispatch<React.SetStateAction<SortConfig>>,
    field: SortField
  ) => {
    setter((prev) => {
      if (prev.field === field) {
        return { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      }
      const defaultDir: SortDirection = field === 'date' || field === 'amount' ? 'desc' : 'asc';
      return { field, dir: defaultDir };
    });
  };

  const renderSortIcon = (config: SortConfig, field: SortField, activeColorClass = 'text-brand-600') => {
    if (config.field !== field) {
      return <ArrowUpDown size={12} className="text-gray-400 group-hover/th:text-gray-600 transition-colors shrink-0" />;
    }
    return config.dir === 'asc' ? (
      <ArrowUp size={12} className={`${activeColorClass} shrink-0`} />
    ) : (
      <ArrowDown size={12} className={`${activeColorClass} shrink-0`} />
    );
  };

  const showSearchResults = searchResults !== undefined && searchQuery.trim().length >= 2;

  useEffect(() => {
    if (!isDetailedOpen) {
      setDetailFilter('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDetailedOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailedOpen]);

  const sortedInlineResults = useMemo(() => {
    if (!showSearchResults || !searchResults) return [];
    return sortSearchItems(searchResults, inlineSort);
  }, [searchResults, showSearchResults, inlineSort]);

  const { cikisResults, girisResults, cikisTotal, girisTotal, filteredDetailedCount } = useMemo(() => {
    const list = showSearchResults ? (searchResults || []) : [];
    const fNorm = detailFilter.trim().toLocaleLowerCase('tr-TR');
    const cikis: SearchResultItem[] = [];
    const giris: SearchResultItem[] = [];
    let cSum = 0;
    let gSum = 0;
    let count = 0;

    for (const item of list) {
      if (fNorm) {
        const hay = `${formatDateTr(item.date)} ${item.date} ${item.description} ${item.bankOrType || ''} ${item.amount}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(fNorm)) continue;
      }
      count++;
      const cat = (item.category || '').toUpperCase();
      const val = parseNum(item.amount);
      if (cat.includes('GİRİŞ') || cat.includes('GIRIS')) {
        giris.push(item);
        gSum += val;
      } else {
        cikis.push(item);
        cSum += val;
      }
    }

    return {
      cikisResults: sortSearchItems(cikis, cikisSort),
      girisResults: sortSearchItems(giris, girisSort),
      cikisTotal: cSum,
      girisTotal: gSum,
      filteredDetailedCount: count
    };
  }, [searchResults, showSearchResults, detailFilter, cikisSort, girisSort]);

  return (
    <div className="space-y-3 no-print">
      {/* Üst Arama & Tarih Navigasyon Çubuğu */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Arama Input */}
          <div className="relative flex-1 min-w-[280px] max-w-lg">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchQuery.trim().length >= 2 && searchResults !== undefined) {
                  e.preventDefault();
                  setIsDetailedOpen(true);
                }
              }}
              placeholder={placeholder}
              className="w-full pl-9 pr-20 py-1.5 text-xs bg-gray-50/80 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white transition-all font-medium"
            />
            {searchQuery.trim().length >= 2 && searchResults !== undefined && (
              <button
                type="button"
                onClick={() => setIsDetailedOpen(true)}
                className="absolute right-8 top-1/2 -translate-y-1/2 text-[10px] font-bold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                title="Detaylı Sayfada Aç (Enter)"
              >
                Enter ↵
              </button>
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                title="Aramayı Temizle"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Hızlı Tarih Seçici / Navigasyon (< 📅 05.09.2026 > Bugün) */}
          <div className="flex items-center bg-gray-50 border border-gray-300 rounded-lg p-0.5 shadow-xs">
            <button
              type="button"
              onClick={handlePrev}
              title="Önceki Gün"
              className="p-1.5 text-gray-600 hover:text-black hover:bg-white rounded transition-colors"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white border border-gray-200 rounded text-xs font-bold text-gray-800 shadow-2xs">
              <Calendar size={14} className="text-blue-600 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setIsRange(false);
                }}
                className="bg-transparent border-0 font-bold text-gray-900 focus:outline-none cursor-pointer text-xs"
              />
            </div>

            <button
              type="button"
              onClick={handleNext}
              title="Sonraki Gün"
              className="p-1.5 text-gray-600 hover:text-black hover:bg-white rounded transition-colors"
            >
              <ChevronRight size={16} />
            </button>

            <button
              type="button"
              onClick={handleCurrentDay}
              className="ml-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 rounded transition-colors"
            >
              Bugün
            </button>
          </div>

          {/* Tarih Aralığı Filtresi (ARALIK: [Date] - [Date]) */}
          <div className="flex items-center gap-1.5 bg-gray-50/80 border border-gray-200 rounded-lg px-2.5 py-1 text-gray-600">
            <label className="flex items-center gap-1.5 cursor-pointer select-none font-bold uppercase tracking-wider text-[11px]">
              <input
                type="checkbox"
                checked={isRange}
                onChange={(e) => setIsRange(e.target.checked)}
                className="rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              ARALIK:
            </label>
            <div className={`flex items-center gap-1 transition-opacity duration-200 ${isRange ? 'opacity-100' : 'opacity-40'}`}>
              <input
                type="date"
                value={startDate}
                onChange={e => {
                  setStartDate(e.target.value);
                  setIsRange(true);
                }}
                className="px-2 py-0.5 bg-white border border-gray-300 rounded text-xs font-bold text-gray-800"
              />
              <span className="text-gray-400">-</span>
              <input
                type="date"
                value={endDate}
                onChange={e => {
                  setEndDate(e.target.value);
                  setIsRange(true);
                }}
                className="px-2 py-0.5 bg-white border border-gray-300 rounded text-xs font-bold text-gray-800"
              />
            </div>
          </div>

          {extraActions && (
            <div className="flex items-center gap-2">
              {extraActions}
            </div>
          )}
        </div>
      </div>

      {/* Arama Sonuçları Paneli (Arama Yapıldığında Açılır) */}
      {showSearchResults && (
        <div className="bg-white border-2 border-brand-500/80 rounded-xl shadow-md p-4 space-y-3 no-print transition-all">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-brand-50 flex items-center justify-center text-brand-600">
                <Search size={16} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {moduleTitle && (
                    <span className="text-[11px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                      {moduleTitle}
                    </span>
                  )}
                  <h3 className="text-sm font-black text-gray-900">
                    Arama Sonuçları:
                  </h3>
                  <span className="text-brand-700 bg-brand-50 border border-brand-200 px-2 py-0.5 rounded-full text-xs font-bold">
                    "{searchQuery}"
                  </span>
                  {isSearching && (
                    <span className="inline-flex items-center gap-1 text-xs text-brand-600 font-bold animate-pulse">
                      <RefreshCw size={12} className="animate-spin" /> Arıyor...
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 font-medium">
                  <span className="font-semibold text-emerald-700">Yalnızca {moduleTitle || 'bu modüle'} ait kayıtlar taranmaktadır.</span>{' '}
                  {isRange ? `${formatDateTr(startDate)} ile ${formatDateTr(endDate)} tarihleri arasında` : 'Tüm tarihlerde'}{' '}
                  toplam <span className="font-bold text-gray-900">{searchResults.length}</span> eşleşen hareket bulundu.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[10px] uppercase font-bold text-gray-400">Bulunan Toplam Tutar</div>
                <div className="text-sm font-black font-mono text-emerald-600">
                  {formatMoney(
                    searchResults.reduce((sum, item) => sum + parseNum(item.amount), 0)
                  )} ₺
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDetailedOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                title="Sol Çıkış / Sağ Giriş Detaylı Sayfada Görüntüle (Enter)"
              >
                <Maximize2 size={13} />
                <span>Detaylı Aç (Enter)</span>
              </button>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors cursor-pointer"
                title="Aramayı Kapat"
              >
                <X size={14} />
                <span>Kapat</span>
              </button>
            </div>
          </div>

          {/* Sonuç Tablosu */}
          {searchResults.length === 0 ? (
            <div className="py-6 text-center text-gray-500 text-xs font-semibold">
              {isSearching ? 'Kayıtlar aranıyor...' : `"${searchQuery}" ile eşleşen herhangi bir hareket bulunamadı.`}
            </div>
          ) : (
            <div className="max-h-[360px] overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-gray-50 text-[11px] font-black uppercase text-gray-600 sticky top-0 border-b border-gray-200 z-10 select-none">
                  <tr>
                    <th
                      onClick={() => toggleSort(setInlineSort, 'date')}
                      className="py-2.5 px-3 cursor-pointer hover:bg-gray-100 transition-colors group/th"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Tarih</span>
                        {renderSortIcon(inlineSort, 'date')}
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort(setInlineSort, 'category')}
                      className="py-2.5 px-3 cursor-pointer hover:bg-gray-100 transition-colors group/th"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Kategori</span>
                        {renderSortIcon(inlineSort, 'category')}
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort(setInlineSort, 'description')}
                      className="py-2.5 px-3 cursor-pointer hover:bg-gray-100 transition-colors group/th"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Açıklama / Cari</span>
                        {renderSortIcon(inlineSort, 'description')}
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort(setInlineSort, 'bankOrType')}
                      className="py-2.5 px-3 cursor-pointer hover:bg-gray-100 transition-colors group/th"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Banka / Tür</span>
                        {renderSortIcon(inlineSort, 'bankOrType')}
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort(setInlineSort, 'amount')}
                      className="py-2.5 px-3 text-right cursor-pointer hover:bg-gray-100 transition-colors group/th"
                    >
                      <span className="inline-flex items-center justify-end gap-1">
                        <span>Tutar</span>
                        {renderSortIcon(inlineSort, 'amount')}
                      </span>
                    </th>
                    <th className="py-2.5 px-3 text-center w-24">Git</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {sortedInlineResults.map((item, idx) => {
                    const badgeColor = 
                      item.category.includes('GİRİŞ') ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      item.category.includes('ÇIKIŞ') ? 'bg-rose-50 text-rose-700 border-rose-200' :
                      item.category.includes('POS') ? 'bg-amber-50 text-amber-700 border-amber-200' :
                      item.category.includes('CARİ') ? 'bg-purple-50 text-purple-700 border-purple-200' :
                      'bg-blue-50 text-blue-700 border-blue-200';

                    return (
                      <tr 
                        key={idx} 
                        className="hover:bg-amber-50/60 transition-colors cursor-pointer group"
                        onClick={() => {
                          if (onSelectResult) {
                            onSelectResult(item.date);
                          } else {
                            setSelectedDate(item.date);
                            setIsRange(false);
                          }
                        }}
                      >
                        <td className="py-2.5 px-3 font-bold text-gray-900 whitespace-nowrap">
                          <span className="flex items-center gap-1.5 font-mono">
                            <Calendar size={13} className="text-gray-400 group-hover:text-brand-600" />
                            {formatDateTr(item.date)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black border ${badgeColor}`}>
                            {item.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-black text-gray-900 uppercase">
                          {item.description}
                        </td>
                        <td className="py-2.5 px-3 text-gray-600 font-bold uppercase">
                          {item.bankOrType || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                          {formatMoney(parseNum(item.amount))} ₺
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 group-hover:text-brand-700 bg-brand-50 group-hover:bg-brand-100 px-2 py-0.5 rounded">
                            Git <ArrowRight size={11} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {/* Detaylı Tam Ekran Arama Sayfası (Sol Taraf: ÇIKIŞ | Sağ Taraf: GİRİŞ) */}
      {isDetailedOpen && searchResults !== undefined && (
        <div className="fixed inset-0 z-50 bg-slate-100 flex flex-col no-print">
          {/* Üst Sabit Başlık */}
          <div className="bg-white border-b border-gray-200 shadow-xs px-5 py-3.5 shrink-0">
            <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-xs">
                  <Search size={18} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {moduleTitle && (
                      <span className="text-[11px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                        {moduleTitle}
                      </span>
                    )}
                    <h2 className="text-base font-black text-gray-900">
                      Detaylı Hareket Dökümü
                    </h2>
                    {isSearching && (
                      <span className="inline-flex items-center gap-1 text-xs text-brand-600 font-bold animate-pulse">
                        <RefreshCw size={12} className="animate-spin" /> Aranıyor...
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 font-medium mt-0.5">
                    {showSearchResults ? (
                      <>
                        {isRange ? `${formatDateTr(startDate)} – ${formatDateTr(endDate)} tarihleri arasında` : 'Tüm tarihlerde'}{' '}
                        toplam <span className="font-bold text-gray-900">{filteredDetailedCount}</span> hareket bulundu
                        (<span className="text-rose-600 font-bold">{cikisResults.length} Çıkış</span> •{' '}
                        <span className="text-emerald-600 font-bold">{girisResults.length} Giriş</span>)
                      </>
                    ) : (
                      'Arama yapmak için en az 2 karakter yazın...'
                    )}
                  </p>
                </div>
              </div>

              {/* Detaylı Sayfa İçi Arama & Süzme Kutuları */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[300px] max-w-xl">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Yeni arama yap... (örn: bozbeyoğlu)"
                    autoFocus
                    className="w-full pl-9 pr-8 py-2 text-xs bg-gray-50 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white font-semibold"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setDetailFilter('');
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                      title="Aramayı Temizle"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <div className="relative flex-1 min-w-[160px]">
                  <input
                    type="text"
                    value={detailFilter}
                    onChange={(e) => setDetailFilter(e.target.value)}
                    placeholder="Sonuçlarda süz... (tarih, tutar, not)"
                    className="w-full pl-3 pr-7 py-2 text-xs bg-amber-50/50 border border-amber-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 focus:bg-white font-medium"
                  />
                  {detailFilter && (
                    <button
                      type="button"
                      onClick={() => setDetailFilter('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                      title="Süzgeci Temizle"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Özet Tutarlar + Kapat */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 text-right">
                  <div className="text-[10px] font-black uppercase text-rose-500 tracking-wider">Toplam Çıkış</div>
                  <div className="text-sm font-black font-mono text-rose-700">{formatMoney(cikisTotal)} ₺</div>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5 text-right">
                  <div className="text-[10px] font-black uppercase text-emerald-600 tracking-wider">Toplam Giriş</div>
                  <div className="text-sm font-black font-mono text-emerald-700">{formatMoney(girisTotal)} ₺</div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-right">
                  <div className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Net Fark</div>
                  <div className={`text-sm font-black font-mono ${girisTotal - cikisTotal >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatMoney(girisTotal - cikisTotal)} ₺
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDetailedOpen(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-gray-900 hover:bg-gray-800 text-white rounded-lg shadow-xs transition-colors cursor-pointer"
                  title="Kapat (ESC)"
                >
                  <X size={15} />
                  <span>Kapat (ESC)</span>
                </button>
              </div>
            </div>
          </div>

          {/* Ana İçerik: Sol Taraf ÇIKIŞ | Sağ Taraf GİRİŞ */}
          <div className="flex-1 overflow-y-auto p-5">
            <div className="max-w-[1600px] mx-auto grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* SOL TARAF: ÇIKIŞ */}
              <div className="bg-white border border-rose-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
                <div className="bg-rose-50/90 border-b border-rose-200 px-4 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center">
                      <ArrowUpRight size={16} />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-rose-900 tracking-wide">ÇIKIŞ HAREKETLERİ</h3>
                      <p className="text-[11px] font-semibold text-rose-600">{cikisResults.length} kayıt listeleniyor</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-rose-500">Çıkış Toplamı</div>
                    <div className="text-sm font-black font-mono text-rose-700">{formatMoney(cikisTotal)} ₺</div>
                  </div>
                </div>

                {cikisResults.length === 0 ? (
                  <div className="py-12 text-center text-xs font-semibold text-gray-400">
                    "{searchQuery}" için çıkış hareketi bulunamadı.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-[11px] font-black uppercase text-gray-600 border-b border-gray-200 select-none">
                        <tr>
                          <th
                            onClick={() => toggleSort(setCikisSort, 'date')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-rose-50/70 transition-colors group/th"
                            title="Tarihe göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Tarih</span>
                              {renderSortIcon(cikisSort, 'date', 'text-rose-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setCikisSort, 'description')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-rose-50/70 transition-colors group/th"
                            title="Açıklama / Cari adına göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Açıklama / Cari</span>
                              {renderSortIcon(cikisSort, 'description', 'text-rose-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setCikisSort, 'bankOrType')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-rose-50/70 transition-colors group/th"
                            title="Banka / Tür'e göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Banka / Tür</span>
                              {renderSortIcon(cikisSort, 'bankOrType', 'text-rose-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setCikisSort, 'amount')}
                            className="py-2.5 px-3 text-right cursor-pointer hover:bg-rose-50/70 transition-colors group/th"
                            title="Tutara göre sırala"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>Tutar</span>
                              {renderSortIcon(cikisSort, 'amount', 'text-rose-600')}
                            </span>
                          </th>
                          <th className="py-2.5 px-3 text-center w-16">Git</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {cikisResults.map((item, idx) => (
                          <tr
                            key={`cikis-${idx}`}
                            className="hover:bg-rose-50/50 transition-colors cursor-pointer group"
                            onClick={() => {
                              setIsDetailedOpen(false);
                              if (onSelectResult) {
                                onSelectResult(item.date);
                              } else {
                                setSelectedDate(item.date);
                                setIsRange(false);
                              }
                            }}
                          >
                            <td className="py-2.5 px-3 font-mono font-bold text-gray-800 whitespace-nowrap">
                              {formatDateTr(item.date)}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-gray-900 uppercase">
                              {item.description}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-gray-600 uppercase whitespace-nowrap">
                              {item.bankOrType || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                              {formatMoney(parseNum(item.amount))} ₺
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-brand-600 bg-brand-50 group-hover:bg-brand-100 px-2 py-0.5 rounded">
                                Git <ArrowRight size={11} />
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-rose-50/70 border-t-2 border-rose-200 font-black text-xs">
                        <tr>
                          <td colSpan={3} className="py-2.5 px-3 text-rose-900 uppercase">ÇIKIŞ TOPLAMI ({cikisResults.length} Adet)</td>
                          <td className="py-2.5 px-3 text-right font-mono text-rose-700">{formatMoney(cikisTotal)} ₺</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* SAĞ TARAF: GİRİŞ */}
              <div className="bg-white border border-emerald-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
                <div className="bg-emerald-50/90 border-b border-emerald-200 px-4 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                      <ArrowDownLeft size={16} />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-emerald-900 tracking-wide">GİRİŞ HAREKETLERİ</h3>
                      <p className="text-[11px] font-semibold text-emerald-600">{girisResults.length} kayıt listeleniyor</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-emerald-600">Giriş Toplamı</div>
                    <div className="text-sm font-black font-mono text-emerald-700">{formatMoney(girisTotal)} ₺</div>
                  </div>
                </div>

                {girisResults.length === 0 ? (
                  <div className="py-12 text-center text-xs font-semibold text-gray-400">
                    "{searchQuery}" için giriş hareketi bulunamadı.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-[11px] font-black uppercase text-gray-600 border-b border-gray-200 select-none">
                        <tr>
                          <th
                            onClick={() => toggleSort(setGirisSort, 'date')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-emerald-50/70 transition-colors group/th"
                            title="Tarihe göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Tarih</span>
                              {renderSortIcon(girisSort, 'date', 'text-emerald-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setGirisSort, 'description')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-emerald-50/70 transition-colors group/th"
                            title="Açıklama / Cari adına göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Açıklama / Cari</span>
                              {renderSortIcon(girisSort, 'description', 'text-emerald-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setGirisSort, 'bankOrType')}
                            className="py-2.5 px-3 cursor-pointer hover:bg-emerald-50/70 transition-colors group/th"
                            title="Banka / Tür'e göre sırala"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Banka / Tür</span>
                              {renderSortIcon(girisSort, 'bankOrType', 'text-emerald-600')}
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSort(setGirisSort, 'amount')}
                            className="py-2.5 px-3 text-right cursor-pointer hover:bg-emerald-50/70 transition-colors group/th"
                            title="Tutara göre sırala"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>Tutar</span>
                              {renderSortIcon(girisSort, 'amount', 'text-emerald-600')}
                            </span>
                          </th>
                          <th className="py-2.5 px-3 text-center w-16">Git</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {girisResults.map((item, idx) => (
                          <tr
                            key={`giris-${idx}`}
                            className="hover:bg-emerald-50/50 transition-colors cursor-pointer group"
                            onClick={() => {
                              setIsDetailedOpen(false);
                              if (onSelectResult) {
                                onSelectResult(item.date);
                              } else {
                                setSelectedDate(item.date);
                                setIsRange(false);
                              }
                            }}
                          >
                            <td className="py-2.5 px-3 font-mono font-bold text-gray-800 whitespace-nowrap">
                              {formatDateTr(item.date)}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-gray-900 uppercase">
                              {item.description}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-gray-600 uppercase whitespace-nowrap">
                              {item.bankOrType || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                              {formatMoney(parseNum(item.amount))} ₺
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-brand-600 bg-brand-50 group-hover:bg-brand-100 px-2 py-0.5 rounded">
                                Git <ArrowRight size={11} />
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-emerald-50/70 border-t-2 border-emerald-200 font-black text-xs">
                        <tr>
                          <td colSpan={3} className="py-2.5 px-3 text-emerald-900 uppercase">GİRİŞ TOPLAMI ({girisResults.length} Adet)</td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{formatMoney(girisTotal)} ₺</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
