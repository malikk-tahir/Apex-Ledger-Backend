import { RequestHandler } from 'express';
import HandleAsyncError from '../../middleware/handleAsyncError';
import ErrorHandler from '../../utils/errorHandler';
import Client from '../client/clientModel';
import { ClientPayment } from '../clientPayment/clientPaymentModel';
import EmployeePayment from '../employeeSalary/employeeSalaryModel';
import Transaction from '../officeExpense/officeExpenseModel';
import { MONTH_REGEX } from '../../utils/dateUtils';

// Start and end of a month in Pakistan time (UTC+5)
const getMonthRange = (month: string) => {
  const [year, m] = month.split('-').map(Number);
  const nextYear = m === 12 ? year + 1 : year;
  const nextMonth = m === 12 ? 1 : m + 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    start: new Date(`${year}-${pad(m)}-01T00:00:00+05:00`),
    end: new Date(`${nextYear}-${pad(nextMonth)}-01T00:00:00+05:00`),
  };
};

// GET /reports/monthly?month=2026-12
export const getMonthlyReport: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const month = String(req.query.month || '');
  if (!MONTH_REGEX.test(month)) {
    return next(new ErrorHandler('month must look like 2026-12', 400));
  }

  const { start, end } = getMonthRange(month);
  const dateRange = { $gte: start, $lt: end };

  // Client payments grouped by client and category
  const clientRows = await ClientPayment.aggregate<{
    _id: { clientId: string; category: string };
    total: number;
  }>([
    { $match: { paymentDate: dateRange } },
    { $group: { _id: { clientId: '$clientId', category: '$category' }, total: { $sum: '$amountPaid' } } },
  ]);

  const clients = await Client.find({ _id: { $in: clientRows.map((r) => r._id.clientId) } }).select('companyName');
  const clientNames = new Map(clients.map((c) => [String(c._id), c.companyName]));

  const clientIncome: { client: string; amount: number }[] = [];
  const clientExtras: { client: string; category: string; amount: number }[] = [];
  for (const row of clientRows) {
    const client = clientNames.get(String(row._id.clientId)) || 'Unknown client';
    if (row._id.category === 'client_amount') {
      clientIncome.push({ client, amount: row.total });
    } else {
      clientExtras.push({ client, category: row._id.category, amount: row.total });
    }
  }

  // Salaries paid in the month
  const salaryDocs = await EmployeePayment.find({ amountPaid: { $gt: 0 }, paymentDate: dateRange })
    .populate('employeeId', 'name');
  const salaries = salaryDocs.map((s: any) => ({
    employee: s.employeeId?.name || 'Unknown employee',
    salaryMonth: s.salaryMonth,
    amount: s.amountPaid,
  }));

  // Office money in / out grouped by purpose
  const officeRows = await Transaction.aggregate<{ _id: { type: string; purpose: string }; total: number }>([
    { $match: { transactionDate: dateRange } },
    { $group: { _id: { type: '$type', purpose: '$purpose' }, total: { $sum: '$amount' } } },
  ]);
  const officeIn = officeRows.filter((r) => r._id.type === 'in').map((r) => ({ purpose: r._id.purpose, amount: r.total }));
  const officeOut = officeRows.filter((r) => r._id.type === 'out').map((r) => ({ purpose: r._id.purpose, amount: r.total }));

  const sum = (list: { amount: number }[]) => list.reduce((total, item) => total + item.amount, 0);
  const totalIn = sum(clientIncome) + sum(officeIn);
  const totalOut = sum(salaries) + sum(officeOut);

  res.status(200).json({
    success: true,
    month,
    summary: {
      clientIncome: sum(clientIncome),
      officeIn: sum(officeIn),
      salaries: sum(salaries),
      officeOut: sum(officeOut),
      totalIn,
      totalOut,
      profit: totalIn - totalOut,
      clientExtras: sum(clientExtras),
    },
    clientIncome,
    clientExtras,
    salaries,
    officeIn,
    officeOut,
  });
});
