import mongoose from 'mongoose';
import { Contract } from '../../src/models/Contract';
import { listContracts } from '../../src/services/contract.service';
import type { ListContractsQuery } from '../../src/validators/contract.validator';

const ownerId = '507f1f77bcf86cd799439011';

function query(search: string): ListContractsQuery {
  return {
    page: 1,
    limit: 20,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    search,
  };
}

describe('listContracts title search', () => {
  let findSpy: jest.SpyInstance;

  beforeEach(() => {
    findSpy = jest.spyOn(Contract, 'find').mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockResolvedValue([]),
      } as never);
    jest.spyOn(Contract, 'countDocuments').mockResolvedValue(0 as never);
  });

  afterEach(() => jest.restoreAllMocks());

  it('uses a case-insensitive regex for ordinary title text and keeps it trusted', async () => {
    await listContracts(ownerId, query('Alpha'));

    const titleFilter = (findSpy.mock.calls[0][0] as Record<string, unknown>).title as Record<string, unknown>;
    expect(titleFilter).toMatchObject({ $regex: 'Alpha', $options: 'i' });
    expect(new RegExp(String(titleFilter.$regex), String(titleFilter.$options)).test('Alpha Agreement')).toBe(true);
    expect(mongoose.sanitizeFilter({ title: titleFilter })).toEqual({ title: titleFilter });
  });

  it('escapes regex-special search text so it is matched literally', async () => {
    await listContracts(ownerId, query('Alpha.*(Beta)'));

    const titleFilter = (findSpy.mock.calls[0][0] as Record<string, unknown>).title as Record<string, unknown>;
    expect(titleFilter).toMatchObject({ $regex: 'Alpha\\.\\*\\(Beta\\)', $options: 'i' });
    const titleRegex = new RegExp(String(titleFilter.$regex), String(titleFilter.$options));
    expect(titleRegex.test('Alpha.*(Beta)')).toBe(true);
    expect(titleRegex.test('AlphaXYZBeta')).toBe(false);
    expect(mongoose.sanitizeFilter({ title: titleFilter })).toEqual({ title: titleFilter });
  });
});
