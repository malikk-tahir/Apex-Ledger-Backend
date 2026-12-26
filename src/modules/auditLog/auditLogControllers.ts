import { RequestHandler } from 'express';
import HandleAsyncError from '../../middleware/handleAsyncError';
import AuditLog from './auditLogModel';

// GET /audit-logs?page=1&entity=salary
export const getAuditLogs: RequestHandler = HandleAsyncError(async (req, res) => {
  const resultsPerPage = 20;
  const page = Number(req.query.page) || 1;

  const filter: Record<string, unknown> = {};
  const entities = ['client_payment', 'salary', 'office_transaction', 'client'];
  if (typeof req.query.entity === 'string' && entities.includes(req.query.entity)) {
    filter.entity = req.query.entity;
  }

  const totalCount = await AuditLog.countDocuments(filter);
  const logs = await AuditLog.find(filter)
    .sort({ createdAt: -1 })
    .skip(resultsPerPage * (page - 1))
    .limit(resultsPerPage);

  res.status(200).json({
    success: true,
    totalCount,
    totalPages: Math.ceil(totalCount / resultsPerPage) || 1,
    currentPage: page,
    data: logs,
  });
});
