export const appointmentStatuses = ['SCHEDULED', 'IN PROGRESS', 'CANCELLED', 'COMPLETED'] as const
export type AppointmentStatus = typeof appointmentStatuses[number]

export function normalizeAppointmentStatus(status: string): AppointmentStatus | null {
  const normalized = status.trim().toLocaleUpperCase()
  return appointmentStatuses.find((candidate) => candidate === normalized) ?? null
}
