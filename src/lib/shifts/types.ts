export const PROFESSIONS = {
  gp: 'GP',
  nurse: 'Nurse',
  pharmacist: 'Pharmacist',
  dentist: 'Dentist',
  specialist: 'Specialist',
} as const;
export type Profession = keyof typeof PROFESSIONS;

export const COUNCILS = ['HPCSA', 'SANC', 'SAPC'] as const;

export const PROVINCES = [
  'Eastern Cape',
  'Free State',
  'Gauteng',
  'KwaZulu-Natal',
  'Limpopo',
  'Mpumalanga',
  'North West',
  'Northern Cape',
  'Western Cape',
] as const;

export type ShiftStatus = 'open' | 'offered' | 'held' | 'filled' | 'cancelled';

export interface Shift {
  id: string;
  facility: string;
  profession: Profession;
  province: string;
  city: string;
  starts_at: string;
  ends_at: string;
  arrival_notes: string;
  status: ShiftStatus;
  locum_contact_id: string | null;
}

export interface LocumProfile {
  contact_id: string;
  account_id: string;
  profession: Profession;
  council: (typeof COUNCILS)[number];
  registration_number: string;
  registration_checked_on: string | null;
  registration_expires_on: string | null;
  indemnity_expires_on: string | null;
  province: string;
  city: string;
  opted_in_at: string | null;
  opted_out_at: string | null;
}

/** A row from the `shift_candidates` database function. */
export interface Candidate {
  contact_id: string;
  name: string;
  profession: Profession;
  city: string;
  blockers: string[];
  offer_status: string | null;
  offer_error: string | null;
}

/** Codes returned by the `locum_blockers` database function. */
export const BLOCKER_TEXT: Record<string, string> = {
  profession: 'Different profession',
  province: 'Outside the province',
  registration_unchecked: 'Registration not checked yet',
  registration_expired: 'Registration missing or expired by this shift',
  indemnity_expired: 'Indemnity missing or expired by this shift',
  not_opted_in: 'No WhatsApp opt-in',
  overlap: 'Booked at that time',
};

const TIME_ZONE = 'Africa/Johannesburg';
const day = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TIME_ZONE });
const time = new Intl.DateTimeFormat('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TIME_ZONE });

/** "Fri, 18 Dec, 08:00 to 17:00", always in South African time. */
export function shiftWhen(shift: Pick<Shift, 'starts_at' | 'ends_at'>): string {
  const [start, end] = [new Date(shift.starts_at), new Date(shift.ends_at)];
  const endDay = day.format(end) === day.format(start) ? '' : `${day.format(end)}, `;
  return `${day.format(start)}, ${time.format(start)} to ${endDay}${time.format(end)}`;
}
