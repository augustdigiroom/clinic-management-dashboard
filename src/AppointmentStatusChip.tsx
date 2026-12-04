import Chip from '@mui/material/Chip'
import { normalizeAppointmentStatus, type AppointmentStatus } from './appointmentStatus'

const statusStyles: Record<AppointmentStatus, { bgcolor: string; color: string }> = {
  SCHEDULED: { bgcolor: '#e6f0ff', color: '#2457a6' },
  'IN PROGRESS': { bgcolor: '#fff1c2', color: '#7a5200' },
  CANCELLED: { bgcolor: '#fde8e7', color: '#9f2d2a' },
  COMPLETED: { bgcolor: '#e2f3e9', color: '#216642' },
}

export default function AppointmentStatusChip({ status }: { status: string }) {
  const normalized = normalizeAppointmentStatus(status)
  return <Chip
    size="small"
    label={(normalized ?? status.trim()) || 'Unknown'}
    sx={{
      height: 24,
      maxWidth: 190,
      fontSize: 10,
      fontWeight: 700,
      '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      ...(normalized ? statusStyles[normalized] : { bgcolor: '#f0f3f5', color: '#667b8a' }),
    }}
  />
}
