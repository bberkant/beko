import type { CreditCard, Statement } from '../types';

export type BillingDateSource = 'statement' | 'estimated';

export interface ResolvedBillingDate {
  date: string;
  source: BillingDateSource;
  adjusted: boolean;
}

const fixedHolidayKeys = new Set(['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29']);
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
};

function isBusinessDay(date: Date) {
  const day = date.getDay();
  return day !== 0 && day !== 6 && !fixedHolidayKeys.has(dateKey(date).slice(5));
}

function moveToBusinessDay(value: Date, direction: -1 | 1) {
  const date = new Date(value);
  while (!isBusinessDay(date)) date.setDate(date.getDate() + direction);
  return date;
}

/**
 * Türk bankacılık sisteminde kredi kartlarının son ödeme tarihi sabit bir takvim gününden ziyade
 * Hesap Kesim Tarihi + Vade Gün Sayısı (ticari/business kartlarda +5 gün, standart kartlarda +10 gün vb.)
 * olarak hesaplanır ve hafta sonu/resmi tatile denk gelirse ilk iş gününe kayar.
 * Örneğin kesim günü 30 olan +5 gün vadeli bir kart; 31 çeken aylarda ayın 4'üne,
 * 30 çeken aylarda (Nisan, Haziran, Eylül, Kasım) ayın 5'ine (hafta sonuysa 7'sine) denk gelir.
 */
export function inferCardPaymentTermDays(statementDay: number, dueDay: number): number | null {
  const sDay = Math.max(1, Math.min(31, Number(statementDay) || 1));
  const dDay = Math.max(1, Math.min(31, Number(dueDay) || 1));
  if (dDay > sDay) {
    return dDay - sDay;
  }
  const diff31 = 31 - sDay + dDay;
  const diff30 = 30 - sDay + dDay;
  if (diff31 === 5 || diff30 === 5) return 5;
  if (diff31 === 10 || diff30 === 10) return 10;
  return null;
}

function estimatedCycles(card: CreditCard, reference: Date) {
  const sDay = Math.max(1, Math.min(31, Number(card.statementDay) || 1));
  const dDay = Math.max(1, Math.min(31, Number(card.dueDay) || 1));
  const termDays = inferCardPaymentTermDays(sDay, dDay);

  return [-2, -1, 0, 1, 2].map((offset) => {
    const targetYear = reference.getFullYear();
    const targetMonth = reference.getMonth() + offset;
    const daysInStmtMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const clampedStmtDay = Math.min(sDay, daysInStmtMonth);
    const nominalStatement = new Date(targetYear, targetMonth, clampedStmtDay);
    const statementDate = moveToBusinessDay(nominalStatement, -1);

    let nominalDue: Date;
    if (termDays !== null) {
      nominalDue = new Date(nominalStatement);
      nominalDue.setDate(nominalDue.getDate() + termDays);
    } else {
      const dueMonthOffset = dDay <= sDay ? 1 : 0;
      const daysInDueMonth = new Date(targetYear, targetMonth + dueMonthOffset + 1, 0).getDate();
      nominalDue = new Date(targetYear, targetMonth + dueMonthOffset, Math.min(dDay, daysInDueMonth));
    }

    const dueDate = moveToBusinessDay(nominalDue, 1);
    statementDate.setHours(0, 0, 0, 0);
    dueDate.setHours(0, 0, 0, 0);
    return {
      nominalStatement,
      statementDate,
      dueDate,
      adjusted: dateKey(nominalDue) !== dateKey(dueDate) || dateKey(nominalStatement) !== dateKey(statementDate),
    };
  });
}

export function resolveCardCycleDueDates(
  card: CreditCard,
  statements: Statement[],
  reference: Date | string = new Date(),
): string[] {
  const ref = typeof reference === 'string' ? parseDate(reference) : new Date(reference);
  ref.setHours(0, 0, 0, 0);

  const dueSet = new Set<string>();
  const cycles = estimatedCycles(card, ref);

  for (const cycle of cycles) {
    const dueYm = dateKey(cycle.dueDate).slice(0, 7);
    const matchingStmt = (statements || [])
      .filter((s) => s.cardId === card.id && s.paymentStatus !== 'odendi' && s.dueDate && s.dueDate.slice(0, 7) === dueYm)
      .sort((a, b) => b.statementDate.localeCompare(a.statementDate))[0];

    if (matchingStmt?.dueDate) {
      dueSet.add(matchingStmt.dueDate.slice(0, 10));
    } else {
      dueSet.add(dateKey(cycle.dueDate));
    }
  }

  return Array.from(dueSet).sort();
}

export function resolveCardDueDate(card: CreditCard, statements: Statement[], reference = new Date()): ResolvedBillingDate {
  const today = new Date(reference);
  today.setHours(0, 0, 0, 0);

  const openStatement = statements
    .filter((statement) => statement.cardId === card.id && statement.paymentStatus !== 'odendi' && statement.dueDate)
    .sort((a, b) => b.statementDate.localeCompare(a.statementDate))[0];

  if (openStatement) {
    const stmtDue = parseDate(openStatement.dueDate);
    stmtDue.setHours(0, 0, 0, 0);
    const debt = Number(card.currentDebt) || 0;
    // Eğer ekstre vadesi geçmişte kaldıysa VE kartın güncel borcu sıfırsa,
    // kartı eski ayda takılı bırakma, yeni dönemin tahmini vadesine geç
    if (stmtDue < today && debt <= 0) {
      // Bir sonraki periyoda geç
    } else {
      return { date: openStatement.dueDate.slice(0, 10), source: 'statement', adjusted: false };
    }
  }

  const cycles = estimatedCycles(card, today);
  const cycle = cycles.find((item) => item.dueDate >= today) ?? cycles[cycles.length - 1];
  return { date: dateKey(cycle.dueDate), source: 'estimated', adjusted: cycle.adjusted };
}

export function resolveCardOutstandingDebt(card: CreditCard, statements: Statement[]) {
  const openStatement = statements
    .filter((statement) => statement.cardId === card.id && statement.paymentStatus !== 'odendi')
    .sort((a, b) => b.statementDate.localeCompare(a.statementDate))[0];
  return openStatement ? Number(openStatement.totalDebt) || 0 : Number(card.currentDebt) || 0;
}

export function isCardPaymentOverdue(card: CreditCard, statements: Statement[], reference = new Date()) {
  const today = new Date(reference);
  today.setHours(0, 0, 0, 0);
  const dueDate = resolveCardDueDate(card, statements, today).date;
  return (Number(card.currentDebt) || 0) > 0 && parseDate(dueDate) < today;
}
