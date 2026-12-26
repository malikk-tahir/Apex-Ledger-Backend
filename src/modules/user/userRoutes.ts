import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { isAuthenticatedUser } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginUserSchema,
  resetPasswordSchema,
} from '../../validators/validators';
import {
  changePassword,
  forgotPassword,
  getCurrentUser,
  loginUser,
  logout,
  resetPassword,
} from './userControllers';

const router = Router();

// Strict limit so nobody can spam reset emails
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: 'Too many reset requests. Please try again later.' },
});

router.post('/login', validate(loginUserSchema), loginUser);
router.post('/forgot-password', forgotPasswordLimiter, validate(forgotPasswordSchema), forgotPassword);
router.put('/reset-password/:token', validate(resetPasswordSchema), resetPassword);
router.use(isAuthenticatedUser);
router.post('/logout', logout);
router.get('/me', getCurrentUser);
router.put('/change-password', validate(changePasswordSchema), changePassword);

export default router;
