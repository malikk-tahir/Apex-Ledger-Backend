import { Request } from 'express';
import { Schema, model, Document } from 'mongoose';

export type AuditEntity = 'client_payment' | 'salary' | 'office_transaction' | 'client';

export interface IAuditLog extends Document {
  entity: AuditEntity;
  action: string; // e.g. 'added', 'edited', 'deleted', 'paid', 'undone'
  description: string;
  userName: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    entity: {
      type: String,
      enum: ['client_payment', 'salary', 'office_transaction', 'client'],
      required: true,
    },
    action: { type: String, required: true },
    description: { type: String, required: true },
    userName: { type: String, required: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const AuditLog = model<IAuditLog>('AuditLog', AuditLogSchema);
export default AuditLog;

// Writes one line to the audit log. A failure here never breaks the real action.
export const logAudit = async (
  req: Request,
  entry: {
    entity: AuditEntity;
    action: string;
    description: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  }
) => {
  try {
    await AuditLog.create({ ...entry, userName: req.user?.name || 'Unknown' });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
};
