import { ForbiddenException } from '@nestjs/common';

import { CmsAdminController } from './cms-admin.controller';

import { CmsService } from './cms.service';

function makeController() {
  const cms = {
    listPages: jest.fn(),
    createPage: jest.fn(),
    getPageDetail: jest.fn(),
    saveDraft: jest.fn(),
    publish: jest.fn(),
    unpublish: jest.fn(),
    archive: jest.fn(),
    listRevisions: jest.fn(),
    restore: jest.fn(),
  } as unknown as CmsService & Record<string, jest.Mock>;
  return { controller: new CmsAdminController(cms), cms: cms as unknown as Record<string, jest.Mock> };
}

describe('CmsAdminController role guard', () => {
  it.each([
    ['listPages', (c: CmsAdminController, u: unknown) => c.listPages(u, 'DRAFT', '1', '10')],
    ['createPage', (c: CmsAdminController, u: unknown) => c.createPage(u, { slug: 'home', title: 'Home', blocks: [] })],
    ['getPage', (c: CmsAdminController, u: unknown) => c.getPage(u, 'p1')],
    ['saveDraft', (c: CmsAdminController, u: unknown) => c.saveDraft(u, 'p1', { note: 'x' })],
    ['publish', (c: CmsAdminController, u: unknown) => c.publish(u, 'p1')],
    ['unpublish', (c: CmsAdminController, u: unknown) => c.unpublish(u, 'p1')],
    ['archive', (c: CmsAdminController, u: unknown) => c.archive(u, 'p1')],
    ['listRevisions', (c: CmsAdminController, u: unknown) => c.listRevisions(u, 'p1', '1', '10')],
    ['restore', (c: CmsAdminController, u: unknown) => c.restore(u, 'p1', 'r1')],
  ])('%s denies non-ADMIN roles with 403 and never calls the service', async (_name, invoke) => {
    const { controller, cms } = makeController();
    expect(() => invoke(controller, { sub: 'u1', role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => invoke(controller, { sub: 'u2' })).toThrow(ForbiddenException);
    expect(cms[_name === 'getPage' ? 'getPageDetail' : _name]).not.toHaveBeenCalled();
  });

  it('lets ADMIN through and forwards the actor id', async () => {
    const { controller, cms } = makeController();
    cms.publish.mockResolvedValue({ id: 'p1' });
    await controller.publish({ sub: 'admin-1', role: 'ADMIN' }, 'p1');
    expect(cms.publish).toHaveBeenCalledWith('admin-1', 'p1');

    cms.createPage.mockResolvedValue({ id: 'p1' });
    const dto = { slug: 'home', title: 'Home', blocks: [] };
    await controller.createPage({ sub: 'admin-1', role: 'ADMIN' }, dto);
    expect(cms.createPage).toHaveBeenCalledWith('admin-1', dto);
  });
});
