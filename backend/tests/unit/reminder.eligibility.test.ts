import mongoose from 'mongoose';

describe('reminder obligation eligibility at dispatch time', () => {
  beforeEach(() => jest.resetModules());

  async function dispatchWithStatus(status: string, attempts = 1) {
    const reminderId = new mongoose.Types.ObjectId();
    const reminder = {
      _id: reminderId,
      id: 'dispatch-reminder',
      obligationId: new mongoose.Types.ObjectId(),
      ownerId: new mongoose.Types.ObjectId(),
      contractId: new mongoose.Types.ObjectId(),
      channel: 'log',
      message: null,
      reminderDate: new Date(Date.now() - 1000),
      claimedAt: new Date(Date.now() - 6 * 60_000),
      attempts,
    };
    const findOneAndUpdate = jest.fn().mockResolvedValueOnce(reminder).mockResolvedValue(null);
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const deliverNotification = jest.fn().mockResolvedValue(undefined);

    jest.doMock('../../src/models/Reminder', () => ({
      Reminder: { findOneAndUpdate, updateOne },
    }));
    jest.doMock('../../src/models/Obligation', () => ({
      Obligation: {
        findById: jest.fn().mockReturnValue({
          select: jest.fn().mockResolvedValue({ title: 'Renewal', deadline: null, status }),
        }),
      },
    }));
    jest.doMock('../../src/services/notification.service', () => ({ deliverNotification }));

    const { dispatchDueReminders } = await import('../../src/jobs/reminder.job');
    const summary = await dispatchDueReminders(new Date());
    return { summary, deliverNotification, updateOne, reminderId };
  }

  it.each(['potential', 'rejected', 'completed'])(
    'cancels a claimed reminder without delivery when obligation status is %s',
    async (status) => {
      const { summary, deliverNotification, updateOne, reminderId } = await dispatchWithStatus(status);

      expect(summary).toMatchObject({ claimed: 1, sent: 0, failed: 1 });
      expect(deliverNotification).not.toHaveBeenCalled();
      expect(updateOne).toHaveBeenCalledWith(
        { _id: reminderId },
        { $set: expect.objectContaining({ status: 'cancelled', claimedAt: null }) },
      );
    },
  );

  it.each(['confirmed', 'overdue'])(
    'preserves delivery for eligible %s obligations',
    async (status) => {
      const { summary, deliverNotification, updateOne } = await dispatchWithStatus(status);

      expect(summary).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
      expect(deliverNotification).toHaveBeenCalledTimes(1);
      expect(updateOne).toHaveBeenCalledWith(
        expect.any(Object),
        { $set: expect.objectContaining({ status: 'sent' }) },
      );
    },
  );

  it('rechecks eligibility on a retried claim and does not let it bypass review', async () => {
    const reminderId = new mongoose.Types.ObjectId();
    const reminder = {
      _id: reminderId,
      id: 'retry-reminder',
      obligationId: new mongoose.Types.ObjectId(),
      ownerId: new mongoose.Types.ObjectId(),
      contractId: new mongoose.Types.ObjectId(),
      channel: 'log',
      message: null,
      reminderDate: new Date(Date.now() - 1000),
      claimedAt: new Date(Date.now() - 6 * 60_000),
      attempts: 2,
    };
    const findOneAndUpdate = jest.fn()
      .mockResolvedValueOnce(reminder)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...reminder, attempts: 3 })
      .mockResolvedValue(null);
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const findById = jest.fn()
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue({ title: 'Renewal', status: 'confirmed' }) })
      .mockReturnValueOnce({ select: jest.fn().mockResolvedValue({ title: 'Renewal', status: 'potential' }) });
    const deliverNotification = jest.fn().mockRejectedValue(new Error('temporary provider failure'));

    jest.doMock('../../src/models/Reminder', () => ({ Reminder: { findOneAndUpdate, updateOne } }));
    jest.doMock('../../src/models/Obligation', () => ({ Obligation: { findById } }));
    jest.doMock('../../src/services/notification.service', () => ({ deliverNotification }));

    const { dispatchDueReminders } = await import('../../src/jobs/reminder.job');
    const first = await dispatchDueReminders(new Date());
    const second = await dispatchDueReminders(new Date());

    expect(first.retrying).toBe(1);
    expect(second.failed).toBe(1);
    expect(deliverNotification).toHaveBeenCalledTimes(1);
    expect(updateOne).toHaveBeenLastCalledWith(
      { _id: reminderId },
      { $set: expect.objectContaining({ status: 'cancelled', claimedAt: null }) },
    );
  });
});
