import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../app/AuthContext';
import { LoginPage } from '../../features/auth/LoginPage';
import { RegisterPage } from '../../features/auth/RegisterPage';
import { Calendar } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { Modal } from './Modal';
import { QueryErrorState } from './QueryErrorState';
import { ToastProvider } from './Toast';

function wrapApp(ui: React.ReactNode) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({}), { status: 401 })),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>{ui}</AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Forms validation & shared error/empty/modal states', () => {
  it('shows accessible field errors on LoginPage when submitting invalid inputs', async () => {
    const user = userEvent.setup();
    wrapApp(<LoginPage />);

    const submitBtn = await screen.findByRole('button', { name: /sign in/i });
    await user.click(submitBtn);

    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
  });

  it('validates registration fields, password mismatch, and required consents on RegisterPage', async () => {
    const user = userEvent.setup();
    wrapApp(<RegisterPage />);

    const submitBtn = await screen.findByRole('button', { name: /create patient account/i });
    await user.click(submitBtn);

    expect(
      await screen.findByText('Enter your full name (at least 2 characters)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Select a valid date of birth')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 10 characters')).toBeInTheDocument();
    expect(
      screen.getByText('Please accept data processing consent to create an account'),
    ).toBeInTheDocument();
    expect(screen.getByText('Please accept telehealth terms to continue')).toBeInTheDocument();

    // Verify password mismatch rule
    await user.type(screen.getByLabelText(/^Password/i), 'ValidStrongPass12!');
    await user.type(screen.getByLabelText(/Confirm password/i), 'DifferentPass12!');
    await user.click(submitBtn);
    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
  });

  it('renders QueryErrorState and invokes retry callback', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    render(
      <QueryErrorState
        title="Could not load appointments"
        error={new Error('Network timeout reached')}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText('Could not load appointments')).toBeInTheDocument();
    expect(screen.getByText('Network timeout reached')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders EmptyState in empty and error variants with primary action', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    const { rerender } = render(
      <EmptyState
        icon={<Calendar className="h-5 w-5" />}
        title="No upcoming visits"
        description="Book a consultation with an available doctor."
        actionLabel="Find a doctor"
        onAction={onAction}
      />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('No upcoming visits')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Find a doctor' }));
    expect(onAction).toHaveBeenCalledTimes(1);

    rerender(
      <EmptyState
        state="error"
        title="Could not load slots"
        description="Please retry in a moment."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load slots');
  });

  it('Modal traps dialog semantics, closes on Escape, and restores focus to trigger', async () => {
    const user = userEvent.setup();

    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open confirm
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Confirm action">
            <p>Review details carefully.</p>
          </Modal>
        </div>
      );
    }

    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Open confirm' });
    trigger.focus();
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Confirm action' });
    expect(dialog).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });
});
