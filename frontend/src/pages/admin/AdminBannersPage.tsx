import AnnouncementEditor from '@/components/admin/AnnouncementEditor'
import HolidayBannerManager from '@/components/admin/HolidayBannerManager'

/** The site's banners: the one-line announcement bar above the header, and the holiday banner above the home-page hero. */
export default function AdminBannersPage() {
  return (
    <div>
      <AnnouncementEditor />
      <div className="pt-8 mt-8 border-t border-border">
        <HolidayBannerManager />
      </div>
    </div>
  )
}
