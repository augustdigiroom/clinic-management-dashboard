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
import PeopleAltRoundedIcon from '@mui/icons-material/PeopleAltRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { ApiRequestError } from './api/client'
import { doctorsApi } from './api/doctors.api'
import { patientsApi } from './api/patients.api'
import type { Doctor, Patient } from './api/models'
import { useApiMode } from './api/useApiMode'

type PatientFields = Omit<Patient, 'id'>
type Notice = { severity: 'success' | 'error'; message: string }
type PatientLoadResult = { ok: true; rows: Patient[]; total: number } | { ok: false; error: string }
type DoctorLoadResult = { ok: true; rows: Doctor[] } | { ok: false; error: string }
type PageLoadResult = {
  client: ReturnType<typeof useApiMode>['client']
  page: number
  refreshKey: number
  patients: PatientLoadResult
  doctors: DoctorLoadResult
}
const pageSize = 10
const emptyPatients: Patient[] = []
const emptyDoctors: Doctor[] = []
const emptyFields: PatientFields = {
  first_name: '', last_name: '', age: 0, gender: '', diagnosis: '', contact_number: '', doctor_id: null,
}

function supportedGender(value: string): string {
  const normalized = value.trim().toLocaleLowerCase()
  if (normalized === 'male') return 'Male'
  if (normalized === 'female') return 'Female'
  return ''
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function detailMessages(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(detailMessages)
  if (value && typeof value === 'object') return Object.values(value).flatMap(detailMessages)
  return []
}

function errorMessage(error: unknown) {
  if (error instanceof ApiRequestError) {
    const details = detailMessages(error.details).filter(Boolean).join(' ')
    return details ? `${error.message} ${details}` : error.message
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export default function PatientsPage() {
  const { client, mode } = useApiMode()
  const [page, setPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loadResult, setLoadResult] = useState<PageLoadResult | null>(null)
  const [search, setSearch] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Patient | null>(null)
  const [fields, setFields] = useState<PatientFields>(emptyFields)
  const [fieldError, setFieldError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Patient | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const currentResult = loadResult?.client === client && loadResult.page === page && loadResult.refreshKey === refreshKey
    ? loadResult
    : null
  const loading = currentResult === null
  const rows = currentResult?.patients.ok ? currentResult.patients.rows : emptyPatients
  const total = currentResult?.patients.ok ? currentResult.patients.total : 0
  const loadError = currentResult && !currentResult.patients.ok ? currentResult.patients.error : ''
  const doctors = currentResult?.doctors.ok ? currentResult.doctors.rows : emptyDoctors
  const doctorError = currentResult && !currentResult.doctors.ok ? currentResult.doctors.error : ''

  const loadPage = useCallback(async (signal: AbortSignal): Promise<PageLoadResult> => {
    const patientRequest = async (): Promise<PatientLoadResult> => {
      try {
        const response = await patientsApi(client).list({ query: { page: page + 1, limit: pageSize }, signal })
        return { ok: true, rows: response.data, total: response.pagination.totalRecords }
      } catch (error) {
        if (isAbortError(error) || (signal.aborted && error instanceof ApiRequestError)) {
          return { ok: false, error: '' }
        }
        return { ok: false, error: errorMessage(error) }
      }
    }
    const doctorRequest = async (): Promise<DoctorLoadResult> => {
      try {
        const first = await doctorsApi(client).list({ query: { page: 1, limit: pageSize }, signal })
        const allDoctors = [...first.data]
        for (let nextPage = 2; nextPage <= first.pagination.totalPages; nextPage += 1) {
          const response = await doctorsApi(client).list({ query: { page: nextPage, limit: pageSize }, signal })
          allDoctors.push(...response.data)
        }
        return { ok: true, rows: allDoctors }
      } catch (error) {
        if (isAbortError(error) || (signal.aborted && error instanceof ApiRequestError)) {
          return { ok: false, error: '' }
        }
        return { ok: false, error: errorMessage(error) }
      }
    }
    const [patients, doctors] = await Promise.all([patientRequest(), doctorRequest()])
    return { client, page, refreshKey, patients, doctors }
  }, [client, page, refreshKey])

  useEffect(() => {
    const controller = new AbortController()
    void loadPage(controller.signal).then((result) => {
      if (!controller.signal.aborted) setLoadResult(result)
    })
    return () => controller.abort()
  }, [loadPage])

  const visibleRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    if (!term) return rows
    return rows.filter((patient) => {
      const doctor = doctors.find((item) => item.id === patient.doctor_id)
      return `${patient.id} ${patient.first_name} ${patient.last_name} ${patient.age} ${patient.gender} ${patient.diagnosis} ${patient.contact_number} ${doctor?.first_name ?? ''} ${doctor?.last_name ?? ''}`.toLocaleLowerCase().includes(term)
    })
  }, [doctors, rows, search])

  const beginCreate = () => {
    setEditing(null)
    setFields(emptyFields)
    setFieldError('')
    setEditorOpen(true)
  }

  const beginEdit = (patient: Patient) => {
    setEditing(patient)
    setFields({
      first_name: patient.first_name, last_name: patient.last_name, age: patient.age,
      gender: supportedGender(patient.gender), diagnosis: patient.diagnosis, contact_number: patient.contact_number,
      doctor_id: patient.doctor_id,
    })
    setFieldError('')
    setEditorOpen(true)
  }

  const changeText = (field: Exclude<keyof PatientFields, 'age' | 'doctor_id'>, value: string) => {
    setFields((current) => ({ ...current, [field]: value }))
    setFieldError('')
  }

  const savePatient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalized: PatientFields = {
      ...fields,
      first_name: fields.first_name.trim(), last_name: fields.last_name.trim(),
      gender: fields.gender.trim(), diagnosis: fields.diagnosis.trim(), contact_number: fields.contact_number.trim(),
    }
    if (!normalized.first_name || !normalized.last_name || !normalized.gender || !normalized.diagnosis || !normalized.contact_number) {
      setFieldError('Complete all patient fields, or leave the doctor unassigned.')
      return
    }
    if (!Number.isInteger(normalized.age) || normalized.age < 0) {
      setFieldError('Enter an age as a whole number of zero or more.')
      return
    }
    setSaving(true)
    try {
      if (editing) await patientsApi(client).update(editing.id, normalized)
      else await patientsApi(client).create(normalized)
      setEditorOpen(false)
      setNotice({ severity: 'success', message: editing ? 'Patient updated successfully.' : 'Patient registered successfully.' })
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
      await patientsApi(client).remove(deleteTarget.id)
      setNotice({ severity: 'success', message: `${deleteTarget.first_name} ${deleteTarget.last_name} was deleted.` })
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
  const doctorName = (id: number | null) => {
    if (id === null) return 'Unassigned'
    const doctor = doctors.find((item) => item.id === id)
    return doctor ? `${doctor.first_name} ${doctor.last_name}` : `Doctor #${id}`
  }

  return <Stack spacing={2.5} className="doctors-page patients-page">
    <Box className="doctors-heading">
      <Box><Typography variant="h5" sx={{ fontWeight: 700, color: '#18334a' }}>Patient management</Typography>
        <Typography color="text.secondary">Review and manage patient records.</Typography></Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button startIcon={<RefreshRoundedIcon />} onClick={() => setRefreshKey((key) => key + 1)} disabled={loading} variant="outlined">Refresh</Button>
        {writable && <Button startIcon={<AddRoundedIcon />} onClick={beginCreate} variant="contained" className="doctor-add-button">Register patient</Button>}
      </Stack>
    </Box>

    <Paper className="doctors-panel patients-panel" elevation={0}>
      <Box className="doctors-toolbar">
        <Box><Typography variant="h6" sx={{ fontWeight: 700 }}>Patients</Typography>
          <Typography variant="body2" color="text.secondary">{mode === 'portfolio' ? 'Portfolio data · read only' : 'Demo data · editing enabled'}</Typography></Box>
        <TextField size="small" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this page" aria-label="Search patients on this page" className="doctor-search"
          slotProps={{ input: { startAdornment: <SearchRoundedIcon fontSize="small" sx={{ color: '#91a0ac', mr: 1 }} /> } }} />
      </Box>

      {loading ? <Box className="doctor-state"><CircularProgress size={28} /><Typography color="text.secondary">Loading patients…</Typography></Box>
        : loadError ? <Box className="doctor-state"><Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setRefreshKey((key) => key + 1)}>Retry</Button>}>Could not load patients. {loadError}</Alert></Box>
          : rows.length === 0 ? <Box className="doctor-state"><PeopleAltRoundedIcon color="disabled" /><Typography color="text.secondary">No patients found.</Typography>{writable && <Button onClick={beginCreate} startIcon={<AddRoundedIcon />}>Register the first patient</Button>}</Box>
            : visibleRows.length === 0 ? <Box className="doctor-state"><SearchRoundedIcon color="disabled" /><Typography color="text.secondary">No patients on this page match “{search}”.</Typography></Box>
              : <TableContainer><Table aria-label="Patients">
                <TableHead><TableRow><TableCell>ID</TableCell><TableCell>Patient</TableCell><TableCell>Age</TableCell><TableCell>Gender</TableCell><TableCell>Diagnosis</TableCell><TableCell>Contact number</TableCell><TableCell>Assigned doctor</TableCell>{writable && <TableCell align="right">Actions</TableCell>}</TableRow></TableHead>
                <TableBody>{visibleRows.map((patient) => <TableRow key={patient.id} hover>
                  <TableCell>#{patient.id}</TableCell>
                  <TableCell><Typography sx={{ fontWeight: 600, color: '#304a5f' }}>{patient.first_name} {patient.last_name}</Typography></TableCell>
                  <TableCell>{patient.age}</TableCell><TableCell>{patient.gender}</TableCell><TableCell>{patient.diagnosis}</TableCell><TableCell>{patient.contact_number}</TableCell><TableCell>{doctorName(patient.doctor_id)}</TableCell>
                  {writable && <TableCell align="right" className="doctor-actions">
                    <IconButton aria-label={`Edit ${patient.first_name} ${patient.last_name}`} onClick={() => beginEdit(patient)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton>
                    <IconButton aria-label={`Delete ${patient.first_name} ${patient.last_name}`} onClick={() => setDeleteTarget(patient)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
                  </TableCell>}
                </TableRow>)}</TableBody>
              </Table></TableContainer>}
      {!loading && !loadError && total > 0 && <TablePagination component="div" count={total} page={page} onPageChange={(_, next) => setPage(next)} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]} labelRowsPerPage="Patients per page" />}
    </Paper>

    <Dialog open={editorOpen} onClose={() => !saving && setEditorOpen(false)} fullWidth maxWidth="sm" aria-labelledby="patient-editor-title">
      <Box component="form" onSubmit={savePatient} noValidate>
        <DialogTitle id="patient-editor-title">{editing ? 'Edit patient' : 'Register patient'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {fieldError && <Alert severity="error" role="alert">{fieldError}</Alert>}
          {doctorError && <Alert severity="warning">Doctor list unavailable: {doctorError}. You can retain an existing assignment, or choose unassigned.</Alert>}
          {editing && !supportedGender(editing.gender) && <Alert severity="warning">This patient has an existing gender value of “{editing.gender}”. Select Male or Female to replace it before saving.</Alert>}
          <TextField required autoFocus label="First name" value={fields.first_name} onChange={(event) => changeText('first_name', event.target.value)} />
          <TextField required label="Last name" value={fields.last_name} onChange={(event) => changeText('last_name', event.target.value)} />
          <TextField required label="Age" type="number" value={Number.isNaN(fields.age) ? '' : fields.age} onChange={(event) => { const age = event.target.value === '' ? Number.NaN : Number(event.target.value); setFields((current) => ({ ...current, age })); setFieldError('') }} />
          <FormControl fullWidth required>
            <InputLabel id="patient-gender-label">Gender</InputLabel>
            <Select
              labelId="patient-gender-label"
              label="Gender"
              required
              displayEmpty
              value={fields.gender}
              onChange={(event: SelectChangeEvent) => changeText('gender', event.target.value)}
              renderValue={(value) => value || <span style={{ color: '#8796a3' }}>Select gender</span>}
            >
              <MenuItem value="" disabled>Select gender</MenuItem>
              <MenuItem value="Male">Male</MenuItem>
              <MenuItem value="Female">Female</MenuItem>
            </Select>
          </FormControl>
          <TextField required label="Diagnosis" value={fields.diagnosis} onChange={(event) => changeText('diagnosis', event.target.value)} />
          <TextField required label="Contact number" value={fields.contact_number} onChange={(event) => changeText('contact_number', event.target.value)} />
          <FormControl fullWidth>
            <InputLabel id="patient-doctor-label">Assigned doctor</InputLabel>
            <Select labelId="patient-doctor-label" label="Assigned doctor" value={fields.doctor_id === null ? '' : String(fields.doctor_id)} onChange={(event: SelectChangeEvent) => { const value = event.target.value; setFields((current) => ({ ...current, doctor_id: value === '' ? null : Number(value) })); setFieldError('') }}>
              <MenuItem value=""><em>Unassigned</em></MenuItem>
              {fields.doctor_id !== null && !doctors.some((doctor) => doctor.id === fields.doctor_id) && <MenuItem value={String(fields.doctor_id)}>Current assignment · Doctor #{fields.doctor_id}</MenuItem>}
              {doctors.map((doctor) => <MenuItem key={doctor.id} value={String(doctor.id)}>{doctor.first_name} {doctor.last_name} · {doctor.specialization}</MenuItem>)}
            </Select>
          </FormControl>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEditorOpen(false)} disabled={saving}>Cancel</Button><Button type="submit" variant="contained" disabled={saving}>{saving ? <CircularProgress size={20} color="inherit" /> : editing ? 'Save changes' : 'Create patient'}</Button></DialogActions>
      </Box>
    </Dialog>

    <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} aria-labelledby="patient-delete-title">
      <DialogTitle id="patient-delete-title">Delete patient?</DialogTitle>
      <DialogContent><Stack spacing={1}><Typography>Delete <strong>{deleteTarget?.first_name} {deleteTarget?.last_name}</strong> (ID #{deleteTarget?.id})? This action cannot be undone.</Typography><Alert severity="warning">Deleting a patient may also delete associated appointments.</Alert></Stack></DialogContent>
      <DialogActions><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button><Button color="error" variant="contained" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? <CircularProgress size={20} color="inherit" /> : 'Delete patient'}</Button></DialogActions>
    </Dialog>
    <Snackbar open={Boolean(notice)} autoHideDuration={5000} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
      {notice ? <Alert severity={notice.severity} onClose={() => setNotice(null)} variant="filled">{notice.message}</Alert> : undefined}
    </Snackbar>
  </Stack>
}
