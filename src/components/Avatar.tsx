import type { Person } from '../db/types'
import { useAvatarUrl } from '../hooks/useTreeData'
import { initials } from '../lib/graph'

const SEX_STYLES = {
  M: 'bg-male-200 text-male-500',
  F: 'bg-female-200 text-female-500',
  U: 'bg-stone-200 text-stone-500',
}

export function Avatar({ person, size = 48, className = '' }: { person: Person; size?: number; className?: string }) {
  const url = useAvatarUrl(person.id, person.photoId)
  const style = { width: size, height: size, fontSize: size * 0.36 }
  if (url) {
    return <img src={url} alt="" style={style} className={`shrink-0 rounded-full object-cover ${className}`} draggable={false} />
  }
  return (
    <div style={style} className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${SEX_STYLES[person.sex]} ${className}`}>
      {initials(person)}
    </div>
  )
}
