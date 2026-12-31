/** Visual themes for holiday banners. Keys match HolidayBanner.THEMES in app1/models.py. */
export type BannerThemeKey =
  | 'christmas' | 'newyear' | 'valentine' | 'kenya' | 'easter' | 'eid' | 'diwali' | 'halloween'
  | 'mothers' | 'fathers' | 'women' | 'blackfriday' | 'lunar' | 'mazingira' | 'celebration'

export interface BannerTheme {
  label: string
  background: string
  /** Headline colour. */
  title: string
  /** Message colour. */
  text: string
  /** Inner frame and button colour. */
  accent: string
  buttonText: string
  /** Decorations scattered at both ends (emoji, so no image files to load). */
  ornaments: string[]
  /** Script headline (Great Vibes); false = bold capitals. */
  script: boolean
  /** Thin colour bands along the top and bottom edges. */
  stripes?: string[]
}

export const BANNER_THEMES: Record<BannerThemeKey, BannerTheme> = {
  christmas: {
    label: 'Christmas', background: 'radial-gradient(ellipse at center, #b3121f 0%, #8a0d18 55%, #5c0710 100%)',
    title: '#f4d58d', text: '#fff7e6', accent: '#e6c36a', buttonText: '#5c0710',
    ornaments: ['🎄', '🎁', '❄️', '⭐', '🔔', '❄️'], script: true,
  },
  newyear: {
    label: 'New Year', background: 'linear-gradient(135deg, #0b1d3a 0%, #17386b 55%, #0b1d3a 100%)',
    title: '#f2d27a', text: '#e8eefc', accent: '#f2d27a', buttonText: '#0b1d3a',
    ornaments: ['🎆', '✨', '🥂', '🎉', '🎇', '✨'], script: true,
  },
  valentine: {
    label: 'Valentine', background: 'linear-gradient(135deg, #ff5d8f 0%, #e0245e 50%, #a4133c 100%)',
    title: '#ffffff', text: '#ffe5ec', accent: '#ffd6e0', buttonText: '#a4133c',
    ornaments: ['❤️', '🌹', '💕', '💝', '💐', '💗'], script: true,
  },
  kenya: {
    label: 'Kenya national', background: 'linear-gradient(135deg, #0d6b34 0%, #07471f 60%, #05331a 100%)',
    title: '#ffffff', text: '#e6f4ea', accent: '#e8333c', buttonText: '#ffffff',
    ornaments: ['🎉', '⭐', '🦁', '🌿', '🎊', '⭐'], script: true,
    stripes: ['#111111', '#ffffff', '#bb1e26', '#ffffff', '#0d6b34'],
  },
  easter: {
    label: 'Easter', background: 'linear-gradient(135deg, #fdf2c4 0%, #f9d5e5 50%, #cdeac0 100%)',
    title: '#7b3f99', text: '#4a2c5a', accent: '#b07cc6', buttonText: '#ffffff',
    ornaments: ['🐣', '🌷', '🥚', '🐰', '🌼', '🌷'], script: true,
  },
  eid: {
    label: 'Eid / Ramadan', background: 'radial-gradient(ellipse at center, #127066 0%, #0a4a43 60%, #063530 100%)',
    title: '#e9c46a', text: '#e7f5f2', accent: '#e9c46a', buttonText: '#063530',
    ornaments: ['🌙', '⭐', '🕌', '✨', '🏮', '⭐'], script: true,
  },
  diwali: {
    label: 'Diwali', background: 'linear-gradient(135deg, #4a0e4e 0%, #81185b 50%, #c2410c 100%)',
    title: '#ffd166', text: '#fff1dc', accent: '#ffd166', buttonText: '#4a0e4e',
    ornaments: ['🪔', '✨', '🎆', '🌼', '🪔', '✨'], script: true,
  },
  halloween: {
    label: 'Halloween', background: 'linear-gradient(135deg, #1a1027 0%, #2d1b3d 60%, #6b2d0f 100%)',
    title: '#ff9a3c', text: '#f3e8ff', accent: '#ff9a3c', buttonText: '#1a1027',
    ornaments: ['🎃', '🦇', '🕸️', '👻', '🍬', '🦇'], script: false,
  },
  mothers: {
    label: "Mother's Day", background: 'linear-gradient(135deg, #fde2e4 0%, #fad2e1 50%, #e2ece9 100%)',
    title: '#b23a63', text: '#5b2333', accent: '#d47a98', buttonText: '#ffffff',
    ornaments: ['🌸', '💐', '💗', '🌷', '🎀', '🌸'], script: true,
  },
  fathers: {
    label: "Father's Day", background: 'linear-gradient(135deg, #1d3557 0%, #274c77 60%, #1d3557 100%)',
    title: '#a8dadc', text: '#eef6fb', accent: '#a8dadc', buttonText: '#1d3557',
    ornaments: ['👔', '🎩', '💙', '⌚', '🎁', '💙'], script: true,
  },
  women: {
    label: "Women's Day", background: 'linear-gradient(135deg, #5a189a 0%, #7b2cbf 50%, #9d4edd 100%)',
    title: '#ffd6ff', text: '#f6ecff', accent: '#ffd6ff', buttonText: '#5a189a',
    ornaments: ['💜', '🌸', '✨', '💐', '👑', '💜'], script: true,
  },
  blackfriday: {
    label: 'Black Friday', background: 'linear-gradient(135deg, #0a0a0a 0%, #242424 50%, #0a0a0a 100%)',
    title: '#f5c518', text: '#f2f2f2', accent: '#f5c518', buttonText: '#0a0a0a',
    ornaments: ['🛍️', '💥', '🏷️', '✨', '🛍️', '💥'], script: false,
  },
  lunar: {
    label: 'Lunar New Year', background: 'radial-gradient(ellipse at center, #c1121f 0%, #9b0d18 55%, #780000 100%)',
    title: '#ffd166', text: '#fff0d6', accent: '#ffd166', buttonText: '#780000',
    ornaments: ['🏮', '🧧', '🐉', '🎆', '✨', '🏮'], script: true,
  },
  mazingira: {
    label: 'Mazingira / nature', background: 'linear-gradient(135deg, #2d6a4f 0%, #1b4332 60%, #133024 100%)',
    title: '#d8f3dc', text: '#ecf8ef', accent: '#95d5b2', buttonText: '#133024',
    ornaments: ['🌿', '🌳', '🍃', '🌍', '🌱', '🍃'], script: true,
  },
  celebration: {
    label: 'Celebration', background: 'linear-gradient(135deg, #4a1d4f 0%, #7a3277 55%, #4a1d4f 100%)',
    title: '#ffe08a', text: '#fbeefa', accent: '#ffe08a', buttonText: '#4a1d4f',
    ornaments: ['🎉', '✨', '🎊', '💫', '🎉', '✨'], script: true,
  },
}

export const BANNER_THEME_KEYS = Object.keys(BANNER_THEMES) as BannerThemeKey[]
export const themeFor = (key: string): BannerTheme => BANNER_THEMES[key as BannerThemeKey] ?? BANNER_THEMES.celebration
