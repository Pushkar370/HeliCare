export interface MockDoctor {
  id: string;
  name: string;
  specialty: string;
  qualifications: string;
  licenseNumber: string;
  experienceYears: number;
  feeInr: number;
  languages: string[];
  nextSlot: string;
  mode: 'Video & Clinic' | 'Video Only';
  verified: boolean;
}

export interface MockAppointment {
  id: string;
  patientName: string;
  patientCode: string;
  doctorName: string;
  specialty: string;
  date: string;
  timeRange: string;
  mode: 'video' | 'in_clinic';
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  reason: string;
}

export interface MockPrescription {
  id: string;
  issuedAt: string;
  doctorName: string;
  diagnosis: string;
  items: {
    medication: string;
    dosage: string;
    frequency: string;
    duration: string;
  }[];
}

export interface MockRecord {
  id: string;
  date: string;
  type: 'consultation_note' | 'vitals' | 'lab_summary';
  title: string;
  clinician: string;
  summary: string;
  vitals?: string;
}

export interface MockAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: 'patient' | 'doctor' | 'admin';
  action: string;
  resource: string;
  ip: string;
}

export const MOCK_DOCTORS: MockDoctor[] = [
  {
    id: 'doc-1',
    name: 'Dr. Ananya Rao',
    specialty: 'General Medicine',
    qualifications: 'MBBS, MD (Internal Medicine)',
    licenseNumber: 'SYN-MED-4082',
    experienceYears: 11,
    feeInr: 700,
    languages: ['English', 'Hindi', 'Kannada'],
    nextSlot: 'Today, 4:00 PM',
    mode: 'Video & Clinic',
    verified: true,
  },
  {
    id: 'doc-2',
    name: 'Dr. Rohan Kulkarni',
    specialty: 'Cardiology',
    qualifications: 'MD, DM (Cardiology)',
    licenseNumber: 'SYN-CRD-2190',
    experienceYears: 14,
    feeInr: 1200,
    languages: ['English', 'Marathi'],
    nextSlot: 'Tomorrow, 10:30 AM',
    mode: 'Video & Clinic',
    verified: true,
  },
  {
    id: 'doc-3',
    name: 'Dr. Meera Iyer',
    specialty: 'Dermatology',
    qualifications: 'MBBS, DDVL',
    licenseNumber: 'SYN-DRM-7731',
    experienceYears: 8,
    feeInr: 850,
    languages: ['English', 'Tamil'],
    nextSlot: 'Tomorrow, 2:00 PM',
    mode: 'Video Only',
    verified: true,
  },
  {
    id: 'doc-4',
    name: 'Dr. Kabir Sen',
    specialty: 'Pediatrics',
    qualifications: 'MBBS, DCH',
    licenseNumber: 'SYN-PED-9045',
    experienceYears: 6,
    feeInr: 650,
    languages: ['English', 'Bengali', 'Hindi'],
    nextSlot: 'Pending review',
    mode: 'Video & Clinic',
    verified: false,
  },
];

export const MOCK_APPOINTMENTS: MockAppointment[] = [
  {
    id: 'apt-101',
    patientName: 'Aarav Patel (Mock)',
    patientCode: 'PAT-0421',
    doctorName: 'Dr. Ananya Rao',
    specialty: 'General Medicine',
    date: '2026-12-09',
    timeRange: '16:00 – 16:30',
    mode: 'video',
    status: 'scheduled',
    reason: 'Persistent seasonal cough & mild fever for 3 days',
  },
  {
    id: 'apt-102',
    patientName: 'Nisha Verma (Mock)',
    patientCode: 'PAT-0819',
    doctorName: 'Dr. Ananya Rao',
    specialty: 'General Medicine',
    date: '2026-12-09',
    timeRange: '16:30 – 17:00',
    mode: 'in_clinic',
    status: 'in_progress',
    reason: 'Follow-up blood pressure review',
  },
  {
    id: 'apt-103',
    patientName: 'Devika Nair (Mock)',
    patientCode: 'PAT-0334',
    doctorName: 'Dr. Ananya Rao',
    specialty: 'General Medicine',
    date: '2026-12-09',
    timeRange: '17:00 – 17:30',
    mode: 'video',
    status: 'scheduled',
    reason: 'Annual thyroid panel discussion',
  },
  {
    id: 'apt-098',
    patientName: 'Aarav Patel (Mock)',
    patientCode: 'PAT-0421',
    doctorName: 'Dr. Rohan Kulkarni',
    specialty: 'Cardiology',
    date: '2026-12-02',
    timeRange: '11:00 – 11:30',
    mode: 'video',
    status: 'completed',
    reason: 'Preventive lipid profile check',
  },
];

export const MOCK_PRESCRIPTIONS: MockPrescription[] = [
  {
    id: 'rx-501',
    issuedAt: '2026-12-02',
    doctorName: 'Dr. Rohan Kulkarni',
    diagnosis: 'Borderline dyslipidemia (synthetic demo)',
    items: [
      {
        medication: 'Omega-3 Fatty Acid Capsule (Sample)',
        dosage: '1000 mg',
        frequency: 'Once daily after dinner',
        duration: '30 days',
      },
      {
        medication: 'Vitamin D3 Cholecalciferol (Sample)',
        dosage: '60,000 IU',
        frequency: 'Once weekly (Sunday)',
        duration: '8 weeks',
      },
    ],
  },
];

export const MOCK_RECORDS: MockRecord[] = [
  {
    id: 'rec-201',
    date: '2026-12-02',
    type: 'consultation_note',
    title: 'Preventive Cardiology Follow-Up',
    clinician: 'Dr. Rohan Kulkarni',
    summary: 'Patient reports good exercise tolerance. Advised 150 min/week brisk walking and repeat lipid panel in 12 weeks.',
    vitals: 'BP 118/76 mmHg • HR 68 bpm • Temp 36.7°C',
  },
  {
    id: 'rec-202',
    date: '2026-11-18',
    type: 'lab_summary',
    title: 'Complete Blood Count & Lipid Panel (Mock)',
    clinician: 'Heli Care Diagnostics',
    summary: 'Hemoglobin 14.2 g/dL, Fasting glucose 91 mg/dL, LDL 118 mg/dL. All synthetic baseline values within reference range.',
  },
];

export const MOCK_AUDIT_LOGS: MockAuditEntry[] = [
  {
    id: 'aud-901',
    timestamp: '2026-12-09 14:48:12',
    actor: 'dr.ananya@clinic.example',
    role: 'doctor',
    action: 'RECORD_VIEWED',
    resource: 'patient:PAT-0421',
    ip: '198.51.100.24',
  },
  {
    id: 'aud-902',
    timestamp: '2026-12-09 14:39:05',
    actor: 'aarav.patel@patient.example',
    role: 'patient',
    action: 'APPOINTMENT_CREATED',
    resource: 'apt:apt-101',
    ip: '203.0.113.19',
  },
  {
    id: 'aud-903',
    timestamp: '2026-12-09 14:12:44',
    actor: 'ops.admin@clinic.example',
    role: 'admin',
    action: 'DOCTOR_VERIFIED',
    resource: 'doc:SYN-DRM-7731',
    ip: '192.0.2.10',
  },
  {
    id: 'aud-904',
    timestamp: '2026-12-09 13:55:01',
    actor: 'dr.rohan@clinic.example',
    role: 'doctor',
    action: 'PRESCRIPTION_CREATED',
    resource: 'rx:rx-501',
    ip: '198.51.100.88',
  },
];
