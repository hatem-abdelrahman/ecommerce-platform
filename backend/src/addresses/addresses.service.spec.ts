import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AddressesService } from './addresses.service';

describe('AddressesService', () => {
  let service: AddressesService;
  let prisma: {
    address: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      address: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn((cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new AddressesService(prisma as unknown as PrismaService);
  });

  it('sets first address as default automatically', async () => {
    prisma.address.count.mockResolvedValue(0);
    prisma.address.updateMany.mockResolvedValue({ count: 0 });
    prisma.address.create.mockResolvedValue({ id: 'addr-1', isDefault: true });

    const res = await service.create('user-1', {
      fullName: 'Alice Johnson',
      phone: '+1234567890',
      line1: '123 Main St',
      city: 'Austin',
      postalCode: '78701',
      country: 'US',
    });

    expect(res.isDefault).toBe(true);
  });

  it('enforces ownership when accessing another user address (BOLA)', async () => {
    prisma.address.findFirst.mockResolvedValue(null);

    await expect(
      service.findOneForUser('user-2', 'addr-of-user-1'),
    ).rejects.toThrow(NotFoundException);
  });
});
