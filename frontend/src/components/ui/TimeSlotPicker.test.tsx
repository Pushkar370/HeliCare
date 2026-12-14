import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TimeSlot, TimeSlotPicker } from './DateTimePickers';

const sampleSlots: TimeSlot[] = [
  { id: 'slot-1', label: '09:00 AM', available: true },
  { id: 'slot-2', label: '09:30 AM', available: false },
  { id: 'slot-3', label: '10:00 AM', available: true },
  { id: 'slot-4', label: '10:30 AM', available: true },
];

describe('TimeSlotPicker', () => {
  it('renders available and disabled slots, handles click selection, and supports keyboard arrows', async () => {
    const user = userEvent.setup();

    function Wrapper() {
      const [selected, setSelected] = useState<string | null>(null);
      return (
        <TimeSlotPicker
          label="Select IST time slot"
          slots={sampleSlots}
          selectedId={selected}
          onSelect={setSelected}
          hint="All times shown in IST"
        />
      );
    }

    render(<Wrapper />);

    const s1 = screen.getByRole('button', { name: '09:00 AM' });
    const s2 = screen.getByRole('button', { name: '09:30 AM' });
    const s3 = screen.getByRole('button', { name: '10:00 AM' });
    const s4 = screen.getByRole('button', { name: '10:30 AM' });

    expect(s2).toBeDisabled();
    expect(s1).toHaveAttribute('aria-pressed', 'false');

    // Keyboard Tab lands on first enabled button, ArrowRight skips disabled slot-2 to slot-3
    await user.tab();
    expect(s1).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(s3).toHaveFocus();

    // End moves to last enabled slot, Home moves back to first enabled slot
    await user.keyboard('{End}');
    expect(s4).toHaveFocus();
    await user.keyboard('{Home}');
    expect(s1).toHaveFocus();

    // Enter selects the focused slot
    await user.keyboard('{Enter}');
    expect(s1).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('All times shown in IST')).toBeInTheDocument();
  });

  it('shows loading state and validation error alert cleanly', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <TimeSlotPicker
        label="Available slots"
        slots={[]}
        selectedId={null}
        onSelect={onSelect}
        loading
      />,
    );
    expect(screen.getByText('Checking availability')).toBeInTheDocument();

    rerender(
      <TimeSlotPicker
        label="Available slots"
        slots={sampleSlots}
        selectedId={null}
        onSelect={onSelect}
        error="Choose a slot before continuing"
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a slot before continuing');
  });
});
