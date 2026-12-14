import { Schema, model, type Model, type Types } from 'mongoose';

export type ContractProcessingJobState = 'queued' | 'running' | 'completed' | 'failed';

export interface IContractProcessingJob {
  contractId: Types.ObjectId;
  state: ContractProcessingJobState;
  attempts: number;
  maxAttempts: number;
  availableAt: Date;
  lockedUntil?: Date;
  lockToken?: string;
  lastError?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const contractProcessingJobSchema = new Schema<IContractProcessingJob>(
  {
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true, unique: true },
    state: { type: String, enum: ['queued', 'running', 'completed', 'failed'], required: true },
    attempts: { type: Number, required: true, min: 0, default: 0 },
    maxAttempts: { type: Number, required: true, min: 1, default: 3 },
    availableAt: { type: Date, required: true, default: Date.now },
    lockedUntil: Date,
    lockToken: String,
    lastError: { type: String, maxlength: 200 },
    completedAt: Date,
  },
  { timestamps: true },
);

contractProcessingJobSchema.index({ state: 1, availableAt: 1, lockedUntil: 1, createdAt: 1 });

export const ContractProcessingJob = model<IContractProcessingJob, Model<IContractProcessingJob>>(
  'ContractProcessingJob',
  contractProcessingJobSchema,
);
