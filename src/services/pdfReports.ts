import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import i18n from '../i18n';
import type {
  ExpenseModel,
  IncomeModel,
  MadrasaModel,
  QarzaModel,
  StudentModel,
} from '../database/schema';
import type { StudentAttendanceSummary } from '../repositories/attendance.repository';
import type { MonthlyBreakdownRow } from '../repositories/transaction.repository';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(amount: number, currency: string, sign?: '+' | '-'): string {
  const abs = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const prefix = sign ? sign : amount < 0 ? '-' : '';
  return `<span dir="ltr">${prefix}${esc(currency)} ${abs.toLocaleString('en-US')}</span>`;
}

function baseStyles(isRTL: boolean): string {
  return `
    <style>
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        color: #0F172A;
        margin: 0;
        padding: 28px;
        direction: ${isRTL ? 'rtl' : 'ltr'};
        background: #FFFFFF;
        font-size: 12px;
        line-height: 1.5;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 3px solid #0F5132;
        padding-bottom: 14px;
        margin-bottom: 20px;
      }
      .brand-name {
        font-size: 20px;
        font-weight: 700;
        color: #0F5132;
        margin: 0;
      }
      .brand-meta {
        font-size: 11px;
        color: #64748B;
        margin-top: 2px;
      }
      .report-badge {
        background: #D1E7DD;
        color: #0A3622;
        padding: 6px 12px;
        border-radius: 999px;
        font-weight: 700;
        font-size: 11px;
      }
      .stats-row {
        display: flex;
        gap: 12px;
        margin-bottom: 20px;
      }
      .stat-box {
        flex: 1;
        background: #F8FAFC;
        border: 1px solid #E2E8F0;
        border-radius: 10px;
        padding: 12px;
      }
      .stat-label {
        font-size: 10px;
        color: #64748B;
        text-transform: uppercase;
      }
      .stat-val {
        font-size: 16px;
        font-weight: 700;
        margin-top: 4px;
      }
      .green { color: #16A34A; }
      .red { color: #DC2626; }
      .primary { color: #0F5132; }
      h3 {
        font-size: 13px;
        color: #0F5132;
        margin: 18px 0 8px 0;
        text-transform: uppercase;
        letter-spacing: 0.4px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 16px;
      }
      th {
        background: #0F5132;
        color: #FFFFFF;
        padding: 8px 10px;
        text-align: ${isRTL ? 'right' : 'left'};
        font-size: 11px;
        font-weight: 600;
      }
      td {
        padding: 7px 10px;
        border-bottom: 1px solid #E2E8F0;
        font-size: 11px;
      }
      tr:nth-child(even) td {
        background: #F8FAFC;
      }
      .num {
        text-align: ${isRTL ? 'left' : 'right'};
        font-weight: 600;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 600;
      }
      .pill-green { background: #DCFCE7; color: #166534; }
      .pill-red { background: #FEE2E2; color: #991B1B; }
      .pill-gray { background: #E2E8F0; color: #334155; }
      .footer {
        margin-top: 24px;
        padding-top: 10px;
        border-top: 1px solid #E2E8F0;
        font-size: 10px;
        color: #94A3B8;
        display: flex;
        justify-content: space-between;
      }
      .receipt-card {
        border: 1px solid #CBD5E1;
        border-radius: 14px;
        padding: 20px;
        max-width: 560px;
        margin: 0 auto;
      }
      .receipt-amount {
        font-size: 28px;
        font-weight: 800;
        margin: 12px 0;
      }
      .kv-row {
        display: flex;
        justify-content: space-between;
        padding: 8px 0;
        border-bottom: 1px dashed #E2E8F0;
      }
      .kv-key { color: #64748B; }
      .kv-val { font-weight: 600; }
    </style>
  `;
}

async function generateAndSharePdf(html: string, dialogTitle: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle,
      UTI: 'com.adobe.pdf',
    });
  } else {
    await Print.printAsync({ html });
  }
}

export async function exportMonthlyFinancePdf(params: {
  madrasa: MadrasaModel | null;
  monthLabel: string;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  incomes: IncomeModel[];
  expenses: ExpenseModel[];
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const currency = params.madrasa?.currency || 'Rs';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const net = params.totalIncome - params.totalExpense;
  const closing = params.openingBalance + net;
  const nowStr = new Date().toLocaleDateString();

  const ledgerRows = [
    ...params.incomes.map((i) => ({
      date: i.date,
      type: 'INCOME' as const,
      category: i.category,
      party: i.receivedFrom || i18n.t('finance.directDonation'),
      method: i.paymentMethod || 'CASH',
      amount: i.amount,
    })),
    ...params.expenses.map((e) => ({
      date: e.date,
      type: 'EXPENSE' as const,
      category: e.category,
      party: e.paidTo || '-',
      method: e.paymentMethod || 'CASH',
      amount: e.amount,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));

  const rowsHtml = ledgerRows
    .map(
      (r, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td dir="ltr">${esc(r.date)}</td>
        <td><span class="pill ${r.type === 'INCOME' ? 'pill-green' : 'pill-red'}">${esc(
          r.type === 'INCOME' ? i18n.t('finance.income') : i18n.t('finance.expense')
        )}</span></td>
        <td>${esc(r.category)}</td>
        <td>${esc(r.party)}</td>
        <td class="num ${r.type === 'INCOME' ? 'green' : 'red'}">${fmtMoney(
          r.amount,
          currency,
          r.type === 'INCOME' ? '+' : '-'
        )}</td>
      </tr>`
    )
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.madrasa?.address || '')} ${
            params.madrasa?.phone ? `• ${esc(params.madrasa.phone)}` : ''
          }</div>
        </div>
        <div class="report-badge">${esc(i18n.t('reports.pdfMonthlyFinance'))} — ${esc(
          params.monthLabel
        )}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('finance.openingBalance'))}</div>
          <div class="stat-val ${params.openingBalance < 0 ? 'red' : 'primary'}">${fmtMoney(params.openingBalance, currency)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('reports.totalIncome'))}</div>
          <div class="stat-val green">${fmtMoney(params.totalIncome, currency, '+')}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('reports.totalExpenses'))}</div>
          <div class="stat-val red">${fmtMoney(params.totalExpense, currency, '-')}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(
            closing < 0 ? i18n.t('finance.balanceInQarza') : i18n.t('finance.closingBalance')
          )}</div>
          <div class="stat-val ${closing < 0 ? 'red' : 'primary'}">${fmtMoney(closing, currency)}</div>
        </div>
      </div>

      <h3>${esc(i18n.t('finance.allTransactions'))} (${ledgerRows.length})</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('finance.date'))}</th>
            <th>${esc(i18n.t('common.status'))}</th>
            <th>${esc(i18n.t('finance.category'))}</th>
            <th>${esc(i18n.t('common.details'))}</th>
            <th class="num">${esc(i18n.t('finance.amount'))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="6" style="text-align:center;color:#94A3B8;">${esc(
              i18n.t('reports.noReportData')
            )}</td></tr>`
          }
        </tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - ${params.monthLabel}`);
}

export async function exportOverallStudentsPdf(params: {
  madrasa: MadrasaModel | null;
  students: StudentModel[];
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const activeCount = params.students.filter((s) => s.status === 'ACTIVE').length;
  const archivedCount = params.students.length - activeCount;
  const nowStr = new Date().toLocaleDateString();

  const rowsHtml = params.students
    .map(
      (s, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(s.fullName)}</strong></td>
        <td>${esc(s.guardianName || '-')}</td>
        <td>${esc(s.program || '-')}</td>
        <td dir="ltr">${esc(s.phone || '-')}</td>
        <td dir="ltr">${esc(s.admissionDate)}</td>
        <td><span class="pill ${s.status === 'ACTIVE' ? 'pill-green' : 'pill-gray'}">${esc(
          s.status === 'ACTIVE' ? i18n.t('students.active') : i18n.t('students.archived')
        )}</span></td>
      </tr>`
    )
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.madrasa?.address || '')}</div>
        </div>
        <div class="report-badge">${esc(i18n.t('reports.pdfStudentsAll'))}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.all'))}</div>
          <div class="stat-val primary">${params.students.length}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.active'))}</div>
          <div class="stat-val green">${activeCount}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.archived'))}</div>
          <div class="stat-val">${archivedCount}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('students.fullName'))}</th>
            <th>${esc(i18n.t('students.guardianName'))}</th>
            <th>${esc(i18n.t('students.program'))}</th>
            <th>${esc(i18n.t('students.phone'))}</th>
            <th>${esc(i18n.t('students.admissionDate'))}</th>
            <th>${esc(i18n.t('students.status'))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="7" style="text-align:center;color:#94A3B8;">${esc(
              i18n.t('students.noStudents')
            )}</td></tr>`
          }
        </tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Students`);
}

export async function exportStudentAttendanceFeesPdf(params: {
  madrasa: MadrasaModel | null;
  monthLabel: string;
  students: StudentModel[];
  attendanceMap: Record<string, StudentAttendanceSummary>;
  feesMap: Record<string, number>;
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const currency = params.madrasa?.currency || 'Rs';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const nowStr = new Date().toLocaleDateString();

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalFees = 0;

  const rowsHtml = params.students
    .map((s, idx) => {
      const att = params.attendanceMap[s.id] || { present: 0, absent: 0, leave: 0 };
      const feePaid =
        params.feesMap[s.id] ||
        params.feesMap[`name:${s.fullName.trim().toLowerCase()}`] ||
        0;
      totalPresent += att.present;
      totalAbsent += att.absent;
      totalFees += feePaid;

      return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(s.fullName)}</strong></td>
        <td>${esc(s.program || '-')}</td>
        <td class="num green">${att.present}</td>
        <td class="num red">${att.absent}</td>
        <td class="num">${att.leave}</td>
        <td class="num primary">${fmtMoney(feePaid, currency)}</td>
      </tr>`;
    })
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.monthLabel)}</div>
        </div>
        <div class="report-badge">${esc(i18n.t('reports.pdfAttendanceFees'))}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.title'))}</div>
          <div class="stat-val primary">${params.students.length}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.present'))}</div>
          <div class="stat-val green">${totalPresent}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.absent'))}</div>
          <div class="stat-val red">${totalAbsent}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.monthlyFeePaid'))}</div>
          <div class="stat-val primary">${fmtMoney(totalFees, currency)}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('students.fullName'))}</th>
            <th>${esc(i18n.t('students.program'))}</th>
            <th class="num">${esc(i18n.t('students.present'))}</th>
            <th class="num">${esc(i18n.t('students.absent'))}</th>
            <th class="num">${esc(i18n.t('students.leave'))}</th>
            <th class="num">${esc(i18n.t('students.monthlyFeePaid'))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="7" style="text-align:center;color:#94A3B8;">${esc(
              i18n.t('students.noStudents')
            )}</td></tr>`
          }
        </tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Attendance & Fees (${params.monthLabel})`);
}

export async function exportTransactionReceiptPdf(params: {
  madrasa: MadrasaModel | null;
  type: 'INCOME' | 'EXPENSE';
  item: IncomeModel | ExpenseModel;
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const currency = params.madrasa?.currency || 'Rs';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const isIncome = params.type === 'INCOME';
  const partyLabel = isIncome ? i18n.t('finance.receivedFrom') : i18n.t('finance.paidTo');
  const partyVal = isIncome
    ? (params.item as IncomeModel).receivedFrom || i18n.t('finance.directDonation')
    : (params.item as ExpenseModel).paidTo || '-';

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="receipt-card">
        <div class="header" style="margin-bottom:12px;">
          <div>
            <h1 class="brand-name">${esc(madrasaName)}</h1>
            <div class="brand-meta">${esc(params.madrasa?.address || '')}</div>
          </div>
          <div class="report-badge">${esc(
            isIncome ? i18n.t('finance.incomeReceipt') : i18n.t('finance.expenseVoucher')
          )}</div>
        </div>

        <div class="receipt-amount ${isIncome ? 'green' : 'red'}">
          ${fmtMoney(params.item.amount, currency, isIncome ? '+' : '-')}
        </div>

        <div class="kv-row"><span class="kv-key">${esc(i18n.t('finance.category'))}</span><span class="kv-val">${esc(params.item.category)}</span></div>
        <div class="kv-row"><span class="kv-key">${esc(partyLabel)}</span><span class="kv-val">${esc(partyVal)}</span></div>
        <div class="kv-row"><span class="kv-key">${esc(i18n.t('finance.date'))}</span><span class="kv-val" dir="ltr">${esc(params.item.date)}</span></div>
        <div class="kv-row"><span class="kv-key">${esc(i18n.t('finance.paymentMethod'))}</span><span class="kv-val">${esc(params.item.paymentMethod || 'CASH')}</span></div>
        ${
          params.item.note
            ? `<div class="kv-row"><span class="kv-key">${esc(i18n.t('finance.note'))}</span><span class="kv-val">${esc(params.item.note)}</span></div>`
            : ''
        }
        <div class="kv-row"><span class="kv-key">${esc(i18n.t('finance.referenceId'))}</span><span class="kv-val" dir="ltr">${esc(params.item.id.slice(0, 8).toUpperCase())}</span></div>

        <div class="footer">
          <span>${esc(madrasaName)}</span>
          <span>${esc(new Date().toLocaleDateString())}</span>
        </div>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Receipt`);
}

export async function exportYearlyFinancePdf(params: {
  madrasa: MadrasaModel | null;
  year: number;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  monthlyRows: MonthlyBreakdownRow[];
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const currency = params.madrasa?.currency || 'Rs';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const closing = params.openingBalance + params.totalIncome - params.totalExpense;
  const locale = isRTL ? 'ur-PK' : 'en-US';
  const nowStr = new Date().toLocaleDateString();

  const rowsHtml = params.monthlyRows
    .map((r) => {
      const mName = new Date(params.year, r.month - 1, 1).toLocaleString(locale, {
        month: 'long',
      });
      return `
      <tr>
        <td>${r.month}</td>
        <td><strong>${esc(mName)}</strong></td>
        <td class="num green">${fmtMoney(r.income, currency, '+')}</td>
        <td class="num red">${fmtMoney(r.expense, currency, '-')}</td>
        <td class="num ${r.net >= 0 ? 'green' : 'red'}">${fmtMoney(
          r.net,
          currency,
          r.net >= 0 ? '+' : '-'
        )}</td>
      </tr>`;
    })
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.madrasa?.address || '')}</div>
        </div>
        <div class="report-badge">${esc(i18n.t('reports.pdfYearlyFinance'))} — ${params.year}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('finance.openingBalance'))}</div>
          <div class="stat-val ${params.openingBalance < 0 ? 'red' : 'primary'}">${fmtMoney(params.openingBalance, currency)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('reports.totalIncome'))}</div>
          <div class="stat-val green">${fmtMoney(params.totalIncome, currency, '+')}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('reports.totalExpenses'))}</div>
          <div class="stat-val red">${fmtMoney(params.totalExpense, currency, '-')}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(
            closing < 0 ? i18n.t('finance.balanceInQarza') : i18n.t('finance.closingBalance')
          )}</div>
          <div class="stat-val ${closing < 0 ? 'red' : 'primary'}">${fmtMoney(closing, currency)}</div>
        </div>
      </div>

      <h3>${esc(i18n.t('reports.monthlyBreakdown'))} (${params.year})</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('finance.date'))}</th>
            <th class="num">${esc(i18n.t('finance.income'))}</th>
            <th class="num">${esc(i18n.t('finance.expense'))}</th>
            <th class="num">${esc(i18n.t('reports.netCashflow'))}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Annual Finance ${params.year}`);
}

export async function exportAttendanceSummaryPdf(params: {
  madrasa: MadrasaModel | null;
  periodLabel: string;
  sessionLabel: string;
  students: StudentModel[];
  summaryMap: Record<string, StudentAttendanceSummary>;
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const nowStr = new Date().toLocaleDateString();

  let totP = 0;
  let totA = 0;

  const rowsHtml = params.students
    .map((s, idx) => {
      const st = params.summaryMap[s.id] || { present: 0, absent: 0, leave: 0, percentage: 0 };
      totP += st.present;
      totA += st.absent;
      const pctClass = st.percentage >= 80 ? 'pill-green' : st.percentage >= 60 ? 'pill-gray' : 'pill-red';
      return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(s.fullName)}</strong></td>
        <td>${esc(s.guardianName || '-')}</td>
        <td>${esc(s.program || '-')}</td>
        <td class="num green">${st.present}</td>
        <td class="num red">${st.absent}</td>
        <td class="num"><span class="pill ${pctClass}">${st.percentage}%</span></td>
      </tr>`;
    })
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.periodLabel)} • ${esc(params.sessionLabel)}</div>
        </div>
        <div class="report-badge">${esc(i18n.t('attendance.title'))}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('students.title'))}</div>
          <div class="stat-val primary">${params.students.length}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('attendance.present'))}</div>
          <div class="stat-val green">${totP}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('attendance.absent'))}</div>
          <div class="stat-val red">${totA}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('students.fullName'))}</th>
            <th>${esc(i18n.t('students.guardianName'))}</th>
            <th>${esc(i18n.t('students.program'))}</th>
            <th class="num">${esc(i18n.t('attendance.present'))}</th>
            <th class="num">${esc(i18n.t('attendance.absent'))}</th>
            <th class="num">${esc(i18n.t('attendance.colPercent'))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="7" style="text-align:center;color:#94A3B8;">${esc(
              i18n.t('attendance.noActiveStudents')
            )}</td></tr>`
          }
        </tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Attendance (${params.periodLabel})`);
}

export async function exportQarzaPdf(params: {
  madrasa: MadrasaModel | null;
  items: QarzaModel[];
}): Promise<void> {
  const isRTL = i18n.language === 'ur';
  const currency = params.madrasa?.currency || 'Rs';
  const madrasaName = params.madrasa?.name || i18n.t('common.appName');
  const nowStr = new Date().toLocaleDateString();

  const totalBorrowed = params.items.reduce((s, q) => s + q.amount, 0);
  const totalReturned = params.items.reduce((s, q) => s + q.paidAmount, 0);
  const totalRemaining = Math.max(0, totalBorrowed - totalReturned);

  const rowsHtml = params.items
    .map((q, idx) => {
      const rem = Math.max(0, q.amount - q.paidAmount);
      const pillCls =
        q.status === 'SETTLED' ? 'pill-green' : q.status === 'PARTIAL' ? 'pill-gray' : 'pill-red';
      const statusLabel =
        q.status === 'SETTLED'
          ? i18n.t('qarza.statusSettled')
          : q.status === 'PARTIAL'
          ? i18n.t('qarza.statusPartial')
          : i18n.t('qarza.statusOpen');
      return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(q.lenderName)}</strong>${q.lenderPhone ? `<br/><span style="color:#64748B;font-size:10px;" dir="ltr">${esc(q.lenderPhone)}</span>` : ''}</td>
        <td>${esc(q.purpose)}</td>
        <td dir="ltr">${esc(q.date)}</td>
        <td class="num">${fmtMoney(q.amount, currency)}</td>
        <td class="num green">${fmtMoney(q.paidAmount, currency)}</td>
        <td class="num ${rem > 0 ? 'red' : 'green'}">${fmtMoney(rem, currency)}</td>
        <td><span class="pill ${pillCls}">${esc(statusLabel)}</span></td>
      </tr>`;
    })
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8" />${baseStyles(isRTL)}</head>
    <body>
      <div class="header">
        <div>
          <h1 class="brand-name">${esc(madrasaName)}</h1>
          <div class="brand-meta">${esc(params.madrasa?.address || '')}</div>
        </div>
        <div class="report-badge">${esc(i18n.t('qarza.pdfTitle'))}</div>
      </div>

      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('qarza.totalBorrowed'))}</div>
          <div class="stat-val primary">${fmtMoney(totalBorrowed, currency)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('qarza.totalReturned'))}</div>
          <div class="stat-val green">${fmtMoney(totalReturned, currency)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${esc(i18n.t('qarza.remainingQarza'))}</div>
          <div class="stat-val ${totalRemaining > 0 ? 'red' : 'green'}">${fmtMoney(totalRemaining, currency)}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${esc(i18n.t('qarza.lenderName'))}</th>
            <th>${esc(i18n.t('qarza.purpose'))}</th>
            <th>${esc(i18n.t('qarza.date'))}</th>
            <th class="num">${esc(i18n.t('qarza.amount'))}</th>
            <th class="num">${esc(i18n.t('qarza.returned'))}</th>
            <th class="num">${esc(i18n.t('qarza.remaining'))}</th>
            <th>${esc(i18n.t('common.status'))}</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            `<tr><td colspan="8" style="text-align:center;color:#94A3B8;">${esc(
              i18n.t('qarza.emptyTitle')
            )}</td></tr>`
          }
        </tbody>
      </table>

      <div class="footer">
        <span>${esc(madrasaName)}</span>
        <span>${esc(i18n.t('reports.generatedOn'))}: ${esc(nowStr)}</span>
      </div>
    </body>
    </html>
  `;

  await generateAndSharePdf(html, `${madrasaName} - Qarza Statement`);
}
