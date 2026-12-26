import { Router } from 'express';
import { isAuthenticatedUser } from '../../middleware/auth';
import { getMonthlyReport } from './reportControllers';

const router = Router();

router.use(isAuthenticatedUser);
router.get('/monthly', getMonthlyReport);

export default router;
