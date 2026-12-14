import { User } from '../../src/models/User';
import { verifyPassword, hashPassword } from '../../src/utils/password';
import { changePassword } from '../../src/services/user.service';

jest.mock('../../src/models/User', () => ({
  User: {
    findById: jest.fn(),
    updateOne: jest.fn(),
  },
}));

jest.mock('../../src/utils/password', () => ({
  verifyPassword: jest.fn(),
  hashPassword: jest.fn(),
}));

describe('changePassword session invalidation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('atomically changes the hash and increments tokenVersion after verification', async () => {
    const user = { _id: 'user-id', passwordHash: 'old-hash' };
    jest.mocked(User.findById).mockReturnValue({
      select: jest.fn().mockResolvedValue(user),
    } as never);
    jest.mocked(verifyPassword).mockResolvedValue(true);
    jest.mocked(hashPassword).mockResolvedValue('new-hash');
    jest.mocked(User.updateOne).mockResolvedValue({ matchedCount: 1 } as never);

    await changePassword('user-id', {
      currentPassword: 'OldPassword123',
      newPassword: 'NewPassword456',
    });

    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: 'user-id' },
      { $set: { passwordHash: 'new-hash' }, $inc: { tokenVersion: 1 } },
    );
  });

  it('does not update password or tokenVersion when the current password is wrong', async () => {
    jest.mocked(User.findById).mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'user-id', passwordHash: 'old-hash' }),
    } as never);
    jest.mocked(verifyPassword).mockResolvedValue(false);

    await expect(changePassword('user-id', {
      currentPassword: 'WrongPassword123',
      newPassword: 'NewPassword456',
    })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', statusCode: 401 });

    expect(hashPassword).not.toHaveBeenCalled();
    expect(User.updateOne).not.toHaveBeenCalled();
  });
});
