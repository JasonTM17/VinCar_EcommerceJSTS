import { BadRequestException } from '@nestjs/common';

import { TestDriveController } from './test-drive.controller';

import { TestDriveService } from './test-drive.service';

describe('TestDriveController GET /test-drive-slots', () => {
  const listSlots = jest.fn().mockResolvedValue([]);
  const service = { listSlots } as unknown as TestDriveService;
  const controller = new TestDriveController(service);

  beforeEach(() => jest.clearAllMocks());

  it('rejects a missing dealerId with a 400 and never queries all dealers', () => {
    let thrown: unknown;
    try {
      controller.slots(undefined);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getStatus()).toBe(400);
    expect((thrown as BadRequestException).message).toBe('dealerId is required');
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('rejects an empty dealerId with a 400', () => {
    expect(() => controller.slots('', '2030-01-01')).toThrow(BadRequestException);
    expect(listSlots).not.toHaveBeenCalled();
  });

  it('forwards dealerId and date to the service when dealerId is present', async () => {
    await controller.slots('dealer-1', '2030-01-01');
    expect(listSlots).toHaveBeenCalledWith('dealer-1', '2030-01-01');

    await controller.slots('dealer-2');
    expect(listSlots).toHaveBeenCalledWith('dealer-2', undefined);
  });
});
