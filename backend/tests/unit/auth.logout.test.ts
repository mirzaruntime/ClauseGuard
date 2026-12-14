import { User } from '../../src/models/User';
import { logout } from '../../src/services/auth.service';

jest.mock('../../src/models/User', () => ({
  User: { updateOne: jest.fn() },
}));

describe('server-side logout', () => {
  beforeEach(() => jest.clearAllMocks());

  it('increments tokenVersion atomically to revoke all previously issued tokens', async () => {
    jest.mocked(User.updateOne).mockResolvedValue({ matchedCount: 1 } as never);

    await expect(logout('user-id')).resolves.toBeUndefined();

    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: 'user-id' },
      { $inc: { tokenVersion: 1 } },
    );
  });

  it('reports a deleted account rather than claiming logout was persisted', async () => {
    jest.mocked(User.updateOne).mockResolvedValue({ matchedCount: 0 } as never);

    await expect(logout('missing-user')).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      statusCode: 404,
    });
  });
});
