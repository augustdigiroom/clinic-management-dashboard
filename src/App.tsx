import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import {
  AppBar, Avatar, Box, Button, Chip, CircularProgress, Container, Drawer,
  FormControl, IconButton, MenuItem, Paper, Select, Snackbar, Stack, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, Toolbar, Typography,
} from '@mui/material'
import type { SelectChangeEvent } from '@mui/material'
import type { ApiClient } from './api/client'
import MenuRoundedIcon from '@mui/icons-material/MenuRounded'
import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded'
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded'
import MedicalServicesRoundedIcon from '@mui/icons-material/MedicalServicesRounded'
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded'
import PeopleAltRoundedIcon from '@mui/icons-material/PeopleAltRounded'
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import { useApiMode } from './api/useApiMode'
import { doctorsApi } from './api/doctors.api'
import { patientsApi } from './api/patients.api'
import { appointmentsApi } from './api/appointments.api'
import DoctorsPage from './DoctorsPage'
import PatientsPage from './PatientsPage'
import AppointmentsPage from './AppointmentsPage'
import type { Appointment, Doctor, PaginatedApiResponse, Patient } from './api/models'
import StartupLoadingScreen from './StartupLoadingScreen'
import './App.css'

const drawerWidth = 256
const emptyPatients: Patient[] = []
const emptyDoctors: Doctor[] = []
const navigation = [
  { label: 'Dashboard', path: '/', icon: DashboardRoundedIcon },
  { label: 'Patients', path: '/patients', icon: GroupsRoundedIcon },
  { label: 'Doctors', path: '/doctors', icon: MedicalServicesRoundedIcon },
  { label: 'Appointments', path: '/appointments', icon: CalendarMonthRoundedIcon },
]

function pageTitle(path: string) {
  return navigation.find((item) => item.path === path)?.label ?? 'Dashboard'
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(date)
}

type DashboardData = {
  client: ApiClient
  counts: { doctors: number; patients: number; appointments: number }
  recent: Appointment[]
  patients: Patient[]
  doctors: Doctor[]
}

type StartupCache = {
  doctorPage?: PaginatedApiResponse<Doctor>
  patientPage?: PaginatedApiResponse<Patient>
  appointmentPage?: PaginatedApiResponse<Appointment>
  doctors: Doctor[]
  patients: Patient[]
  nextDoctorPage: number
  nextPatientPage: number
}

class StartupLoadError extends Error {
  readonly resource: string

  constructor(resource: string, message: string) {
    super(message)
    this.name = 'StartupLoadError'
    this.resource = resource
  }
}

function createStartupCache(): StartupCache {
  return { doctors: [], patients: [], nextDoctorPage: 2, nextPatientPage: 2 }
}

async function loadStartupDashboard(
  client: ApiClient,
  signal: AbortSignal,
  cache: StartupCache,
  reportProgress: (progress: number, activity: string, completed: string[]) => void,
): Promise<DashboardData> {
  const connectedServices = new Set<string>()
  const reportConnected = (name: string) => {
    if (signal.aborted) return
    connectedServices.add(name)
    reportProgress(25, 'Connecting to clinic API services', [
      'Initializing application',
      ...[...connectedServices].map((service) => `${service} service connected`),
    ])
  }
  const doctorRequest = cache.doctorPage
    ? Promise.resolve(cache.doctorPage)
    : doctorsApi(client).list({ query: { page: 1, limit: 10 }, signal }).then((result) => {
      cache.doctorPage = result
      cache.doctors = [...result.data]
      reportConnected('Doctors')
      return result
    }).catch((error: unknown) => { throw new StartupLoadError('Doctors', errorMessageForStartup(error)) })
  const patientRequest = cache.patientPage
    ? Promise.resolve(cache.patientPage)
    : patientsApi(client).list({ query: { page: 1, limit: 10 }, signal }).then((result) => {
      cache.patientPage = result
      cache.patients = [...result.data]
      reportConnected('Patients')
      return result
    }).catch((error: unknown) => { throw new StartupLoadError('Patients', errorMessageForStartup(error)) })
  const appointmentRequest = cache.appointmentPage
    ? Promise.resolve(cache.appointmentPage)
    : appointmentsApi(client).list({ query: { page: 1, limit: 10 }, signal }).then((result) => {
      cache.appointmentPage = result
      reportConnected('Appointments')
      return result
    }).catch((error: unknown) => { throw new StartupLoadError('Appointments', errorMessageForStartup(error)) })

  const [doctorPage, patientPage, appointmentPage] = await Promise.all([doctorRequest, patientRequest, appointmentRequest])
  if (signal.aborted) throw new DOMException('Startup request aborted.', 'AbortError')
  reportProgress(50, 'Retrieving clinic records', [
    'Initializing application', 'Connecting to clinic API services',
    'Doctors, patients and appointments retrieved',
  ])

  const recent = [...appointmentPage.data].sort((a, b) =>
    new Date(b.appointment_date).getTime() - new Date(a.appointment_date).getTime(),
  ).slice(0, 5)
  const patientIds = new Set(recent.map((appointment) => appointment.patient_id))
  const doctorIds = new Set(recent.flatMap((appointment) => appointment.doctor_id === null ? [] : [appointment.doctor_id]))

  try {
    while (cache.nextPatientPage <= patientPage.pagination.totalPages &&
      ![...patientIds].every((id) => cache.patients.some((patient) => patient.id === id))) {
      const result = await patientsApi(client).list({ query: { page: cache.nextPatientPage, limit: patientPage.pagination.limit }, signal })
      cache.patients.push(...result.data)
      cache.nextPatientPage += 1
    }
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    throw new StartupLoadError('Patients', errorMessageForStartup(error))
  }
  try {
    while (cache.nextDoctorPage <= doctorPage.pagination.totalPages &&
      ![...doctorIds].every((id) => cache.doctors.some((doctor) => doctor.id === id))) {
      const result = await doctorsApi(client).list({ query: { page: cache.nextDoctorPage, limit: doctorPage.pagination.limit }, signal })
      cache.doctors.push(...result.data)
      cache.nextDoctorPage += 1
    }
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    throw new StartupLoadError('Doctors', errorMessageForStartup(error))
  }
  if (signal.aborted) throw new DOMException('Startup request aborted.', 'AbortError')
  reportProgress(75, 'Loading remaining dashboard information', [
    'Initializing application', 'Connecting to clinic API services', 'Clinic records retrieved', 'Recent appointment names resolved',
  ])
  reportProgress(90, 'Preparing dashboard interface', [
    'Initializing application', 'Connecting to clinic API services', 'Clinic records retrieved', 'Recent appointment names resolved', 'Dashboard interface prepared',
  ])
  return {
    client,
    counts: {
      doctors: doctorPage.pagination.totalRecords,
      patients: patientPage.pagination.totalRecords,
      appointments: appointmentPage.pagination.totalRecords,
    },
    recent,
    patients: cache.patients,
    doctors: cache.doctors,
  }
}

function errorMessageForStartup(error: unknown): string {
  return error instanceof Error ? error.message : 'The clinic API request failed.'
}

function Dashboard({ initialData }: { initialData: DashboardData | null }) {
  const { client, mode } = useApiMode()
  const [refreshKey, setRefreshKey] = useState(0)
  const [dashboardResult, setDashboardResult] = useState<{
    client: ApiClient
    refreshKey: number
    counts: { doctors: number; patients: number; appointments: number }
    recent: Appointment[]
    patients: Patient[]
    doctors: Doctor[]
    error?: string
  } | null>(() => initialData ? { ...initialData, refreshKey: 0 } : null)
  const skipInitialLoad = useRef(Boolean(initialData))
  const resultIsCurrent = dashboardResult?.client === client && dashboardResult.refreshKey === refreshKey
  const loading = !resultIsCurrent
  const counts = resultIsCurrent ? dashboardResult.counts : { doctors: 0, patients: 0, appointments: 0 }
  const recent = resultIsCurrent ? dashboardResult.recent : []
  const patients = resultIsCurrent ? dashboardResult.patients : emptyPatients
  const doctors = resultIsCurrent ? dashboardResult.doctors : emptyDoctors
  const error = resultIsCurrent ? dashboardResult.error ?? '' : ''
  const patientsById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient] as const)), [patients])
  const doctorsById = useMemo(() => new Map(doctors.map((doctor) => [doctor.id, doctor] as const)), [doctors])

  const loadDashboard = useCallback(async (signal: AbortSignal) => {
    try {
      const [doctorResult, patientResult, appointmentResult] = await Promise.all([
        doctorsApi(client).list({ query: { page: 1, limit: 10 }, signal }),
        patientsApi(client).list({ query: { page: 1, limit: 10 }, signal }),
        appointmentsApi(client).list({ query: { page: 1, limit: 10 }, signal }),
      ])
      if (signal.aborted) return null
      const recent = [...appointmentResult.data].sort((a, b) =>
        new Date(b.appointment_date).getTime() - new Date(a.appointment_date).getTime(),
      ).slice(0, 5)

      const patientIds = new Set(recent.map((appointment) => appointment.patient_id))
      const doctorIds = new Set(recent.flatMap((appointment) => appointment.doctor_id === null ? [] : [appointment.doctor_id]))

      const loadReferencedPatients = async () => {
        const records = [...patientResult.data]
        for (let page = 2; page <= patientResult.pagination.totalPages; page += 1) {
          if ([...patientIds].every((id) => records.some((patient) => patient.id === id))) break
          const response = await patientsApi(client).list({ query: { page, limit: patientResult.pagination.limit }, signal })
          records.push(...response.data)
        }
        return records
      }

      const loadReferencedDoctors = async () => {
        const records = [...doctorResult.data]
        for (let page = 2; page <= doctorResult.pagination.totalPages; page += 1) {
          if ([...doctorIds].every((id) => records.some((doctor) => doctor.id === id))) break
          const response = await doctorsApi(client).list({ query: { page, limit: doctorResult.pagination.limit }, signal })
          records.push(...response.data)
        }
        return records
      }

      const [patients, doctors] = await Promise.all([loadReferencedPatients(), loadReferencedDoctors()])
      if (signal.aborted) return null
      return {
        client,
        refreshKey,
        counts: {
          doctors: doctorResult.pagination.totalRecords,
          patients: patientResult.pagination.totalRecords,
          appointments: appointmentResult.pagination.totalRecords,
        },
        recent,
        patients,
        doctors,
      }
    } catch (loadError) {
      if (signal.aborted) return null
      return {
        client,
        refreshKey,
        counts: { doctors: 0, patients: 0, appointments: 0 },
        recent: [],
        patients: [],
        doctors: [],
        error: loadError instanceof Error ? loadError.message : 'Unable to load dashboard data.',
      }
    }
  }, [client, refreshKey])

  useEffect(() => {
    if (skipInitialLoad.current && initialData?.client === client && refreshKey === 0) {
      skipInitialLoad.current = false
      return
    }
    const controller = new AbortController()
    void loadDashboard(controller.signal).then((result) => {
      if (result && !controller.signal.aborted) setDashboardResult(result)
    })
    return () => controller.abort()
  }, [client, initialData, loadDashboard, refreshKey])

  const cards = [
    { label: 'Total doctors', value: counts.doctors, icon: MedicalServicesRoundedIcon, accent: 'blue' },
    { label: 'Total patients', value: counts.patients, icon: PeopleAltRoundedIcon, accent: 'teal' },
    { label: 'Total appointments', value: counts.appointments, icon: EventAvailableRoundedIcon, accent: 'violet' },
  ]

  return <Stack spacing={3}>
    <Box className="welcome-row">
      <Box><Typography variant="h5" sx={{ fontWeight: 700 }}>Good day</Typography><Typography color="text.secondary">Here’s what’s happening at your clinic.</Typography></Box>
      <Button startIcon={<RefreshRoundedIcon />} onClick={() => setRefreshKey((key) => key + 1)} disabled={loading} variant="outlined">Refresh</Button>
    </Box>

    {error && <Paper className="error-banner" role="alert"><Box><Typography sx={{ fontWeight: 700 }}>Couldn’t load dashboard data</Typography><Typography variant="body2">{error}</Typography></Box><Button onClick={() => setRefreshKey((key) => key + 1)}>Try again</Button></Paper>}

    <Box className="metrics-grid">
      {cards.map((card) => {
        const Icon = card.icon
        return <Paper key={card.label} className="metric-card" elevation={0}>
          <Box className={`metric-icon ${card.accent}`}><Icon /></Box>
          <Box><Typography variant="body2" color="text.secondary">{card.label}</Typography>
            {loading ? <CircularProgress size={23} sx={{ mt: 0.6 }} /> : <Typography variant="h4" sx={{ fontWeight: 700 }} className="metric-value">{counts[card.accent === 'blue' ? 'doctors' : card.accent === 'teal' ? 'patients' : 'appointments'].toLocaleString()}</Typography>}
          </Box>
        </Paper>
      })}
    </Box>

    <Paper className="appointments-panel" elevation={0}>
      <Box className="panel-heading"><Box><Typography variant="h6" sx={{ fontWeight: 700 }}>Recent appointments</Typography><Typography variant="body2" color="text.secondary">Latest scheduled visits</Typography></Box><Chip label={mode === 'portfolio' ? 'Portfolio data' : 'Demo data'} size="small" className={mode === 'portfolio' ? 'mode-chip portfolio' : 'mode-chip demo'} /></Box>
      {loading ? <Box className="table-state"><CircularProgress size={28} /><Typography color="text.secondary">Loading appointments…</Typography></Box>
        : error ? <Box className="table-state"><Typography color="text.secondary">Appointments are unavailable until the connection is restored.</Typography></Box>
          : recent.length === 0 ? <Box className="table-state"><EventAvailableRoundedIcon color="disabled" /><Typography color="text.secondary">No appointments to show yet.</Typography></Box>
            : <TableContainer><Table aria-label="Recent appointments"><TableHead><TableRow><TableCell>Patient</TableCell><TableCell>Doctor</TableCell><TableCell>Date &amp; time</TableCell><TableCell>Reason</TableCell><TableCell>Status</TableCell></TableRow></TableHead><TableBody>{recent.map((appointment) => <TableRow key={appointment.id}>
              <TableCell><Typography sx={{ fontWeight: 600 }}>{patientsById.has(appointment.patient_id) ? `${patientsById.get(appointment.patient_id)!.first_name} ${patientsById.get(appointment.patient_id)!.last_name}` : `Unknown patient (#${appointment.patient_id})`}</Typography></TableCell><TableCell>{appointment.doctor_id === null ? 'Unassigned' : doctorsById.has(appointment.doctor_id) ? `${doctorsById.get(appointment.doctor_id)!.first_name} ${doctorsById.get(appointment.doctor_id)!.last_name}` : `Unknown doctor (#${appointment.doctor_id})`}</TableCell><TableCell>{formatDate(appointment.appointment_date)}</TableCell><TableCell className="reason-cell">{appointment.reason || '—'}</TableCell><TableCell><Chip label={appointment.status || 'Unknown'} size="small" className={`status-chip status-${appointment.status.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} /></TableCell>
            </TableRow>)}</TableBody></Table></TableContainer>}
    </Paper>
  </Stack>
}

function PlaceholderPage({ title }: { title: string }) {
  return <Paper className="placeholder-panel" elevation={0}><Box className="placeholder-icon"><CalendarMonthRoundedIcon /></Box><Typography variant="h5" sx={{ fontWeight: 700 }}>{title}</Typography><Typography color="text.secondary">This section is ready for the next phase of clinic management features.</Typography></Paper>
}

function App() {
  const { mode, setMode, client } = useApiMode()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [startupAttempt, setStartupAttempt] = useState(0)
  const [startupResult, setStartupResult] = useState<{ attempt: number; data?: DashboardData; error?: string } | null>(null)
  const [startupDismissed, setStartupDismissed] = useState(false)
  const [startupProgress, setStartupProgress] = useState({
    progress: 9,
    activity: 'Initializing application',
    completed: ['Initializing application'],
  })
  const startupCache = useRef(createStartupCache())
  const startupData = startupResult?.attempt === startupAttempt ? startupResult.data ?? null : null
  const startupError = startupResult?.attempt === startupAttempt ? startupResult.error : undefined
  const [connectionResult, setConnectionResult] = useState<{
    client: typeof client
    status: 'connected' | 'offline'
  } | null>(null)
  const connection = connectionResult?.client === client ? connectionResult.status : 'checking'
  const [notice, setNotice] = useState(false)

  useEffect(() => {
    if (startupDismissed) return
    const controller = new AbortController()
    void loadStartupDashboard(client, controller.signal, startupCache.current, (progress, activity, completed) => {
      if (!controller.signal.aborted) setStartupProgress({ progress, activity, completed })
    }).then((data) => {
      if (controller.signal.aborted) return
      setStartupProgress({
        progress: 100,
        activity: 'Application successfully initialized',
        completed: ['Initializing application', 'Connecting to clinic API services', 'Clinic records retrieved', 'Dashboard interface prepared'],
      })
      setStartupResult({ attempt: startupAttempt, data })
      setConnectionResult({ client, status: 'connected' })
    }).catch((error: unknown) => {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return
      const message = error instanceof StartupLoadError
        ? `${error.resource}: ${error.message}`
        : error instanceof Error ? error.message : 'Unable to load required clinic information.'
      setStartupResult({ attempt: startupAttempt, error: `Could not initialize the dashboard. ${message}` })
      setConnectionResult({ client, status: 'offline' })
    })
    return () => controller.abort()
  }, [client, startupAttempt, startupDismissed])

  useEffect(() => {
    if (!startupDismissed || startupData?.client === client) return
    const controller = new AbortController()
    client.get<unknown>('/api/doctors', { query: { page: 1, limit: 1 }, signal: controller.signal })
      .then(() => {
        if (!controller.signal.aborted) setConnectionResult({ client, status: 'connected' })
      })
      .catch(() => {
        if (!controller.signal.aborted) setConnectionResult({ client, status: 'offline' })
      })
    return () => controller.abort()
  }, [client, mode, startupData, startupDismissed])

  const retryStartup = () => {
    setStartupProgress({
      progress: 25,
      activity: 'Retrying failed clinic API requests',
      completed: ['Initializing application', 'Reusing successfully retrieved clinic records'],
    })
    setStartupResult(null)
    setStartupAttempt((attempt) => attempt + 1)
  }

  const handleModeChange = (event: SelectChangeEvent) => {
    setMode(event.target.value as 'portfolio' | 'demo')
    setNotice(true)
  }

  const drawer = <Box className="sidebar-content">
    <Box className="brand"><Avatar className="brand-mark"><MedicalServicesRoundedIcon /></Avatar><Box><Typography sx={{ fontWeight: 700 }} className="brand-title">Carewell</Typography><Typography variant="caption" className="brand-caption">CLINIC MANAGEMENT</Typography></Box></Box>
    <Typography className="nav-label">WORKSPACE</Typography>
    <Stack component="nav" spacing={0.5} className="nav-list">{navigation.map((item) => { const Icon = item.icon; return <NavLink key={item.path} to={item.path} end={item.path === '/'} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => setMobileOpen(false)}><Icon fontSize="small" /><span>{item.label}</span></NavLink> })}</Stack>
    <Box className="sidebar-footer"><Box className="footer-mark">CW</Box><Box><Typography variant="body2" sx={{ fontWeight: 600 }}>Carewell Clinic</Typography><Typography variant="caption" color="text.secondary">Administration</Typography></Box></Box>
  </Box>

  return <Box className="app-shell">
    <Box component="aside" className="desktop-sidebar" sx={{ width: drawerWidth }}><Box className="sidebar-inner">{drawer}</Box></Box>
    <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} className="mobile-drawer" slotProps={{ paper: { sx: { width: drawerWidth } } }}>{drawer}</Drawer>
    <Box className="main-column">
      <AppBar position="sticky" elevation={0} className="topbar"><Toolbar className="topbar-toolbar">
        <IconButton className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><MenuRoundedIcon /></IconButton>
        <Typography variant="h6" sx={{ fontWeight: 700 }} className="page-title">{pageTitle(location.pathname)}</Typography>
        <Box className="topbar-actions"><Box className={`connection-state ${connection}`}><span className="connection-dot" /><span className="connection-label">{connection === 'checking' ? 'Connecting' : connection === 'connected' ? 'API connected' : 'API unavailable'}</span></Box><FormControl size="small" className="mode-select"><Select value={mode} onChange={handleModeChange} disabled={!startupDismissed} inputProps={{ 'aria-label': 'API mode' }}><MenuItem value="portfolio">Portfolio</MenuItem><MenuItem value="demo">Demo</MenuItem></Select></FormControl><Avatar className="user-avatar">A</Avatar></Box>
      </Toolbar></AppBar>
      <Container maxWidth={false} className="page-content">{startupData && <Routes><Route path="/" element={<Dashboard initialData={startupData} />} /><Route path="/patients" element={<PatientsPage />} /><Route path="/doctors" element={<DoctorsPage />} /><Route path="/appointments" element={<AppointmentsPage />} /><Route path="*" element={<PlaceholderPage title="Page not found" />} /></Routes>}</Container>
    </Box>
    <Snackbar open={notice} autoHideDuration={2400} onClose={() => setNotice(false)} message={`Switched to ${mode === 'portfolio' ? 'Portfolio' : 'Demo'} mode`} />
    {!startupDismissed && <StartupLoadingScreen
      progress={startupProgress.progress}
      activity={startupProgress.activity}
      completedSteps={startupProgress.completed}
      waiting={!startupError && !startupData}
      error={startupError}
      onRetry={retryStartup}
      onFinished={() => setStartupDismissed(true)}
    />}
  </Box>
}

export default App
