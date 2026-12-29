import { pageRef } from '@/lib/proposals';

describe('AI › Ask AI from any page', () => {
  const id = '0b6f3a1e-2c4d-4e5f-8a9b-1c2d3e4f5a6b';

  it('knows which record a page shows', () => {
    expect(pageRef(`/work/projects/${id}`)).toEqual({ kind: 'project', id });
    expect(pageRef(`/work/projects/${id}/activity`)).toEqual({ kind: 'project', id });
    expect(pageRef('/work/tasks/WEB-12')).toEqual({ kind: 'task', id: 'WEB-12' });
    expect(pageRef(`/operations/crm/${id}`)).toEqual({ kind: 'customer', id });
    expect(pageRef(`/operations/crm/contracts/${id}`)).toEqual({ kind: 'contract', id });
    expect(pageRef(`/operations/crm/quotes/${id}`)).toEqual({ kind: 'quote', id });
    expect(pageRef(`/knowledge/wiki/${id}`)).toEqual({ kind: 'page', id });
  });

  it('names no record on pages that list many', () => {
    expect(pageRef('/work/my-tasks')).toBeNull();
    expect(pageRef('/operations/crm')).toBeNull();
    expect(pageRef('/operations/crm/templates')).toBeNull();
    expect(pageRef('/')).toBeNull();
  });
});
