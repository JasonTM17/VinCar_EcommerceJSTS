import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

describe('NotificationsController', () => {
  const listForUser = jest.fn();
  const markRead = jest.fn();
  const markAllRead = jest.fn();
  const service = { listForUser, markRead, markAllRead } as unknown as NotificationsService;
  const controller = new NotificationsController(service);

  beforeEach(() => jest.clearAllMocks());

  it('passes the authenticated owner and pagination through the list endpoint', () => {
    listForUser.mockReturnValue({ data: [], unreadCount: 0, meta: { page: 2, limit: 10, total: 0, pages: 0 } });
    expect(controller.list({ sub: 'u1' }, { page: 2, limit: 10 })).toEqual(expect.objectContaining({ unreadCount: 0 }));
    expect(listForUser).toHaveBeenCalledWith('u1', 2, 10);
  });

  it('passes the authenticated owner to single-read and read-all writes', () => {
    controller.read({ sub: 'u1' }, 'n1');
    controller.readAll({ sub: 'u1' });
    expect(markRead).toHaveBeenCalledWith('u1', 'n1');
    expect(markAllRead).toHaveBeenCalledWith('u1');
  });
});
