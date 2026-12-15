import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TenantRolesPage from '../TenantRolesPage';
import { apiGet, apiPost } from '@/lib/api';

vi.mock('@/permissions/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), apiGet: vi.fn(), apiPost: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn() }));

const routes = (url: string) => {
  if (url === '/api/v1/roles') return Promise.resolve({ items: [{ id: 'r-1', key: 'case_manager', name: 'Case manager', permissions: ['cases:read'] }] });
  if (url === '/api/v1/roles/catalog') {
    return Promise.resolve({
      permissions: [{ key: 'cases:read' }, { key: 'cases:update' }],
      templates: [{ key: 'viewer', name: 'Viewer', permissions: ['cases:read'] }],
    });
  }
  if (url.startsWith('/api/v1/staff')) return Promise.resolve({ users: [{ id: 'u-1', email: 's@a.gov', firstName: 'Sara', lastName: 'Tadesse', isActive: true }] });
  if (url.startsWith('/api/v1/role-assignments')) return Promise.resolve({ items: [{ id: 'a-1', role: { id: 'r-1', key: 'case_manager', name: 'Case manager' }, membership: { id: 'm-1', userId: 'u-1' } }] });
  return Promise.resolve({});
};

describe('TenantRolesPage (roles in IAM)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(apiGet).mockImplementation(routes as never);
  });

  it('lists the agency roles with their key, permissions and staff', async () => {
    render(<TenantRolesPage />);
    await waitFor(() => {
      expect(screen.getByText('Case manager')).toBeInTheDocument();
      expect(screen.getByText('case_manager')).toBeInTheDocument();
      expect(screen.getByText(/Sara Tadesse/)).toBeInTheDocument();
    });
  });

  it('creates a role from a template with the catalogue permissions', async () => {
    vi.mocked(apiPost).mockResolvedValue({ id: 'r-2' });
    render(<TenantRolesPage />);
    await waitFor(() => expect(screen.getByText('Case manager')).toBeInTheDocument());
    fireEvent.click(screen.getByText('New role'));
    fireEvent.click(screen.getByRole('button', { name: 'Viewer' }));
    fireEvent.click(screen.getByText('Save role'));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/roles', { key: 'viewer', name: 'Viewer', description: null, permissions: ['cases:read'] }));
  });
});
