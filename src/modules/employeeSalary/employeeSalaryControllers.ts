import { RequestHandler } from 'express';
import mongoose from 'mongoose';
import HandleAsyncError from '../../middleware/handleAsyncError';
import ErrorHandler from '../../utils/errorHandler';
import ApiFeatures from '../../utils/apiFeatures';
import Employee from '../employee/employeeModel';
import EmployeePayment, { IEmployeePayment } from './employeeSalaryModel';
import { generateSalaryRecords, getSalaryStatus } from './employeeSalaryService';
import { uploadBufferToCloudinary } from '../../utils/cloudinary'
import { v2 as cloudinary } from 'cloudinary'
import { logAudit } from '../auditLog/auditLogModel';

// POST /salaries/generate - body: { salaryMonth: "2026-10" }
export const generateSalaries: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { salaryMonth } = req.body;
  if (!salaryMonth) {
    return next(new ErrorHandler('Salary month is required', 400));
  }

  const { createdCount, skippedCount } = await generateSalaryRecords(salaryMonth);

  res.status(201).json({
    success: true,
    message: `${createdCount} salary record(s) created for ${salaryMonth}`,
    createdCount,
    skippedCount,
  });
});

// GET /salaries?salaryMonth=2026-10&page=1
export const getSalaries: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const resultsPerPage = 10;

  const countFeatures = new ApiFeatures(EmployeePayment.find(), req.query).filter();
  const totalCount = await countFeatures.query.countDocuments();

  const apiFeatures = new ApiFeatures(EmployeePayment.find(), req.query)
    .filter()
    .pagination(resultsPerPage);

  const salaries = await apiFeatures.query
    .populate('employeeId', 'name designation baseSalary')
    .sort({ dueDate: -1, createdAt: -1 });

  res.status(200).json({
    success: true,
    totalRecords: totalCount,
    resultsPerPage: resultsPerPage,
    currentPage: Number(req.query.page) || 1,
    totalPages: Math.ceil(totalCount / resultsPerPage) || 1,
    data: salaries.map((salary: IEmployeePayment) => ({
      ...salary.toObject(),
      status: getSalaryStatus(salary),
    })),
  });
});

// GET /salaries/:id
export const getEmployeeSalaries: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return next(new ErrorHandler('Invalid salary ID', 400));
  }

  // Ensure ApiFeatures automatically scopes the query to this specific employee
  const baseQuery = EmployeePayment.find({ employeeId: id });
  const resultsPerPage = 10;

  const countFeatures = new ApiFeatures(baseQuery.clone(), req.query).filter();
  const totalCount = await countFeatures.query.countDocuments();

  const apiFeatures = new ApiFeatures(baseQuery, req.query)
    .filter()
    .pagination(resultsPerPage);

  const salaries = await apiFeatures.query
    .populate('employeeId', 'name designation baseSalary contact')
    .sort({ dueDate: -1, createdAt: -1 });

  res.status(200).json({
    success: true,
    totalRecords: totalCount,
    resultsPerPage: resultsPerPage,
    currentPage: Number(req.query.page) || 1,
    totalPages: Math.ceil(totalCount / resultsPerPage) || 1,
    data: salaries.map((salary: IEmployeePayment) => ({
      ...salary.toObject(),
      status: getSalaryStatus(salary),
    })),
  });
});

export const paySalary: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { id } = req.params;
  const { amountPaid, paymentType, paymentDate } = req.body;

  if (!mongoose.isValidObjectId(id)) {
    return next(new ErrorHandler('Invalid salary ID', 400));
  }

  const salary = await EmployeePayment.findById(id);
  if (!salary) {
    return next(new ErrorHandler('Salary record not found', 404));
  }
  if (salary.isPaid) {
    return next(new ErrorHandler('This salary is already paid', 400));
  }

  const employee = await Employee.findById(salary.employeeId);
  if (!employee) {
    return next(new ErrorHandler('Employee not found', 404));
  }

  const paidBefore = salary.amountPaid;
  const remaining = employee.baseSalary - salary.amountPaid;
  const payNow = amountPaid !== undefined ? Number(amountPaid) : remaining;
  if (payNow > remaining) {
    return next(new ErrorHandler(`Amount is more than the remaining salary (PKR ${remaining})`, 400));
  }

  salary.amountPaid += payNow;
  salary.isPaid = salary.amountPaid >= employee.baseSalary;
  if (paymentType) salary.paymentType = paymentType;
  salary.paymentDate = paymentDate ? new Date(paymentDate) : new Date();

  if (req.file) {
    if (salary.cloudinaryPublicId) {
      try {
        await cloudinary.uploader.destroy(salary.cloudinaryPublicId);
      } catch (err) {
        console.error('Failed to clean up old salary screenshot:', err);
      }
    }

    const cloudinaryResponse = await uploadBufferToCloudinary(req.file.buffer, 'apex_employee_salaries');
    salary.paymentScreenshotUrl = cloudinaryResponse.secure_url;
    salary.cloudinaryPublicId = cloudinaryResponse.public_id;
  }

  await salary.save();

  await logAudit(req, {
    entity: 'salary',
    action: 'paid',
    description: `Paid PKR ${payNow} salary to ${employee.name} (${salary.salaryMonth})`,
    before: { amountPaid: paidBefore },
    after: { amountPaid: salary.amountPaid, isPaid: salary.isPaid },
  });

  res.status(200).json({
    success: true,
    message: salary.isPaid
      ? `Salary for ${salary.salaryMonth} is fully paid`
      : `Part payment recorded for ${salary.salaryMonth}`,
    data: salary,
  });
});

export const undoSalaryPayment: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return next(new ErrorHandler('Invalid salary ID', 400));
  }

  const salary = await EmployeePayment.findById(id);
  if (!salary) {
    return next(new ErrorHandler('Salary record not found', 404));
  }

  if (salary.cloudinaryPublicId) {
    try {
      await cloudinary.uploader.destroy(salary.cloudinaryPublicId);
    } catch (cloudinaryError) {
      console.error('Failed to delete salary screenshot from Cloudinary during undo:', cloudinaryError);
    }
  }

  const paidBeforeUndo = salary.amountPaid;
  salary.isPaid = false;
  salary.amountPaid = 0;
  salary.paymentDate = undefined;
  salary.paymentScreenshotUrl = undefined;
  salary.cloudinaryPublicId = undefined; 
  await salary.save();

  const undoEmployee = await Employee.findById(salary.employeeId).select('name');
  await logAudit(req, {
    entity: 'salary',
    action: 'undone',
    description: `Undid salary payment of PKR ${paidBeforeUndo} for ${undoEmployee?.name || 'an employee'} (${salary.salaryMonth})`,
    before: { amountPaid: paidBeforeUndo },
    after: { amountPaid: 0 },
  });

  res.status(200).json({
    success: true,
    message: 'Salary payment undone',
    data: salary,
  });
});

// DELETE /salaries/:id
export const deleteSalary: RequestHandler = HandleAsyncError(async (req, res, next) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return next(new ErrorHandler('Invalid salary ID', 400));
  }

  const salary = await EmployeePayment.findByIdAndDelete(id);
  if (!salary) {
    return next(new ErrorHandler('Salary record not found', 404));
  }

  const deletedEmployee = await Employee.findById(salary.employeeId).select('name');
  await logAudit(req, {
    entity: 'salary',
    action: 'deleted',
    description: `Deleted salary record of ${deletedEmployee?.name || 'an employee'} (${salary.salaryMonth})`,
    before: { amountPaid: salary.amountPaid, isPaid: salary.isPaid },
  });

  res.status(200).json({
    success: true,
    message: 'Salary record deleted successfully',
  });
});

// GET /salaries/due - unpaid salaries that are overdue or due within 7 days
export const getSalariesDue: RequestHandler = HandleAsyncError(async (req, res) => {
  const limitDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const salaries = await EmployeePayment.find({
    isPaid: false,
    dueDate: { $lte: limitDate },
  })
    .populate('employeeId', 'name baseSalary isActive')
    .sort({ dueDate: 1 });

  const data = salaries
    .filter((s: any) => s.employeeId && s.employeeId.isActive)
    .map((s: any) => ({
      _id: s._id,
      employeeId: s.employeeId._id,
      name: s.employeeId.name,
      amount: s.employeeId.baseSalary - s.amountPaid,
      dueDate: s.dueDate,
      status: getSalaryStatus(s),
    }));

  res.status(200).json({
    success: true,
    totalDue: data.reduce((sum, s) => sum + s.amount, 0),
    data,
  });
});
