import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Alert, Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent,
  Accordion, AccordionDetails, AccordionSummary, DialogTitle, FormControl, IconButton, InputLabel, MenuItem, Paper, Select,
  Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import type { SelectChangeEvent } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded'
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded'
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import TodayRoundedIcon from '@mui/icons-material/TodayRounded'
import ViewListRoundedIcon from '@mui/icons-material/ViewListRounded'
import AppointmentStatusChip from './AppointmentStatusChip'
import { appointmentStatuses, normalizeAppointmentStatus } from './appointmentStatus'
import { ApiRequestError } from './api/client'
import { appointmentsApi } from './api/appointments.api'
import { appointmentSchedulingData, type SchedulingLookups } from './api/appointmentSchedulingData'
import type { Appointment, AppointmentCreateRequest, Doctor, Patient } from './api/models'
import { useApiMode } from './api/useApiMode'

type AppointmentFields = Omit<AppointmentCreateRequest, 'patient_id' | 'appointment_date'> & {
  patient_id: number | null
  date: string
}
type Notice = { severity: 'success' | 'error'; message: string }
type AppointmentResult =
  | { ok: true; client: ReturnType<typeof useApiMode>['client']; page: number; refreshKey: number; rows: Appointment[]; total: number }
  | { ok: false; client: ReturnType<typeof useApiMode>['client']; page: number; refreshKey: number; error: string }
type RelatedResult =
  | { ok: true; client: ReturnType<typeof useApiMode>['client']; retryKey: number; lookups: SchedulingLookups }
  | { ok: false; client: ReturnType<typeof useApiMode>['client']; retryKey: number; error: string }
type CalendarResult = {
  client: ReturnType<typeof useApiMode>['client']
  retryKey: number
  rows: Appointment[]
  loadedPages: number
  totalPages: number
  complete: boolean
  error?: string
}

const pageSize = 10
const emptyAppointments: Appointment[] = []
const emptyPatients: Patient[] = []
const emptyDoctors: Doctor[] = []
const emptyNames = new Map<number, string>()
const emptyFields: AppointmentFields = { patient_id: null, doctor_id: null, date: '', reason: '', status: 'SCHEDULED' }

function detailMessages(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(detailMessages)
  if (value && typeof value === 'object') return Object.values(value).flatMap(detailMessages)
  return []
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const details = detailMessages(error.details).filter(Boolean).join(' ')
    return details ? `${error.message} ${details}` : error.message
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function toDateTimeInput(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value)
  return match ? `${match[1]}T${match[2]}` : ''
}

function formatAppointmentDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function appointmentDateKey(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return match?.[1] ?? null
}

function appointmentTime(value: string): string {
  const match = /(?:T| )(\d{2}:\d{2}(?::\d{2})?)/.exec(value)
  return match?.[1] ?? 'Time unavailable'
}

function dateHeading(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(
    new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  )
}

function shiftDateKey(value: string, offset: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return localDateKey(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offset))
}

export default function AppointmentsPage() {
  const { client, mode } = useApiMode()
  const schedulingData = useMemo(() => appointmentSchedulingData(client), [client])
  const [page, setPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [lookupRetryKey, setLookupRetryKey] = useState(0)
  const [calendarRetryKey, setCalendarRetryKey] = useState(0)
  const [view, setView] = useState<'calendar' | 'doctor' | 'list'>('calendar')
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(new Date()))
  const [scheduleDate, setScheduleDate] = useState(() => localDateKey(new Date()))
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [calendarResult, setCalendarResult] = useState<CalendarResult | null>(null)
  const [doctorFilter, setDoctorFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [appointmentResult, setAppointmentResult] = useState<AppointmentResult | null>(null)
  const [relatedResult, setRelatedResult] = useState<RelatedResult | null>(null)
  const [search, setSearch] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [fields, setFields] = useState<AppointmentFields>(emptyFields)
  const [originalDate, setOriginalDate] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Appointment | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const currentAppointmentResult = appointmentResult?.client === client && appointmentResult.page === page && appointmentResult.refreshKey === refreshKey
    ? appointmentResult
    : null
  const currentRelatedResult = relatedResult?.client === client && relatedResult.retryKey === lookupRetryKey
    ? relatedResult
    : null
  const loadingAppointments = currentAppointmentResult === null
  const loadingRelated = currentRelatedResult === null
  const rows = currentAppointmentResult?.ok ? currentAppointmentResult.rows : emptyAppointments
  const total = currentAppointmentResult?.ok ? currentAppointmentResult.total : 0
  const appointmentError = currentAppointmentResult && !currentAppointmentResult.ok ? currentAppointmentResult.error : ''
  const lookups = currentRelatedResult?.ok ? currentRelatedResult.lookups : null
  const patients = lookups?.patients ?? emptyPatients
  const doctors = lookups?.doctors ?? emptyDoctors
  const patientNames = lookups?.patientNames ?? emptyNames
  const doctorNames = lookups?.doctorNames ?? emptyNames
  const relatedError = currentRelatedResult && !currentRelatedResult.ok ? currentRelatedResult.error : ''
  const loading = loadingAppointments || loadingRelated
  const currentCalendarResult = calendarResult?.client === client && calendarResult.retryKey === calendarRetryKey
    ? calendarResult
    : null
  const calendarRows = currentCalendarResult?.rows ?? emptyAppointments
  const calendarLoading = view === 'calendar' && (currentCalendarResult === null || (!currentCalendarResult.complete && !currentCalendarResult.error))
  const calendarError = currentCalendarResult?.error ?? ''
  const calendarComplete = currentCalendarResult?.complete ?? false
  const calendarLoadedPages = currentCalendarResult?.loadedPages ?? 0
  const calendarTotalPages = currentCalendarResult?.totalPages ?? null

  const filteredCalendarAppointments = useMemo(() => calendarRows.filter((appointment) => {
    const doctorMatches = doctorFilter === '' || String(appointment.doctor_id ?? '') === doctorFilter
    const statusMatches = statusFilter === '' || appointment.status === statusFilter
    return doctorMatches && statusMatches
  }), [calendarRows, doctorFilter, statusFilter])
  const dailyAppointments = useMemo(() => filteredCalendarAppointments
    .filter((appointment) => appointmentDateKey(appointment.appointment_date) === selectedDate)
    .sort((a, b) => appointmentTime(a.appointment_date).localeCompare(appointmentTime(b.appointment_date))),
  [filteredCalendarAppointments, selectedDate])
  const appointmentCountsByDate = useMemo(() => {
    const counts = new Map<string, number>()
    filteredCalendarAppointments.forEach((appointment) => {
      const key = appointmentDateKey(appointment.appointment_date)
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
    })
    return counts
  }, [filteredCalendarAppointments])
  const statuses = useMemo(() => [...new Set(calendarRows.map((appointment) => appointment.status).filter(Boolean))].sort(), [calendarRows])
  const calendarCells = useMemo(() => {
    const year = calendarMonth.getFullYear()
    const month = calendarMonth.getMonth()
    const firstWeekday = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    return [
      ...Array.from({ length: firstWeekday }, () => null),
      ...Array.from({ length: daysInMonth }, (_, index) => localDateKey(new Date(year, month, index + 1))),
    ]
  }, [calendarMonth])
  const doctorScheduleGroups = useMemo(() => {
    const appointmentsForDate = calendarRows.filter((appointment) => appointmentDateKey(appointment.appointment_date) === scheduleDate)
    const sortByTime = (items: Appointment[]) => [...items].sort((a, b) => appointmentTime(a.appointment_date).localeCompare(appointmentTime(b.appointment_date)))
    const groups = doctors.map((doctor) => ({
      key: `doctor-${doctor.id}`,
      title: `${doctor.first_name} ${doctor.last_name}`,
      appointments: sortByTime(appointmentsForDate.filter((appointment) => appointment.doctor_id === doctor.id)),
    }))
    const knownDoctorIds = new Set(doctors.map((doctor) => doctor.id))
    const missingDoctorIds = [...new Set(appointmentsForDate
      .map((appointment) => appointment.doctor_id)
      .filter((id): id is number => id !== null && !knownDoctorIds.has(id)))].sort((a, b) => a - b)
    missingDoctorIds.forEach((id) => groups.push({
      key: `unknown-${id}`,
      title: `Unknown doctor (#${id})`,
      appointments: sortByTime(appointmentsForDate.filter((appointment) => appointment.doctor_id === id)),
    }))
    groups.push({
      key: 'unassigned',
      title: 'Unassigned doctor',
      appointments: sortByTime(appointmentsForDate.filter((appointment) => appointment.doctor_id === null)),
    })
    return groups
  }, [calendarRows, doctors, scheduleDate])

  const loadAppointments = useCallback(async (signal: AbortSignal): Promise<AppointmentResult> => {
    try {
      const response = await schedulingData.loadAppointmentPage(page + 1, signal)
      return { ok: true, client, page, refreshKey, rows: response.data, total: response.pagination.totalRecords }
    } catch (error) {
      return { ok: false, client, page, refreshKey, error: errorMessage(error) }
    }
  }, [client, page, refreshKey, schedulingData])

  useEffect(() => {
    const controller = new AbortController()
    void loadAppointments(controller.signal).then((result) => {
      if (!controller.signal.aborted) setAppointmentResult(result)
    })
    return () => controller.abort()
  }, [loadAppointments])

  const loadRelated = useCallback(async (signal: AbortSignal): Promise<RelatedResult> => {
    try {
      const lookups = await schedulingData.loadLookups(signal)
      return { ok: true, client, retryKey: lookupRetryKey, lookups }
    } catch (error) {
      return { ok: false, client, retryKey: lookupRetryKey, error: errorMessage(error) }
    }
  }, [client, lookupRetryKey, schedulingData])

  useEffect(() => {
    const controller = new AbortController()
    void loadRelated(controller.signal).then((result) => {
      if (!controller.signal.aborted) setRelatedResult(result)
    })
    return () => controller.abort()
  }, [loadRelated])

  useEffect(() => {
    const controller = new AbortController()
    void schedulingData.loadAllAppointments(controller.signal, (rows, loadedPages, totalPages) => {
      if (!controller.signal.aborted) {
        setCalendarResult({ client, retryKey: calendarRetryKey, rows, loadedPages, totalPages, complete: false })
      }
    }).then((rows) => {
      if (!controller.signal.aborted) {
        const progress = schedulingData.getProgress('appointments')
        setCalendarResult({
          client, retryKey: calendarRetryKey, rows,
          loadedPages: progress.loadedPages,
          totalPages: progress.totalPages ?? progress.loadedPages,
          complete: true,
        })
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return
      const progress = schedulingData.getProgress('appointments')
      setCalendarResult((current) => ({
        client,
        retryKey: calendarRetryKey,
        rows: current?.client === client ? current.rows : [],
        loadedPages: progress.loadedPages,
        totalPages: progress.totalPages ?? 0,
        complete: false,
        error: errorMessage(error),
      }))
    })
    return () => controller.abort()
  }, [calendarRetryKey, client, schedulingData])

  const visibleRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    if (!term) return rows
    return rows.filter((appointment) => {
      const patient = patientNames.get(appointment.patient_id) ?? `Unknown patient ${appointment.patient_id}`
      const doctor = appointment.doctor_id === null ? 'Unassigned' : doctorNames.get(appointment.doctor_id) ?? `Unknown doctor ${appointment.doctor_id}`
      return `${appointment.id} ${patient} ${doctor} ${appointment.appointment_date} ${appointment.reason} ${appointment.status}`.toLocaleLowerCase().includes(term)
    })
  }, [doctorNames, patientNames, rows, search])

  const patientName = (id: number) => {
    return patientNames.get(id) ?? `Unknown patient (#${id})`
  }
  const doctorName = (id: number | null) => {
    if (id === null) return 'Unassigned'
    return doctorNames.get(id) ?? `Unknown doctor (#${id})`
  }

  const beginCreate = (prefillDate?: string) => {
    setEditing(null)
    setFields({ ...emptyFields, date: prefillDate ? `${prefillDate}T00:00` : '' })
    setOriginalDate(null)
    setFieldError('')
    setEditorOpen(true)
  }

  const beginEdit = (appointment: Appointment) => {
    setEditing(appointment)
    setFields({
      patient_id: appointment.patient_id,
      doctor_id: appointment.doctor_id,
      date: toDateTimeInput(appointment.appointment_date),
      reason: appointment.reason,
      status: normalizeAppointmentStatus(appointment.status) ?? '',
    })
    setOriginalDate(appointment.appointment_date)
    setFieldError('')
    setEditorOpen(true)
  }

  const saveAppointment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const patientId = fields.patient_id
    if (patientId === null || !Number.isInteger(patientId)) {
      setFieldError('Select a patient for this appointment.')
      return
    }
    if (!normalizeAppointmentStatus(fields.status)) {
      setFieldError('Select one of the supported appointment statuses.')
      return
    }
    const request: AppointmentCreateRequest = {
      patient_id: patientId,
      doctor_id: fields.doctor_id,
      appointment_date: originalDate ?? fields.date,
      reason: fields.reason,
      status: fields.status,
    }
    setSaving(true)
    try {
      if (editing) await appointmentsApi(client).update(editing.id, request)
      else await appointmentsApi(client).create(request)
      setEditorOpen(false)
      setNotice({ severity: 'success', message: editing ? 'Appointment updated successfully.' : 'Appointment created successfully.' })
      schedulingData.invalidate('appointments')
      setRefreshKey((key) => key + 1)
      setCalendarRetryKey((key) => key + 1)
    } catch (error) {
      setFieldError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await appointmentsApi(client).remove(deleteTarget.id)
      setNotice({ severity: 'success', message: `Appointment #${deleteTarget.id} was deleted.` })
      setDeleteTarget(null)
      schedulingData.invalidate('appointments')
      setCalendarRetryKey((key) => key + 1)
      if (page > 0 && rows.length === 1) setPage((current) => current - 1)
      else setRefreshKey((key) => key + 1)
    } catch (error) {
      setNotice({ severity: 'error', message: errorMessage(error) })
    } finally {
      setDeleting(false)
    }
  }

  const writable = mode === 'demo'
  const retry = () => {
    if (appointmentError) setRefreshKey((key) => key + 1)
    if (relatedError) setLookupRetryKey((key) => key + 1)
  }

  return <Stack spacing={2.5} className="appointments-page">
    <Box className="doctors-heading">
      <Box><Typography variant="h5" sx={{ fontWeight: 700, color: '#18334a' }}>Appointment management</Typography>
        <Typography color="text.secondary">Schedule and review clinic appointments.</Typography></Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, next: 'calendar' | 'doctor' | 'list' | null) => { if (next) setView(next) }} aria-label="Appointment view">
          <ToggleButton value="calendar" aria-label="Calendar view"><CalendarMonthRoundedIcon fontSize="small" sx={{ mr: 0.6 }} />Calendar</ToggleButton>
          <ToggleButton value="doctor" aria-label="Doctor schedule view"><EventAvailableRoundedIcon fontSize="small" sx={{ mr: 0.6 }} />Doctor Schedule</ToggleButton>
          <ToggleButton value="list" aria-label="List view"><ViewListRoundedIcon fontSize="small" sx={{ mr: 0.6 }} />List</ToggleButton>
        </ToggleButtonGroup>
        <Button startIcon={<RefreshRoundedIcon />} onClick={() => { schedulingData.invalidate('appointments'); schedulingData.invalidate('patients'); schedulingData.invalidate('doctors'); setRefreshKey((key) => key + 1); setLookupRetryKey((key) => key + 1); setCalendarRetryKey((key) => key + 1) }} disabled={loading} variant="outlined">Refresh</Button>
        {writable && <Button startIcon={<AddRoundedIcon />} onClick={() => beginCreate(view === 'calendar' ? selectedDate : view === 'doctor' ? scheduleDate : undefined)} variant="contained" className="doctor-add-button">Schedule appointment</Button>}
      </Stack>
    </Box>

    {view === 'calendar' && <Paper className="appointments-calendar-panel" elevation={0}>
      <Box className="calendar-toolbar">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button variant="outlined" size="small" startIcon={<TodayRoundedIcon />} onClick={() => { const today = localDateKey(new Date()); setSelectedDate(today); const date = new Date(); setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1)) }}>Today</Button>
          <ButtonBase aria-label="Previous month" className="calendar-nav-button" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}><ChevronLeftRoundedIcon /></ButtonBase>
          <Typography variant="h6" sx={{ minWidth: 170, textAlign: 'center', color: '#18334a', fontWeight: 700 }}>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(calendarMonth)}</Typography>
          <ButtonBase aria-label="Next month" className="calendar-nav-button" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}><ChevronRightRoundedIcon /></ButtonBase>
        </Stack>
        <Stack direction="row" spacing={1.5} className="calendar-filters">
          <FormControl size="small" className="calendar-filter">
            <InputLabel id="calendar-doctor-filter-label">Doctor</InputLabel>
            <Select labelId="calendar-doctor-filter-label" label="Doctor" value={doctorFilter} onChange={(event: SelectChangeEvent) => setDoctorFilter(event.target.value)}>
              <MenuItem value="">All doctors</MenuItem>
              {doctors.map((doctor) => <MenuItem key={doctor.id} value={String(doctor.id)}>{doctor.first_name} {doctor.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl size="small" className="calendar-filter">
            <InputLabel id="calendar-status-filter-label">Status</InputLabel>
            <Select labelId="calendar-status-filter-label" label="Status" value={statusFilter} onChange={(event: SelectChangeEvent) => setStatusFilter(event.target.value)}>
              <MenuItem value="">All statuses</MenuItem>
              {statuses.map((status) => <MenuItem key={status} value={status}>{status}</MenuItem>)}
            </Select>
          </FormControl>
        </Stack>
      </Box>
      {calendarLoading && <Alert severity="info" className="calendar-load-progress">Loading complete appointment coverage… {calendarLoadedPages}{calendarTotalPages !== null ? ` of ${calendarTotalPages} pages loaded` : 'pages loaded'}.</Alert>}
      {calendarError && <Alert severity="error" className="calendar-load-progress" action={<Button color="inherit" size="small" onClick={() => setCalendarRetryKey((key) => key + 1)}>Retry</Button>}>Calendar data is incomplete. {calendarError}</Alert>}
      {loadingRelated && <Alert severity="info" className="calendar-load-progress">Loading patient and doctor records for appointment names…</Alert>}
      {relatedError && <Alert severity="warning" className="calendar-load-progress" action={<Button color="inherit" size="small" onClick={() => setLookupRetryKey((key) => key + 1)}>Retry names</Button>}>Patient or doctor names may be incomplete. {relatedError}</Alert>}
      <Box className="calendar-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <Typography key={day} variant="caption">{day}</Typography>)}</Box>
      <Box className="calendar-grid" aria-label="Monthly appointment calendar">
        {calendarCells.map((dateKey, index) => {
          if (!dateKey) return <Box key={`empty-${index}`} className="calendar-day-empty" />
          const count = appointmentCountsByDate.get(dateKey) ?? 0
          const selected = selectedDate === dateKey
          const today = localDateKey(new Date()) === dateKey
          return <ButtonBase
            key={dateKey}
            className={`calendar-day${selected ? ' selected' : ''}${today ? ' today' : ''}`}
            onClick={() => setSelectedDate(dateKey)}
            aria-label={`${dateHeading(dateKey)}${count ? `, ${count} appointments` : ', no appointments'}`}
            aria-pressed={selected}
          >
            <span className="calendar-day-number">{Number(dateKey.slice(-2))}</span>
            {count > 0 && <span className="calendar-day-count"><span className="calendar-indicator" />{count} {count === 1 ? 'appointment' : 'appointments'}</span>}
          </ButtonBase>
        })}
      </Box>
      <Box className="calendar-agenda">
        <Box className="calendar-agenda-heading"><Box><Typography variant="h6" sx={{ color: '#18334a', fontWeight: 700 }}>{dateHeading(selectedDate)}</Typography><Typography variant="body2" color="text.secondary">Daily appointment agenda</Typography></Box>
          {writable && <Button startIcon={<AddRoundedIcon />} onClick={() => beginCreate(selectedDate)} variant="contained" className="doctor-add-button">Add appointment</Button>}</Box>
        {!calendarComplete && !calendarError && calendarRows.length === 0
          ? <Box className="doctor-state"><CircularProgress size={24} /><Typography color="text.secondary">Loading this day’s appointments…</Typography></Box>
          : dailyAppointments.length === 0
            ? <Box className="doctor-state calendar-empty"><EventAvailableRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments for this day with the selected filters.</Typography></Box>
            : <Stack spacing={1.25}>
              {dailyAppointments.map((appointment) => <Paper key={appointment.id} className="calendar-agenda-item" elevation={0}>
                <Typography className="calendar-agenda-time">{appointmentTime(appointment.appointment_date)}</Typography>
                <Box className="calendar-agenda-details"><Typography sx={{ fontWeight: 700, color: '#304a5f' }}>{patientName(appointment.patient_id)}</Typography><Typography variant="body2" color="text.secondary">{doctorName(appointment.doctor_id)}</Typography><Typography variant="body2">{appointment.reason || 'No reason provided'}</Typography></Box>
                <AppointmentStatusChip status={appointment.status} />
                {writable && <Box className="calendar-agenda-actions"><IconButton aria-label={`Edit appointment ${appointment.id}`} onClick={() => beginEdit(appointment)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton><IconButton aria-label={`Delete appointment ${appointment.id}`} onClick={() => setDeleteTarget(appointment)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton></Box>}
              </Paper>)}
            </Stack>}
      </Box>
    </Paper>}

    {view === 'doctor' && <Paper className="doctor-schedule-panel" elevation={0}>
      <Box className="doctor-schedule-toolbar">
        <Box><Typography variant="h6" sx={{ color: '#18334a', fontWeight: 700 }}>Doctor schedule</Typography><Typography variant="body2" color="text.secondary">{dateHeading(scheduleDate)}</Typography></Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button aria-label="Previous day" variant="outlined" size="small" onClick={() => setScheduleDate((date) => shiftDateKey(date, -1))}><ChevronLeftRoundedIcon /></Button>
          <TextField size="small" type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} aria-label="Schedule date" slotProps={{ inputLabel: { shrink: true } }} />
          <Button aria-label="Next day" variant="outlined" size="small" onClick={() => setScheduleDate((date) => shiftDateKey(date, 1))}><ChevronRightRoundedIcon /></Button>
          <Button variant="outlined" size="small" startIcon={<TodayRoundedIcon />} onClick={() => setScheduleDate(localDateKey(new Date()))}>Today</Button>
        </Stack>
      </Box>
      {calendarLoading && <Alert severity="info" className="calendar-load-progress">Loading complete appointment coverage… {calendarLoadedPages}{calendarTotalPages !== null ? ` of ${calendarTotalPages} pages loaded` : 'pages loaded'}.</Alert>}
      {calendarError && <Alert severity="error" className="calendar-load-progress" action={<Button color="inherit" size="small" onClick={() => setCalendarRetryKey((key) => key + 1)}>Retry</Button>}>Doctor schedule data is incomplete. {calendarError}</Alert>}
      {loadingRelated && <Alert severity="info" className="calendar-load-progress">Loading patient and doctor records for appointment names…</Alert>}
      {relatedError && <Alert severity="warning" className="calendar-load-progress" action={<Button color="inherit" size="small" onClick={() => setLookupRetryKey((key) => key + 1)}>Retry names</Button>}>Patient or doctor names may be incomplete. {relatedError}</Alert>}
      {!calendarLoading && !calendarError && doctorScheduleGroups.every((group) => group.appointments.length === 0) && <Alert severity="info">No appointments are scheduled for this date. Doctors remain listed below.</Alert>}
      <Stack spacing={1} className="doctor-schedule-groups">
          {doctorScheduleGroups.map((group) => <Accordion key={group.key} className="doctor-schedule-accordion" defaultExpanded={group.appointments.length > 0}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />} aria-controls={`${group.key}-content`} id={`${group.key}-header`}>
              <Typography sx={{ fontWeight: 700, color: '#304a5f' }}>{group.title}</Typography>
              <span className="doctor-schedule-count">{group.appointments.length === 0 ? 'No appointments' : `${group.appointments.length} ${group.appointments.length === 1 ? 'appointment' : 'appointments'}`}</span>
            </AccordionSummary>
            <AccordionDetails id={`${group.key}-content`}>
              {group.appointments.length === 0
                ? <Typography variant="body2" color="text.secondary">No appointments scheduled for this doctor on this date.</Typography>
                : <Stack spacing={1}>
                  {group.appointments.map((appointment) => <Paper key={appointment.id} className="calendar-agenda-item" elevation={0}>
                    <Typography className="calendar-agenda-time">{appointmentTime(appointment.appointment_date)}</Typography>
                    <Box className="calendar-agenda-details"><Typography sx={{ fontWeight: 700, color: '#304a5f' }}>{patientName(appointment.patient_id)}</Typography><Typography variant="body2">{appointment.reason || 'No reason provided'}</Typography></Box>
                    <AppointmentStatusChip status={appointment.status} />
                    {writable && <Box className="calendar-agenda-actions"><IconButton aria-label={`Edit appointment ${appointment.id}`} onClick={() => beginEdit(appointment)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton><IconButton aria-label={`Delete appointment ${appointment.id}`} onClick={() => setDeleteTarget(appointment)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton></Box>}
                  </Paper>)}
                </Stack>}
            </AccordionDetails>
          </Accordion>)}
      </Stack>
      {calendarLoading && calendarRows.length > 0 && <Typography className="schedule-partial-note" variant="caption" color="text.secondary">Showing {calendarRows.length} appointments from {calendarLoadedPages} loaded page{calendarLoadedPages === 1 ? '' : 's'}; this schedule is not complete yet.</Typography>}
      {calendarComplete && <Typography className="schedule-partial-note" variant="caption" color="text.secondary">Complete appointment coverage loaded for this API mode.</Typography>}
    </Paper>}

    {view === 'list' && <Paper className="doctors-panel appointments-management-panel" elevation={0}>
      <Box className="doctors-toolbar">
        <Box><Typography variant="h6" sx={{ fontWeight: 700 }}>Appointments</Typography>
          <Typography variant="body2" color="text.secondary">{mode === 'portfolio' ? 'Portfolio data · read only' : 'Demo data · editing enabled'}</Typography></Box>
        <TextField size="small" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this page" aria-label="Search appointments on this page" className="doctor-search"
          slotProps={{ input: { startAdornment: <SearchRoundedIcon fontSize="small" sx={{ color: '#91a0ac', mr: 1 }} /> } }} />
      </Box>

      {appointmentError && <Box sx={{ px: 2.5, pb: 2 }}><Alert severity="error" action={<Button color="inherit" size="small" onClick={retry}>Retry</Button>}>Could not load appointments. {appointmentError}</Alert></Box>}
      {relatedError && <Box sx={{ px: 2.5, pb: 2 }}><Alert severity="error" action={<Button color="inherit" size="small" onClick={retry}>Retry</Button>}>Could not load patient and doctor records. {relatedError}</Alert></Box>}

      {loading ? <Box className="doctor-state"><CircularProgress size={28} /><Typography color="text.secondary">Loading appointments…</Typography></Box>
        : appointmentError ? <Box className="doctor-state"><EventAvailableRoundedIcon color="disabled" /><Typography color="text.secondary">Appointments are unavailable until the connection is restored.</Typography></Box>
          : rows.length === 0 ? <Box className="doctor-state"><EventAvailableRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments found.</Typography>{writable && <Button onClick={() => beginCreate()} startIcon={<AddRoundedIcon />}>Schedule the first appointment</Button>}</Box>
            : visibleRows.length === 0 ? <Box className="doctor-state"><SearchRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments on this page match “{search}”.</Typography></Box>
              : <TableContainer><Table aria-label="Appointments">
                <TableHead><TableRow><TableCell>ID</TableCell><TableCell>Patient</TableCell><TableCell>Doctor</TableCell><TableCell>Date &amp; time</TableCell><TableCell>Reason</TableCell><TableCell>Status</TableCell>{writable && <TableCell align="right">Actions</TableCell>}</TableRow></TableHead>
                <TableBody>{visibleRows.map((appointment) => <TableRow key={appointment.id} hover>
                  <TableCell>#{appointment.id}</TableCell><TableCell><Typography sx={{ fontWeight: 600, color: '#304a5f' }}>{patientName(appointment.patient_id)}</Typography></TableCell><TableCell>{doctorName(appointment.doctor_id)}</TableCell><TableCell>{formatAppointmentDate(appointment.appointment_date)}</TableCell><TableCell>{appointment.reason || '—'}</TableCell><TableCell><AppointmentStatusChip status={appointment.status} /></TableCell>
                  {writable && <TableCell align="right" className="doctor-actions"><IconButton aria-label={`Edit appointment ${appointment.id}`} onClick={() => beginEdit(appointment)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton><IconButton aria-label={`Delete appointment ${appointment.id}`} onClick={() => setDeleteTarget(appointment)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton></TableCell>}
                </TableRow>)}</TableBody>
              </Table></TableContainer>}
      {!loadingAppointments && !appointmentError && total > 0 && <TablePagination component="div" count={total} page={page} onPageChange={(_, next) => setPage(next)} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]} labelRowsPerPage="Appointments per page" />}
    </Paper>}

    <Dialog open={editorOpen} onClose={() => !saving && setEditorOpen(false)} fullWidth maxWidth="sm" aria-labelledby="appointment-editor-title">
      <Box component="form" onSubmit={saveAppointment} noValidate>
        <DialogTitle id="appointment-editor-title">{editing ? 'Edit appointment' : 'Schedule appointment'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {fieldError && <Alert severity="error" role="alert">{fieldError}</Alert>}
          {editing && !normalizeAppointmentStatus(editing.status) && <Alert severity="warning">This appointment has an existing status of “{editing.status}”. Select a supported status to replace it before saving.</Alert>}
          {editing && !toDateTimeInput(editing.appointment_date) && editing.appointment_date && <Alert severity="info">This appointment’s original date value cannot be represented in the local date/time field. It will be preserved unless you enter a replacement.</Alert>}
          {relatedError && <Alert severity="warning">Patient or doctor choices are unavailable: {relatedError}</Alert>}
          <FormControl fullWidth required>
            <InputLabel id="appointment-patient-label">Patient</InputLabel>
            <Select labelId="appointment-patient-label" label="Patient" required value={fields.patient_id === null ? '' : String(fields.patient_id)} onChange={(event: SelectChangeEvent) => { const value = event.target.value; setFields((current) => ({ ...current, patient_id: value === '' ? null : Number(value) })); setFieldError('') }}>
              <MenuItem value="" disabled>Select a patient</MenuItem>
              {fields.patient_id !== null && !patientNames.has(fields.patient_id) && <MenuItem value={String(fields.patient_id)}>Current patient #{fields.patient_id}</MenuItem>}
              {patients.map((patient) => <MenuItem key={patient.id} value={String(patient.id)}>{patient.first_name} {patient.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl fullWidth>
            <InputLabel id="appointment-doctor-label">Doctor</InputLabel>
            <Select labelId="appointment-doctor-label" label="Doctor" value={fields.doctor_id === null ? '' : String(fields.doctor_id)} onChange={(event: SelectChangeEvent) => { const value = event.target.value; setFields((current) => ({ ...current, doctor_id: value === '' ? null : Number(value) })); setFieldError('') }}>
              <MenuItem value=""><em>Unassigned</em></MenuItem>
              {fields.doctor_id !== null && !doctorNames.has(fields.doctor_id) && <MenuItem value={String(fields.doctor_id)}>Current doctor #{fields.doctor_id}</MenuItem>}
              {doctors.map((doctor) => <MenuItem key={doctor.id} value={String(doctor.id)}>{doctor.first_name} {doctor.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField label="Appointment date and time" type="datetime-local" value={fields.date} onChange={(event) => { setFields((current) => ({ ...current, date: event.target.value })); setOriginalDate(null); setFieldError('') }} slotProps={{ inputLabel: { shrink: true } }} helperText={!editing && fields.date ? 'Selected calendar date is prefilled; adjust the appointment time before saving.' : 'Local date/time is kept as entered without UTC conversion.'} />
          <TextField label="Reason" value={fields.reason} onChange={(event) => { setFields((current) => ({ ...current, reason: event.target.value })); setFieldError('') }} multiline minRows={2} />
          <FormControl fullWidth required>
            <InputLabel id="appointment-status-label">Status</InputLabel>
            <Select labelId="appointment-status-label" label="Status" required value={fields.status} onChange={(event: SelectChangeEvent) => { setFields((current) => ({ ...current, status: event.target.value })); setFieldError('') }}>
              <MenuItem value="" disabled>Select status</MenuItem>
              {appointmentStatuses.map((status) => <MenuItem key={status} value={status}>{status}</MenuItem>)}
            </Select>
          </FormControl>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEditorOpen(false)} disabled={saving}>Cancel</Button><Button type="submit" variant="contained" disabled={saving || loadingRelated}>{saving ? <CircularProgress size={20} color="inherit" /> : editing ? 'Save changes' : 'Create appointment'}</Button></DialogActions>
      </Box>
    </Dialog>

    <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} aria-labelledby="appointment-delete-title">
      <DialogTitle id="appointment-delete-title">Delete appointment?</DialogTitle>
      <DialogContent><Typography>Delete appointment <strong>#{deleteTarget?.id}</strong> for <strong>{deleteTarget ? patientName(deleteTarget.patient_id) : ''}</strong> on <strong>{deleteTarget ? formatAppointmentDate(deleteTarget.appointment_date) : ''}</strong>? This action cannot be undone.</Typography></DialogContent>
      <DialogActions><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button><Button color="error" variant="contained" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? <CircularProgress size={20} color="inherit" /> : 'Delete appointment'}</Button></DialogActions>
    </Dialog>
    <Snackbar open={Boolean(notice)} autoHideDuration={5000} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
      {notice ? <Alert severity={notice.severity} onClose={() => setNotice(null)} variant="filled">{notice.message}</Alert> : undefined}
    </Snackbar>
  </Stack>
}
