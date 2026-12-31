import { useState, useEffect, useCallback } from 'react'
import { Heart, HeartOff } from 'lucide-react'
import api from '@/lib/axios'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useGoToLogin } from '@/lib/loginRedirect'
import { useLanguage } from '@/contexts/LanguageContext'
import type { Wishlist } from '@/lib/types'

export function useWishlist() {
  const { isAuthenticated } = useAuth()
  const toast = useToast()
  const goToLogin = useGoToLogin()
  const { t } = useLanguage()
  const [wishlist, setWishlist] = useState<Wishlist>({ products: [], handbags: [], clothes: [] })

  const fetch = useCallback(() => {
    if (!isAuthenticated) return
    api.get('/wishlist/').then(r => setWishlist(r.data)).catch(() => {
      toast.error(t('wish.loadFailed'))
    })
  }, [isAuthenticated]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fetch() }, [fetch])

  const isInWishlist = (type: 'products' | 'handbags' | 'clothes', id: number) =>
    wishlist[type].some(i => i.id === id)

  const toggle = async (type: 'products' | 'handbags' | 'clothes', id: number) => {
    if (!isAuthenticated) { goToLogin(); return }
    const inWishlist = isInWishlist(type, id)
    const name = wishlist[type].find(i => i.id === id)?.name
    try {
      if (inWishlist) {
        await api.delete(`/wishlist/${type}/${id}/`)
      } else {
        await api.post(`/wishlist/${type}/${id}/`)
      }
      await fetch()
      // Undo instead of "Are you sure?": put it back (or take it out) with one tap.
      toast.show({
        title: inWishlist ? 'Removed from wishlist' : 'Added to wishlist',
        description: inWishlist ? name : 'We\u2019ll tell you if it\u2019s running out or comes back in stock.',
        icon: inWishlist ? HeartOff : Heart,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              if (inWishlist) await api.post(`/wishlist/${type}/${id}/`)
              else await api.delete(`/wishlist/${type}/${id}/`)
              fetch()
            } catch { toast.error("Couldn't undo. Please try again.") }
          },
        },
      })
    } catch {
      toast.error(inWishlist ? t('wish.removeFailed') : t('wish.addFailed'))
    }
  }

  return { wishlist, isInWishlist, toggle }
}
