import { RequestHandler } from 'express';
import ErrorHandler from '../../utils/errorHandler';
import HandleAsyncError from '../../middleware/handleAsyncError';
import User from './userModel';
import sendToken from '../../utils/jwtToken';
import sendEmail from '../../utils/sendEmail';
import crypto from 'crypto';

export const loginUser: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return next(new ErrorHandler('Please enter email and password', 400));
  }

  const user = await User.findOne({ email }).select('+password');

  if (!user) {
    return next(new ErrorHandler('Invalid email or password', 401));
  }

  const isPasswordMatched = await user.comparePassword(password);

  if (!isPasswordMatched) {
    return next(new ErrorHandler('Invalid email or password', 401));
  }

  sendToken(user, 200, res);
});

export const logout: RequestHandler = HandleAsyncError(async (req, res, next) => {
  res.cookie('token', '', {
    expires: new Date(0),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    domain:
      process.env.NODE_ENV === 'production' ? '.apexmarketing.cc' : undefined,
  });

  res.status(200).json({
    success: true,
    message: 'Logged out',
  });
});

export const getCurrentUser: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const user = await User.findById(req.user?._id);

  res.status(200).json({
    success: true,
    user,
  });
});

// POST /auth/forgot-password - emails a one-time reset link
export const forgotPassword: RequestHandler = HandleAsyncError(async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email).toLowerCase() });

  if (user) {
    const resetToken = user.getResetPasswordToken();
    await user.save();

    const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;

    try {
      await sendEmail({
        to: user.email,
        subject: 'Reset your Apex Ledger password',
        html: `
          <p>Hello ${user.name},</p>
          <p>We received a request to reset your password. Click the link below to choose a new one. It works once and expires in 15 minutes.</p>
          <p><a href="${resetUrl}">${resetUrl}</a></p>
          <p>If you did not ask for this, you can ignore this email.</p>
        `,
      });
    } catch (error) {
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save();
      console.error('Failed to send password reset email:', error);
    }
  }

  // Same answer whether or not the email exists, so nobody can check which emails are registered
  res.status(200).json({
    success: true,
    message: 'If that email exists, a reset link has been sent.',
  });
});

// PUT /auth/reset-password/:token
export const resetPassword: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
  const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpire: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpire');

  if (!user) {
    return next(new ErrorHandler('Reset link is invalid or has expired', 400));
  }

  user.password = req.body.password;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpire = undefined;
  await user.save();

  res.status(200).json({
    success: true,
    message: 'Password updated. You can now sign in.',
  });
});

// PUT /auth/change-password (logged in)
export const changePassword: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;

  const user = await User.findById(req.user?._id).select('+password');
  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  const isMatched = await user.comparePassword(currentPassword);
  if (!isMatched) {
    return next(new ErrorHandler('Current password is incorrect', 400));
  }

  user.password = newPassword;
  await user.save();

  res.status(200).json({
    success: true,
    message: 'Password changed successfully',
  });
});
