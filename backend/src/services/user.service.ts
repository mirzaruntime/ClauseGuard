import { User, type SafeUser } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { hashPassword, verifyPassword } from '../utils/password';
import { logger } from '../utils/logger';
import type { ChangePasswordInput, UpdateProfileInput } from '../validators/user.validator';

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<SafeUser> {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  if (input.name !== undefined) user.name = input.name;
  await user.save();

  return user.toSafeJSON();
}

export async function changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  const matches = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!matches) {
    throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
  }

  const passwordHash = await hashPassword(input.newPassword);
  const result = await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash }, $inc: { tokenVersion: 1 } },
  );
  if (result.matchedCount === 0) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  logger.info('user.password_changed', { userId });
}
