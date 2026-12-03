// Simple line icons, drawn on a 24px grid. They inherit the text color.
type P = { size?: number }
const base = (size = 22) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true })

export const IPhone = ({ size }: P) => (
  <svg {...base(size)}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>
)
export const IText = ({ size }: P) => (
  <svg {...base(size)}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" /></svg>
)
export const ICard = ({ size }: P) => (
  <svg {...base(size)}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6 8.5 7 8.5-7" /></svg>
)
export const IHome = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z" /></svg>
)
export const IPeople = ({ size }: P) => (
  <svg {...base(size)}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" /></svg>
)
export const IChart = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
)
export const ITeam = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 3 4 6v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6Z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
)
export const ICheck = ({ size }: P) => (
  <svg {...base(size)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
)
export const IMore = ({ size }: P) => (
  <svg {...base(size)}><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></svg>
)
export const IDoor = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17" /><circle cx="14.5" cy="12" r=".8" fill="currentColor" /></svg>
)
export const IPlus = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 5v14M5 12h14" /></svg>
)
export const ISearch = ({ size }: P) => (
  <svg {...base(size)}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
)
export const IFace = ({ size }: P) => (
  <svg {...base(size)}><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2.5 19a5.5 5.5 0 0 1 11 0M10.5 19a5.5 5.5 0 0 1 11 0" /></svg>
)
export const IFlame = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 22c4 0 7-2.7 7-6.8 0-3.7-2.6-6.3-4.3-8.2-.4 2-1.4 3.3-2.7 4C12 7.6 10.4 4.4 8 2c.2 3.4-3 6-3 10.6C5 18.8 8 22 12 22Z" /></svg>
)
export const IList = ({ size }: P) => (
  <svg {...base(size)}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" fill="currentColor" /><circle cx="4.5" cy="12" r="1" fill="currentColor" /><circle cx="4.5" cy="18" r="1" fill="currentColor" /></svg>
)
export const ICards = ({ size }: P) => (
  <svg {...base(size)}><rect x="6" y="3" width="12" height="16" rx="2.5" /><path d="M4 7v12a2 2 0 0 0 2 2h9" /></svg>
)
export const IChevL = ({ size }: P) => (
  <svg {...base(size)}><path d="M15 5l-7 7 7 7" /></svg>
)
export const IChevR = ({ size }: P) => (
  <svg {...base(size)}><path d="M9 5l7 7-7 7" /></svg>
)
export const IHeart = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" /></svg>
)
export const IPin = ({ size }: P) => (
  <svg {...base(size)}><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6" /></svg>
)
export const ITrophy = ({ size }: P) => (
  <svg {...base(size)}><path d="M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 13v3M8 20h8M9.5 16h5l.5 4h-6z" /></svg>
)
export const IBell = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" /></svg>
)
/** Leads: a wide net of people (a funnel). */
export const ILeads = ({ size }: P) => (
  <svg {...base(size)}><path d="M3 5h18l-7 8v6l-4 2v-8z" /></svg>
)
/** Office: the brokerage hub (a building). */
export const IOffice = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 21V6l8-3 8 3v15M2 21h20M9 21v-4h6v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01" /></svg>
)
/** A video meeting (Zoom or Google Meet). */
export const IVideo = ({ size }: P) => (
  <svg {...base(size)}><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></svg>
)
