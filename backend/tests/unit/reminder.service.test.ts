import mongoose from 'mongoose';
import { Reminder } from '../../src/models/Reminder';
import type { UpdateReminderInput } from '../../src/validators/reminder.validator';
import { updateReminderSchema } from '../../src/validators/reminder.validator';
import { createReminder, updateReminder } from '../../src/services/reminder.service';
import { getObligationForOwner } from '../../src/services/obligation.service';

jest.mock('../../src/models/Reminder', () => ({
  REMINDER_CHANNELS: ['log', 'email'],
  REMINDER_STATUSES: ['scheduled', 'sent', 'cancelled', 'failed'],
  Reminder: {
    create: jest.fn(),
    findOne: jest.fn(),
    deleteOne: jest.fn(),
  },
}));

jest.mock('../../src/services/obligation.service', () => ({
  getObligationForOwner: jest.fn(),
}));

jest.mock('../../src/services/notification.service', () => ({
  isChannelAvailable: jest.fn(() => true),
}));

const ownerId = new mongoose.Types.ObjectId().toString();
const obligationId = new mongoose.Types.ObjectId().toString();
const reminderId = new mongoose.Types.ObjectId().toString();

function obligation(status: string) {
  return {
    _id: new mongoose.Types.ObjectId(obligationId),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    contractId: new mongoose.Types.ObjectId(),
    status,
  };
}

function reminder(status: 'scheduled' | 'cancelled' | 'failed' | 'sent') {
  return {
    _id: new mongoose.Types.ObjectId(reminderId),
    obligationId: new mongoose.Types.ObjectId(obligationId),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    reminderDate: new Date(Date.now() + 86_400_000),
    status,
    channel: 'log',
    attempts: 2,
    claimedAt: new Date(),
    lastError: 'old failure',
    save: jest.fn().mockResolvedValue(undefined),
  };
}

describe('reminder service eligibility and user transitions', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(['potential', 'rejected', 'completed'])('rejects creation for %s obligations', async (status) => {
    jest.mocked(getObligationForOwner).mockResolvedValue(obligation(status) as never);

    await expect(createReminder(ownerId, {
      obligationId,
      reminderDate: new Date(Date.now() + 86_400_000),
      channel: 'log',
    })).rejects.toMatchObject({ code: 'OBLIGATION_NOT_REMINDER_ELIGIBLE', statusCode: 400 });

    expect(Reminder.create).not.toHaveBeenCalled();
  });

  it.each(['confirmed', 'overdue'])('allows creation for %s obligations', async (status) => {
    jest.mocked(getObligationForOwner).mockResolvedValue(obligation(status) as never);
    jest.mocked(Reminder.create).mockResolvedValue({ id: reminderId } as never);

    await expect(createReminder(ownerId, {
      obligationId,
      reminderDate: new Date(Date.now() + 86_400_000),
      channel: 'log',
    })).resolves.toMatchObject({ id: reminderId });
  });

  it.each(['sent', 'failed'])(
    'does not allow a caller to set dispatcher-owned status %s',
    async (status) => {
      const current = reminder('scheduled');
      jest.mocked(Reminder.findOne).mockResolvedValue(current as never);

      await expect(updateReminder(ownerId, reminderId, {
        status,
      } as unknown as UpdateReminderInput)).rejects.toMatchObject({
        code: 'INVALID_REMINDER_STATUS_TRANSITION',
        statusCode: 400,
      });
      expect(current.save).not.toHaveBeenCalled();
    },
  );

  it.each(['sent', 'failed'])(
    'rejects direct API payload status %s at request validation',
    (status) => {
      const parsed = updateReminderSchema.safeParse({
        params: { id: reminderId },
        body: { status },
      });
      expect(parsed.success).toBe(false);
    },
  );

  it('allows cancellation of a scheduled reminder', async () => {
    const current = reminder('scheduled');
    jest.mocked(Reminder.findOne).mockResolvedValue(current as never);

    await updateReminder(ownerId, reminderId, { status: 'cancelled' });

    expect(current.status).toBe('cancelled');
    expect(current.save).toHaveBeenCalledTimes(1);
  });

  it('only re-arms a failed reminder when its current obligation is eligible', async () => {
    const current = reminder('failed');
    jest.mocked(Reminder.findOne).mockResolvedValue(current as never);
    jest.mocked(getObligationForOwner).mockResolvedValue(obligation('potential') as never);

    await expect(updateReminder(ownerId, reminderId, { status: 'scheduled' })).rejects.toMatchObject({
      code: 'OBLIGATION_NOT_REMINDER_ELIGIBLE',
      statusCode: 400,
    });
    expect(current.save).not.toHaveBeenCalled();
  });

  it('preserves supported re-arm behavior for eligible obligations', async () => {
    const current = reminder('failed');
    jest.mocked(Reminder.findOne).mockResolvedValue(current as never);
    jest.mocked(getObligationForOwner).mockResolvedValue(obligation('overdue') as never);

    await updateReminder(ownerId, reminderId, { status: 'scheduled' });

    expect(current.status).toBe('scheduled');
    expect(current.attempts).toBe(0);
    expect(current.claimedAt).toBeNull();
    expect(current.lastError).toBeNull();
  });

  it('does not allow a sent reminder to be reopened or edited', async () => {
    const current = reminder('sent');
    jest.mocked(Reminder.findOne).mockResolvedValue(current as never);

    await expect(updateReminder(ownerId, reminderId, { message: 'edit' })).rejects.toMatchObject({
      code: 'REMINDER_ALREADY_SENT',
      statusCode: 400,
    });
    expect(current.save).not.toHaveBeenCalled();
  });
});
