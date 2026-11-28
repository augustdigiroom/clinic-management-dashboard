import { Box, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material'
import MedicalServicesRoundedIcon from '@mui/icons-material/MedicalServicesRounded'

export interface StartupLoadingScreenProps {
  progress: number
  activity: string
  completedSteps: string[]
  waiting: boolean
  error?: string
  onRetry: () => void
  onFinished: () => void
}

export default function StartupLoadingScreen({
  progress, activity, completedSteps, waiting, error, onRetry, onFinished,
}: StartupLoadingScreenProps) {
  const success = progress === 100 && !error
  return <Box
    role="dialog"
    aria-modal="true"
    aria-labelledby="startup-title"
    onAnimationEnd={success ? onFinished : undefined}
    sx={{
      position: 'fixed', inset: 0, zIndex: 2000, display: 'grid', placeItems: 'center',
      p: 2, bgcolor: 'rgba(13, 35, 51, 0.72)', backdropFilter: 'blur(5px)',
      ...(success ? { animation: 'startup-close 650ms ease forwards' } : {}),
      '@keyframes startup-close': { to: { opacity: 0, visibility: 'hidden' } },
    }}
  >
    <Paper elevation={8} sx={{ width: 'min(100%, 480px)', p: { xs: 3, sm: 4 }, borderRadius: 4 }}>
      <Stack spacing={2.5}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box sx={{ display: 'grid', placeItems: 'center', width: 48, height: 48, borderRadius: 3, bgcolor: '#e7f7f4', color: '#087f7d' }}>
            <MedicalServicesRoundedIcon fontSize="large" />
          </Box>
          <Box>
            <Typography id="startup-title" variant="h6" sx={{ color: '#18334a', fontWeight: 750 }}>Carewell Clinic</Typography>
            <Typography variant="caption" sx={{ color: '#81909d', letterSpacing: 1 }}>CLINIC MANAGEMENT</Typography>
          </Box>
        </Stack>

        <Box>
          <Typography variant="body1" sx={{ fontWeight: 650, color: '#304a5f', mb: 1.25 }} aria-live="polite">
            {error ? 'Startup could not be completed' : success ? 'Application successfully initialized' : activity}
          </Typography>
          <LinearProgress variant={waiting && !error && !success ? 'indeterminate' : 'determinate'} value={progress} sx={{ height: 8, borderRadius: 8, bgcolor: '#e8eff2', '& .MuiLinearProgress-bar': { bgcolor: '#0b9186', borderRadius: 8 } }} />
          <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.8 }}>
            <Typography variant="caption" color="text.secondary">{error ? 'Waiting for retry' : success ? 'Ready' : 'Startup progress'}</Typography>
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#087f7d' }}>{progress}%</Typography>
          </Stack>
        </Box>

        {error
          ? <Stack spacing={1.5}>
            <Typography variant="body2" role="alert" sx={{ color: '#9b3f38' }}>{error}</Typography>
            <Button variant="contained" onClick={onRetry} sx={{ alignSelf: 'flex-start', bgcolor: '#087f7d', textTransform: 'none' }}>Retry loading</Button>
          </Stack>
          : <Stack spacing={0.75} aria-label="Completed startup steps">
            {completedSteps.map((step) => <Typography key={step} variant="caption" sx={{ color: '#597183' }}>✓ {step}</Typography>)}
          </Stack>}
      </Stack>
    </Paper>
  </Box>
}
