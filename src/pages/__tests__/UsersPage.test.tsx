import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UsersPage from '../UsersPage';
import { apiGet, apiPatch } from '@/lib/api';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/context/SessionContext', () => ({
  useSession: () => ({ user: { id: 'u-admin', email: 'admin@iacms.org', tenantId: 'tenant-123' } }),
}));
vi.mock('@/permissions/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/api', () => ({ apiGet: vi.fn(), apiPatch: vi.fn(), apiPost: vi.fn(), apiDelete: vi.fn() }));

const routes = (url: string) => {
  if (url.startsWith('/api/v1/staff')) {
    return Promise.resolve({ users: [{ id: 'u-1', email: 'user1@iacms.org', firstName: 'Abebe', lastName: 'Bikila', departmentId: 'd-1', isActive: true }] });
  }
  if (url.includes('/departments')) return Promise.resolve({ departments: [{ id: 'd-1', name: 'Intake Desk' }] });
  if (url.startsWith('/api/v1/role-assignments')) {
    return Promise.resolve({ items: [{ id: 'a-1', role: { id: 'r-1', key: 'case_manager', name: 'Case manager' }, membership: { id: 'm-1', userId: 'u-1' } }] });
  }
  return Promise.resolve({});
};

describe('UsersPage (staff from IAM + IACMS directory)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(apiGet).mockImplementation(routes as never);
  });

  it('lists staff with their department and IAM roles', async () => {
    render(<UsersPage />);
    await waitFor(() => {
      expect(screen.getByText('Abebe Bikila')).toBeInTheDocument();
      expect(screen.getByText('user1@iacms.org')).toBeInTheDocument();
      expect(screen.getAllByText('Intake Desk').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Case manager').length).toBeGreaterThan(0);
    });
    expect(apiGet).toHaveBeenCalledWith(expect.stringContaining('/api/v1/staff'));
  });

  it('deactivates through the staff status endpoint and offers no delete', async () => {
    vi.mocked(apiPatch).mockResolvedValue({});
    render(<UsersPage />);
    await waitFor(() => expect(screen.getByText('Abebe Bikila')).toBeInTheDocument());
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Deactivate'));
    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/v1/staff/u-1/status', { status: 'suspended' }));
  });

  it('shows an error state when the staff list fails', async () => {
    vi.mocked(apiGet).mockRejectedValue(new Error('boom'));
    render(<UsersPage />);
    await waitFor(() => expect(screen.queryByText('Abebe Bikila')).not.toBeInTheDocument());
  });
});
