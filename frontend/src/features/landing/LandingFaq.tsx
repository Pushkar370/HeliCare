import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-booking',
    question: 'How does Heli Care prevent two patients from booking the same time slot?',
    answer:
      'In addition to live availability checks, PostgreSQL enforces btree_gist exclusion constraints on overlapping active bookings for both the clinician and the patient. If two requests arrive together, one succeeds and the second receives a conflict response with refreshed open slots.',
  },
  {
    id: 'faq-video',
    question: 'Are telehealth video calls recorded or transcribed?',
    answer:
      'No. Video consultations are unrecorded and non-transcribed by default, use private per-appointment room tokens valid only near the consultation window, and require patient telehealth video consent before joining.',
  },
  {
    id: 'faq-rx',
    question: 'Can doctors edit a prescription after it has been issued to a patient?',
    answer:
      'Once issued, a prescription becomes read-only so patient dispensing records cannot silently change. Any clinical amendment creates a new version linked to the prior prescription.',
  },
  {
    id: 'faq-privacy',
    question: 'What privacy controls and MFA protections are included?',
    answer:
      'Clinician and administrator accounts require TOTP multi-factor authentication at sign-in and before sensitive actions such as clinician deactivation or MFA resets. Patients can inspect consent history, withdraw specific consents, request JSON data exports after re-authentication, or request post-retention anonymization.',
  },
  {
    id: 'faq-data',
    question: 'Is any real patient or clinical data stored in this showcase?',
    answer:
      'No. All clinician profiles, bookings, prescriptions, and audit entries in this environment are synthetic demo records populated solely for functional demonstration and verification.',
  },
];

export function LandingFaq() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  return (
    <div className="divide-y divide-border-hairline rounded-card border border-border-hairline bg-surface shadow-card">
      {FAQ_ITEMS.map((item) => {
        const isOpen = openId === item.id;
        const panelId = `${item.id}-panel`;
        const btnId = `${item.id}-btn`;

        return (
          <div key={item.id} className="px-5 sm:px-6">
            <h3 className="m-0">
              <button
                id={btnId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className="flex w-full items-center justify-between gap-4 py-4 text-left text-body-md font-semibold text-ink-primary hover:text-action transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <span>{item.question}</span>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-ink-secondary transition-transform duration-200 ease-out-ui',
                    isOpen && 'rotate-180 text-action',
                  )}
                  aria-hidden="true"
                />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={btnId}
              hidden={!isOpen}
              className="hc-content-reveal pb-4 text-body-sm text-ink-secondary leading-relaxed"
            >
              {item.answer}
            </div>
          </div>
        );
      })}
    </div>
  );
}
