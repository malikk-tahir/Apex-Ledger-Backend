import { Router } from 'express';
import { isAuthenticatedUser } from '../../middleware/auth';
import { getAuditLogs } from './auditLogControllers';

const router = Router();

router.use(isAuthenticatedUser);
router.get('/', getAuditLogs);

export default router;
