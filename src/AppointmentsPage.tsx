import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControl, IconButton, InputLabel, MenuItem, Paper, Select,
  Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, TextField, Typography,
} from '@mui/material'
import type { SelectChangeEvent } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { ApiRequestError } from './api/client'
import { appointmentsApi } from './api/appointments.api'
import { doctorsApi } from './api/doctors.api'
import { patientsApi } from './api/patients.api'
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
  | { ok: true; client: ReturnType<typeof useApiMode>['client']; retryKey: number; patients: Patient[]; doctors: Doctor[] }
  | { ok: false; client: ReturnType<typeof useApiMode>['client']; retryKey: number; error: string }

const pageSize = 10
const emptyAppointments: Appointment[] = []
const emptyPatients: Patient[] = []
const emptyDoctors: Doctor[] = []
const emptyFields: AppointmentFields = { patient_id: null, doctor_id: null, date: '', reason: '', status: '' }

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

export default function AppointmentsPage() {
  const { client, mode } = useApiMode()
  const [page, setPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [lookupRetryKey, setLookupRetryKey] = useState(0)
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
  const patients = currentRelatedResult?.ok ? currentRelatedResult.patients : emptyPatients
  const doctors = currentRelatedResult?.ok ? currentRelatedResult.doctors : emptyDoctors
  const relatedError = currentRelatedResult && !currentRelatedResult.ok ? currentRelatedResult.error : ''
  const loading = loadingAppointments || loadingRelated

  const loadAppointments = useCallback(async (signal: AbortSignal): Promise<AppointmentResult> => {
    try {
      const response = await appointmentsApi(client).list({ query: { page: page + 1, limit: pageSize }, signal })
      return { ok: true, client, page, refreshKey, rows: response.data, total: response.pagination.totalRecords }
    } catch (error) {
      return { ok: false, client, page, refreshKey, error: errorMessage(error) }
    }
  }, [client, page, refreshKey])

  useEffect(() => {
    const controller = new AbortController()
    void loadAppointments(controller.signal).then((result) => {
      if (!controller.signal.aborted) setAppointmentResult(result)
    })
    return () => controller.abort()
  }, [loadAppointments])

  const loadRelated = useCallback(async (signal: AbortSignal): Promise<RelatedResult> => {
    const loadAllPatients = async () => {
      const first = await patientsApi(client).list({ query: { page: 1, limit: pageSize }, signal })
      const records = [...first.data]
      for (let pageNumber = 2; pageNumber <= first.pagination.totalPages; pageNumber += 1) {
        const response = await patientsApi(client).list({ query: { page: pageNumber, limit: first.pagination.limit }, signal })
        records.push(...response.data)
      }
      return records
    }
    const loadAllDoctors = async () => {
      const first = await doctorsApi(client).list({ query: { page: 1, limit: pageSize }, signal })
      const records = [...first.data]
      for (let pageNumber = 2; pageNumber <= first.pagination.totalPages; pageNumber += 1) {
        const response = await doctorsApi(client).list({ query: { page: pageNumber, limit: first.pagination.limit }, signal })
        records.push(...response.data)
      }
      return records
    }
    try {
      const [patientRows, doctorRows] = await Promise.all([loadAllPatients(), loadAllDoctors()])
      return { ok: true, client, retryKey: lookupRetryKey, patients: patientRows, doctors: doctorRows }
    } catch (error) {
      return { ok: false, client, retryKey: lookupRetryKey, error: errorMessage(error) }
    }
  }, [client, lookupRetryKey])

  useEffect(() => {
    const controller = new AbortController()
    void loadRelated(controller.signal).then((result) => {
      if (!controller.signal.aborted) setRelatedResult(result)
    })
    return () => controller.abort()
  }, [loadRelated])

  const patientsById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient] as const)), [patients])
  const doctorsById = useMemo(() => new Map(doctors.map((doctor) => [doctor.id, doctor] as const)), [doctors])
  const visibleRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    if (!term) return rows
    return rows.filter((appointment) => {
      const patient = patientsById.get(appointment.patient_id)
      const doctor = appointment.doctor_id === null ? undefined : doctorsById.get(appointment.doctor_id)
      return `${appointment.id} ${patient ? `${patient.first_name} ${patient.last_name}` : `Unknown patient ${appointment.patient_id}`} ${doctor ? `${doctor.first_name} ${doctor.last_name}` : ''} ${appointment.appointment_date} ${appointment.reason} ${appointment.status}`.toLocaleLowerCase().includes(term)
    })
  }, [doctorsById, patientsById, rows, search])

  const patientName = (id: number) => {
    const patient = patientsById.get(id)
    return patient ? `${patient.first_name} ${patient.last_name}` : `Unknown patient (#${id})`
  }
  const doctorName = (id: number | null) => {
    if (id === null) return 'Unassigned'
    const doctor = doctorsById.get(id)
    return doctor ? `${doctor.first_name} ${doctor.last_name}` : `Unknown doctor (#${id})`
  }

  const beginCreate = () => {
    setEditing(null)
    setFields(emptyFields)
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
      status: appointment.status,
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
      setRefreshKey((key) => key + 1)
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
        <Button startIcon={<RefreshRoundedIcon />} onClick={() => { setRefreshKey((key) => key + 1); setLookupRetryKey((key) => key + 1) }} disabled={loading} variant="outlined">Refresh</Button>
        {writable && <Button startIcon={<AddRoundedIcon />} onClick={beginCreate} variant="contained" className="doctor-add-button">Schedule appointment</Button>}
      </Stack>
    </Box>

    <Paper className="doctors-panel appointments-management-panel" elevation={0}>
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
          : rows.length === 0 ? <Box className="doctor-state"><EventAvailableRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments found.</Typography>{writable && <Button onClick={beginCreate} startIcon={<AddRoundedIcon />}>Schedule the first appointment</Button>}</Box>
            : visibleRows.length === 0 ? <Box className="doctor-state"><SearchRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments on this page match “{search}”.</Typography></Box>
              : <TableContainer><Table aria-label="Appointments">
                <TableHead><TableRow><TableCell>ID</TableCell><TableCell>Patient</TableCell><TableCell>Doctor</TableCell><TableCell>Date &amp; time</TableCell><TableCell>Reason</TableCell><TableCell>Status</TableCell>{writable && <TableCell align="right">Actions</TableCell>}</TableRow></TableHead>
                <TableBody>{visibleRows.map((appointment) => <TableRow key={appointment.id} hover>
                  <TableCell>#{appointment.id}</TableCell><TableCell><Typography sx={{ fontWeight: 600, color: '#304a5f' }}>{patientName(appointment.patient_id)}</Typography></TableCell><TableCell>{doctorName(appointment.doctor_id)}</TableCell><TableCell>{formatAppointmentDate(appointment.appointment_date)}</TableCell><TableCell>{appointment.reason || '—'}</TableCell><TableCell><span className={`appointment-status status-${appointment.status.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>{appointment.status || '—'}</span></TableCell>
                  {writable && <TableCell align="right" className="doctor-actions"><IconButton aria-label={`Edit appointment ${appointment.id}`} onClick={() => beginEdit(appointment)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton><IconButton aria-label={`Delete appointment ${appointment.id}`} onClick={() => setDeleteTarget(appointment)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton></TableCell>}
                </TableRow>)}</TableBody>
              </Table></TableContainer>}
      {!loadingAppointments && !appointmentError && total > 0 && <TablePagination component="div" count={total} page={page} onPageChange={(_, next) => setPage(next)} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]} labelRowsPerPage="Appointments per page" />}
    </Paper>

    <Dialog open={editorOpen} onClose={() => !saving && setEditorOpen(false)} fullWidth maxWidth="sm" aria-labelledby="appointment-editor-title">
      <Box component="form" onSubmit={saveAppointment} noValidate>
        <DialogTitle id="appointment-editor-title">{editing ? 'Edit appointment' : 'Schedule appointment'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {fieldError && <Alert severity="error" role="alert">{fieldError}</Alert>}
          {editing && !toDateTimeInput(editing.appointment_date) && editing.appointment_date && <Alert severity="info">This appointment’s original date value cannot be represented in the local date/time field. It will be preserved unless you enter a replacement.</Alert>}
          {relatedError && <Alert severity="warning">Patient or doctor choices are unavailable: {relatedError}</Alert>}
          <FormControl fullWidth required>
            <InputLabel id="appointment-patient-label">Patient</InputLabel>
            <Select labelId="appointment-patient-label" label="Patient" required value={fields.patient_id === null ? '' : String(fields.patient_id)} onChange={(event: SelectChangeEvent) => { const value = event.target.value; setFields((current) => ({ ...current, patient_id: value === '' ? null : Number(value) })); setFieldError('') }}>
              <MenuItem value="" disabled>Select a patient</MenuItem>
              {fields.patient_id !== null && !patientsById.has(fields.patient_id) && <MenuItem value={String(fields.patient_id)}>Current patient #{fields.patient_id}</MenuItem>}
              {patients.map((patient) => <MenuItem key={patient.id} value={String(patient.id)}>{patient.first_name} {patient.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl fullWidth>
            <InputLabel id="appointment-doctor-label">Doctor</InputLabel>
            <Select labelId="appointment-doctor-label" label="Doctor" value={fields.doctor_id === null ? '' : String(fields.doctor_id)} onChange={(event: SelectChangeEvent) => { const value = event.target.value; setFields((current) => ({ ...current, doctor_id: value === '' ? null : Number(value) })); setFieldError('') }}>
              <MenuItem value=""><em>Unassigned</em></MenuItem>
              {fields.doctor_id !== null && !doctorsById.has(fields.doctor_id) && <MenuItem value={String(fields.doctor_id)}>Current doctor #{fields.doctor_id}</MenuItem>}
              {doctors.map((doctor) => <MenuItem key={doctor.id} value={String(doctor.id)}>{doctor.first_name} {doctor.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField label="Appointment date and time" type="datetime-local" value={fields.date} onChange={(event) => { setFields((current) => ({ ...current, date: event.target.value })); setOriginalDate(null); setFieldError('') }} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Reason" value={fields.reason} onChange={(event) => { setFields((current) => ({ ...current, reason: event.target.value })); setFieldError('') }} multiline minRows={2} />
          <TextField label="Status" value={fields.status} onChange={(event) => { setFields((current) => ({ ...current, status: event.target.value })); setFieldError('') }} helperText="Enter a status supported by your clinic API." />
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
