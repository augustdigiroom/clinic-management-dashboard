import type { ApiClient, ApiRequestOptions } from './client'
import { appointmentsApi } from './appointments.api'
import { doctorsApi } from './doctors.api'
import { patientsApi } from './patients.api'
import type { Appointment, Doctor, PaginatedApiResponse, Patient } from './models'

export type SchedulingResource = 'appointments' | 'patients' | 'doctors'
export type SchedulingResourceStatus = 'idle' | 'loading' | 'partial' | 'complete' | 'error'

export interface SchedulingProgress {
  status: SchedulingResourceStatus
  loadedPages: number
  totalPages: number | null
  error: string | null
}

export interface SchedulingLookups {
  patients: Patient[]
  doctors: Doctor[]
  patientNames: Map<number, string>
  doctorNames: Map<number, string>
}

type PageResponse<T> = PaginatedApiResponse<T>
type PendingPage<T> = {
  controller: AbortController
  promise: Promise<PageResponse<T>>
  subscribers: number
}
type PageCache<T> = {
  pages: Map<number, PageResponse<T>>
  pending: Map<number, PendingPage<T>>
  totalPages: number | null
  error: string | null
}

function createPageCache<T>(): PageCache<T> {
  return { pages: new Map(), pending: new Map(), totalPages: null, error: null }
}

function abortError(): DOMException {
  return new DOMException('The scheduling data request was aborted.', 'AbortError')
}

function subscribeToPage<T>(entry: PendingPage<T>, signal?: AbortSignal): Promise<PageResponse<T>> {
  if (signal?.aborted) return Promise.reject(abortError())
  entry.subscribers += 1
  return new Promise<PageResponse<T>>((resolve, reject) => {
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', onAbort)
      entry.subscribers -= 1
      if (entry.subscribers === 0 && !entry.controller.signal.aborted) entry.controller.abort()
    }
    const onAbort = () => {
      finish()
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    entry.promise.then((value) => {
      if (signal?.aborted) {
        onAbort()
        return
      }
      finish()
      resolve(value)
    }, (error: unknown) => {
      finish()
      reject(error)
    })
  })
}

class ModeSchedulingCache {
  private readonly appointmentPages = createPageCache<Appointment>()
  private readonly patientPages = createPageCache<Patient>()
  private readonly doctorPages = createPageCache<Doctor>()
  private readonly patientNames = new Map<number, string>()
  private readonly doctorNames = new Map<number, string>()
  private readonly client: ApiClient

  constructor(client: ApiClient) {
    this.client = client
  }

  private fetchPage<T>(
    cache: PageCache<T>,
    page: number,
    signal: AbortSignal | undefined,
    fetcher: (options: ApiRequestOptions) => Promise<PageResponse<T>>,
  ): Promise<PageResponse<T>> {
    if (signal?.aborted) return Promise.reject(abortError())
    const cached = cache.pages.get(page)
    if (cached) return Promise.resolve(cached)

    const existing = cache.pending.get(page)
    if (existing) return subscribeToPage(existing, signal)

    const controller = new AbortController()
    const pending: PendingPage<T> = {
      controller,
      subscribers: 0,
      promise: fetcher({ query: { page, limit: 10 }, signal: controller.signal }).then((response) => {
        if (controller.signal.aborted) throw abortError()
        cache.pages.set(page, response)
        cache.totalPages = response.pagination.totalPages
        cache.error = null
        return response
      }).catch((error: unknown) => {
        if (!(error instanceof Error && error.name === 'AbortError') && !controller.signal.aborted) {
          cache.error = error instanceof Error ? error.message : 'Unable to load records.'
        }
        throw error
      }).finally(() => {
        if (cache.pending.get(page) === pending) cache.pending.delete(page)
      }),
    }
    cache.pending.set(page, pending)
    return subscribeToPage(pending, signal)
  }

  loadAppointmentPage(page: number, signal?: AbortSignal): Promise<PageResponse<Appointment>> {
    return this.fetchPage(this.appointmentPages, page, signal, (options) => appointmentsApi(this.client).list(options))
  }

  loadPatientPage(page: number, signal?: AbortSignal): Promise<PageResponse<Patient>> {
    return this.fetchPage(this.patientPages, page, signal, (options) => patientsApi(this.client).list(options)).then((response) => {
      response.data.forEach((patient) => this.patientNames.set(patient.id, `${patient.first_name} ${patient.last_name}`))
      return response
    })
  }

  loadDoctorPage(page: number, signal?: AbortSignal): Promise<PageResponse<Doctor>> {
    return this.fetchPage(this.doctorPages, page, signal, (options) => doctorsApi(this.client).list(options)).then((response) => {
      response.data.forEach((doctor) => this.doctorNames.set(doctor.id, `${doctor.first_name} ${doctor.last_name}`))
      return response
    })
  }

  private async loadAll<T>(
    cache: PageCache<T>,
    signal: AbortSignal | undefined,
    loadPage: (page: number, signal?: AbortSignal) => Promise<PageResponse<T>>,
    onProgress?: (rows: T[], loadedPages: number, totalPages: number) => void,
  ): Promise<T[]> {
    const first = await loadPage(1, signal)
    const rows = [...first.data]
    onProgress?.([...rows], 1, first.pagination.totalPages)
    for (let page = 2; page <= first.pagination.totalPages; page += 1) {
      const response = await loadPage(page, signal)
      rows.push(...response.data)
      onProgress?.([...rows], page, first.pagination.totalPages)
    }
    cache.totalPages = first.pagination.totalPages
    return rows
  }

  loadAllAppointments(signal?: AbortSignal, onProgress?: (rows: Appointment[], loadedPages: number, totalPages: number) => void): Promise<Appointment[]> {
    return this.loadAll(this.appointmentPages, signal, (page, requestSignal) => this.loadAppointmentPage(page, requestSignal), onProgress)
  }

  loadAllPatients(signal?: AbortSignal): Promise<Patient[]> {
    return this.loadAll(this.patientPages, signal, (page, requestSignal) => this.loadPatientPage(page, requestSignal))
  }

  loadAllDoctors(signal?: AbortSignal): Promise<Doctor[]> {
    return this.loadAll(this.doctorPages, signal, (page, requestSignal) => this.loadDoctorPage(page, requestSignal))
  }

  invalidate(resource: SchedulingResource): void {
    const cache = resource === 'appointments'
      ? this.appointmentPages
      : resource === 'patients' ? this.patientPages : this.doctorPages
    for (const pending of cache.pending.values()) pending.controller.abort()
    cache.pending.clear()
    cache.pages.clear()
    cache.totalPages = null
    cache.error = null
    if (resource === 'patients') this.patientNames.clear()
    if (resource === 'doctors') this.doctorNames.clear()
  }

  async loadLookups(signal?: AbortSignal): Promise<SchedulingLookups> {
    const [patients, doctors] = await Promise.all([this.loadAllPatients(signal), this.loadAllDoctors(signal)])
    return {
      patients,
      doctors,
      patientNames: this.patientNames,
      doctorNames: this.doctorNames,
    }
  }

  getProgress(resource: SchedulingResource): SchedulingProgress {
    const cache = resource === 'appointments'
      ? this.appointmentPages
      : resource === 'patients' ? this.patientPages : this.doctorPages
    const loadedPages = cache.pages.size
    const totalPages = cache.totalPages
    const loading = cache.pending.size > 0
    const status: SchedulingResourceStatus = loading
      ? 'loading'
      : cache.error ? 'error'
        : totalPages !== null && loadedPages >= totalPages ? 'complete'
          : loadedPages > 0 ? 'partial' : 'idle'
    return { status, loadedPages, totalPages, error: cache.error }
  }
}

const cachesByMode = new Map<ApiClient['mode'], ModeSchedulingCache>()

export function appointmentSchedulingData(client: ApiClient): ModeSchedulingCache {
  const existing = cachesByMode.get(client.mode)
  if (existing) return existing
  const cache = new ModeSchedulingCache(client)
  cachesByMode.set(client.mode, cache)
  return cache
}
