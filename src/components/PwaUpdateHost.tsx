import { useRegisterSW } from 'virtual:pwa-register/react'
import { UpdateBanner } from '@/components/UpdateBanner'

export interface PwaUpdateHostProps {
  suppressed?: boolean
}

export function PwaUpdateHost({ suppressed = false }: PwaUpdateHostProps) {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  return (
    <UpdateBanner
      visible={needRefresh}
      suppressed={suppressed}
      onRestart={() => void updateServiceWorker(true)}
      onDismiss={() => setNeedRefresh(false)}
    />
  )
}
