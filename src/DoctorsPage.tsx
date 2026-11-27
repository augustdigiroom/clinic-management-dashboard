import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, Paper, Snackbar, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TablePagination, TableRow, TextField, Typography,
} from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import MedicalServicesRoundedIcon from '@mui/icons-material/MedicalServicesRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import { ApiRequestError } from './api/client'
import { doctorsApi } from './api/doctors.api'
import type { Doctor } from './api/models'
import { useApiMode } from './api/useApiMode'

type DoctorFields = Omit<Doctor, 'id'>
type Notice = { severity: 'success' | 'error'; message: string }
type DoctorLoadResult =
  | { ok: true; rows: Doctor[]; total: number }
  | { ok: false; error: string }

const emptyFields: DoctorFields = { first_name: '', last_name: '', specialization: '' }
const pageSize = 10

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

export default function DoctorsPage() {
  const { client, mode } = useApiMode()
  const [rows, setRows] = useState<Doctor[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loadedFor, setLoadedFor] = useState<{ client: typeof client; page: number; refreshKey: number } | null>(null)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Doctor | null>(null)
  const [fields, setFields] = useState<DoctorFields>(emptyFields)
  const [fieldError, setFieldError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Doctor | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const isCurrent = loadedFor?.client === client && loadedFor.page === page && loadedFor.refreshKey === refreshKey
  const loading = !isCurrent

  const loadDoctors = useCallback(async (signal: AbortSignal): Promise<DoctorLoadResult> => {
    try {
      const response = await doctorsApi(client).list({ query: { page: page + 1, limit: pageSize }, signal })
      return { ok: true, rows: response.data, total: response.pagination.totalRecords }
    } catch (error) {
      return { ok: false, error: errorMessage(error) }
    }
  }, [client, page])

  useEffect(() => {
    const controller = new AbortController()
    void loadDoctors(controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (result.ok) {
        setRows(result.rows)
        setTotal(result.total)
        setLoadError('')
      } else {
        setRows([])
        setTotal(0)
        setLoadError(result.error)
      }
      setLoadedFor({ client, page, refreshKey })
    })
    return () => controller.abort()
  }, [client, loadDoctors, page, refreshKey])

  const visibleRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    if (!term) return rows
    return rows.filter((doctor) =>
      `${doctor.id} ${doctor.first_name} ${doctor.last_name} ${doctor.specialization}`.toLocaleLowerCase().includes(term),
    )
  }, [rows, search])

  const beginCreate = () => {
    setEditing(null)
    setFields(emptyFields)
    setFieldError('')
    setEditorOpen(true)
  }

  const beginEdit = (doctor: Doctor) => {
    setEditing(doctor)
    setFields({ first_name: doctor.first_name, last_name: doctor.last_name, specialization: doctor.specialization })
    setFieldError('')
    setEditorOpen(true)
  }

  const changeField = (field: keyof DoctorFields, value: string) => {
    setFields((current) => ({ ...current, [field]: value }))
    setFieldError('')
  }

  const saveDoctor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalized = {
      first_name: fields.first_name.trim(),
      last_name: fields.last_name.trim(),
      specialization: fields.specialization.trim(),
    }
    if (!normalized.first_name || !normalized.last_name || !normalized.specialization) {
      setFieldError('Enter a first name, last name and specialization.')
      return
    }
    setSaving(true)
    try {
      if (editing) await doctorsApi(client).update(editing.id, normalized)
      else await doctorsApi(client).create(normalized)
      setEditorOpen(false)
      setNotice({ severity: 'success', message: editing ? 'Doctor updated successfully.' : 'Doctor created successfully.' })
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
      await doctorsApi(client).remove(deleteTarget.id)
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

  return <Stack spacing={2.5} className="doctors-page">
    <Box className="doctors-heading">
      <Box><Typography variant="h5" sx={{ fontWeight: 700, color: '#18334a' }}>Doctor management</Typography>
        <Typography color="text.secondary">Manage your clinic’s doctors and specializations.</Typography></Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button startIcon={<RefreshRoundedIcon />} onClick={() => setRefreshKey((key) => key + 1)} disabled={loading} variant="outlined">Refresh</Button>
        {writable && <Button startIcon={<AddRoundedIcon />} onClick={beginCreate} variant="contained" className="doctor-add-button">Add doctor</Button>}
      </Stack>
    </Box>

    <Paper className="doctors-panel" elevation={0}>
      <Box className="doctors-toolbar">
        <Box><Typography variant="h6" sx={{ fontWeight: 700 }}>Doctors</Typography>
          <Typography variant="body2" color="text.secondary">{mode === 'portfolio' ? 'Portfolio data · read only' : 'Demo data · editing enabled'}</Typography></Box>
        <TextField size="small" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this page" aria-label="Search doctors on this page" className="doctor-search"
          slotProps={{ input: { startAdornment: <SearchRoundedIcon fontSize="small" sx={{ color: '#91a0ac', mr: 1 }} /> } }} />
      </Box>

      {loading ? <Box className="doctor-state"><CircularProgress size={28} /><Typography color="text.secondary">Loading doctors…</Typography></Box>
        : loadError ? <Box className="doctor-state"><Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setRefreshKey((key) => key + 1)}>Retry</Button>}>Could not load doctors. {loadError}</Alert></Box>
          : rows.length === 0 ? <Box className="doctor-state"><MedicalServicesRoundedIcon color="disabled" /><Typography color="text.secondary">No doctors found.</Typography>{writable && <Button onClick={beginCreate} startIcon={<AddRoundedIcon />}>Add the first doctor</Button>}</Box>
            : visibleRows.length === 0 ? <Box className="doctor-state"><SearchRoundedIcon color="disabled" /><Typography color="text.secondary">No doctors on this page match “{search}”.</Typography></Box>
              : <TableContainer><Table aria-label="Doctors">
                <TableHead><TableRow><TableCell>ID</TableCell><TableCell>Doctor</TableCell><TableCell>Specialization</TableCell>{writable && <TableCell align="right">Actions</TableCell>}</TableRow></TableHead>
                <TableBody>{visibleRows.map((doctor) => <TableRow key={doctor.id} hover>
                  <TableCell>#{doctor.id}</TableCell>
                  <TableCell><Typography sx={{ fontWeight: 600, color: '#304a5f' }}>{doctor.first_name} {doctor.last_name}</Typography></TableCell>
                  <TableCell>{doctor.specialization}</TableCell>
                  {writable && <TableCell align="right" className="doctor-actions">
                    <IconButton aria-label={`Edit ${doctor.first_name} ${doctor.last_name}`} onClick={() => beginEdit(doctor)} size="small"><EditOutlinedIcon fontSize="small" /></IconButton>
                    <IconButton aria-label={`Delete ${doctor.first_name} ${doctor.last_name}`} onClick={() => setDeleteTarget(doctor)} size="small" color="error"><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
                  </TableCell>}
                </TableRow>)}</TableBody>
              </Table></TableContainer>}
      {!loading && !loadError && total > 0 && <TablePagination component="div" count={total} page={page} onPageChange={(_, next) => setPage(next)} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]} labelRowsPerPage="Doctors per page" />}
    </Paper>

    <Dialog open={editorOpen} onClose={() => !saving && setEditorOpen(false)} fullWidth maxWidth="sm" aria-labelledby="doctor-editor-title">
      <Box component="form" onSubmit={saveDoctor} noValidate>
        <DialogTitle id="doctor-editor-title">{editing ? 'Edit doctor' : 'Add doctor'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {fieldError && <Alert severity="error" role="alert">{fieldError}</Alert>}
          <TextField required autoFocus label="First name" value={fields.first_name} onChange={(event) => changeField('first_name', event.target.value)} slotProps={{ htmlInput: { maxLength: 100 } }} />
          <TextField required label="Last name" value={fields.last_name} onChange={(event) => changeField('last_name', event.target.value)} slotProps={{ htmlInput: { maxLength: 100 } }} />
          <TextField required label="Specialization" value={fields.specialization} onChange={(event) => changeField('specialization', event.target.value)} slotProps={{ htmlInput: { maxLength: 150 } }} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEditorOpen(false)} disabled={saving}>Cancel</Button><Button type="submit" variant="contained" disabled={saving}>{saving ? <CircularProgress size={20} color="inherit" /> : editing ? 'Save changes' : 'Create doctor'}</Button></DialogActions>
      </Box>
    </Dialog>

    <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} aria-labelledby="doctor-delete-title">
      <DialogTitle id="doctor-delete-title">Delete doctor?</DialogTitle>
      <DialogContent><Typography>Delete <strong>{deleteTarget?.first_name} {deleteTarget?.last_name}</strong> (ID #{deleteTarget?.id})? This action cannot be undone.</Typography></DialogContent>
      <DialogActions><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button><Button color="error" variant="contained" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? <CircularProgress size={20} color="inherit" /> : 'Delete doctor'}</Button></DialogActions>
    </Dialog>
    <Snackbar open={Boolean(notice)} autoHideDuration={5000} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
      {notice ? <Alert severity={notice.severity} onClose={() => setNotice(null)} variant="filled">{notice.message}</Alert> : undefined}
    </Snackbar>
  </Stack>
}
