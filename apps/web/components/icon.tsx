import type { ReactElement, SVGProps } from "react";

export type IconName =
  | "archive"
  | "arrow-left"
  | "bath"
  | "bed"
  | "bell"
  | "bell-off"
  | "bookmark"
  | "calendar"
  | "car"
  | "check"
  | "check-shield"
  | "chevron-down"
  | "chevron-left"
  | "chevron-right"
  | "clock"
  | "close"
  | "copy"
  | "condo"
  | "doc"
  | "download"
  | "expand"
  | "external"
  | "eye"
  | "eye-off"
  | "flag"
  | "grid"
  | "heart"
  | "heart-filled"
  | "home"
  | "image"
  | "info"
  | "key"
  | "land"
  | "list"
  | "locate"
  | "lock"
  | "logout"
  | "manufactured"
  | "mail"
  | "map"
  | "map-pin"
  | "menu"
  | "more"
  | "message"
  | "minus"
  | "money"
  | "people"
  | "pencil"
  | "plus"
  | "ruler"
  | "search"
  | "settings"
  | "shield"
  | "send"
  | "star"
  | "tag"
  | "trash"
  | "townhouse"
  | "user"
  | "verified"
  | "wrench";

type IconProps = SVGProps<SVGSVGElement> & {
  name: IconName;
  size?: number;
};

const paths: Record<IconName, ReactElement> = {
  "bell-off": (
    <>
      <path d="M8.3 5.6A6 6 0 0 1 18 11v3.5M6 9.6V16l-1.5 2H17" />
      <path d="M10 20a2 2 0 0 0 4 0M4 4l16 16" />
    </>
  ),
  copy: (
    <>
      <path d="M9 9h11v11H9z" />
      <path d="M15 9V4H4v11h5" />
    </>
  ),
  archive: <><rect height="5" rx="1" width="18" x="3" y="4" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></>,
  download: <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />,
  "eye-off": <path d="M9.9 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.2 7.6A16.3 16.3 0 0 0 2.5 12S6 18.5 12 18.5c1.4 0 2.7-.3 3.8-.8M10 10a3 3 0 0 0 4.1 4.1M4 4l16 16" />,
  flag: <path d="M6 21V4.6c4-2.2 8 2.2 12.5 0v9.2c-4.5 2.2-8.5-2.2-12.5 0" />,
  heart: <path d="M12 20.3S3.5 15.4 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.1-8.5 11-8.5 11z" />,
  "heart-filled": <path d="M12 20.3S3.5 15.4 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.1-8.5 11-8.5 11z" fill="currentColor" />,
  image: (
    <>
      <path d="M4 5h16v14H4z" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4.5 17 5-4.5 3.5 3 2.5-2 4 3.5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" fill="currentColor" r="1.3" />
      <circle cx="12" cy="12" fill="currentColor" r="1.3" />
      <circle cx="19" cy="12" fill="currentColor" r="1.3" />
    </>
  ),
  send: <path d="M12 19.5v-15M5.5 11 12 4.5l6.5 6.5" />,
  trash: <path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" />,
  "arrow-left": <path d="M20 12H5M12 5l-7 7 7 7" />,
  bath: (
    <>
      <path d="M3.5 12h17v2.5a4.5 4.5 0 0 1-4.5 4.5H8a4.5 4.5 0 0 1-4.5-4.5V12z" />
      <path d="M6 12V6.5A2.5 2.5 0 0 1 8.5 4h.2A2.3 2.3 0 0 1 11 6.3M7 19l-1 2M17 19l1 2" />
    </>
  ),
  bed: (
    <>
      <path d="M3 18V6M3 14h18v4M21 14v-2.5A2.5 2.5 0 0 0 18.5 9H11v5" />
      <circle cx="7" cy="11" r="2" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2H4.5L6 16z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </>
  ),
  bookmark: <path d="M6 4h12v17l-6-3.5L6 21z" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  "check-shield": (
    <>
      <path d="M12 3.5 4.5 6v6.5c0 4.4 3 7.7 7.5 9 4.5-1.3 7.5-4.6 7.5-9V6L12 3.5z" />
      <path d="m8.5 12 2.5 2.5L15.5 10" />
    </>
  ),
  // What LiberDoor has checked: the same shield, filled.
  verified: (
    <>
      <path d="M12 3.5 4.5 6v6.5c0 4.4 3 7.7 7.5 9 4.5-1.3 7.5-4.6 7.5-9V6L12 3.5z" fill="var(--brand)" stroke="var(--brand)" />
      <path d="m8.5 12 2.5 2.5L15.5 10" stroke="var(--on-brand)" strokeWidth={2.4} />
    </>
  ),
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-left": <path d="m15 6-6 6 6 6" />,
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  condo: (
    <>
      <path d="M5 21V3.5h10V21M15 9h4v12M3 21h18" />
      <path d="M8.5 7.5h.5M11 7.5h.5M8.5 11h.5M11 11h.5M8.5 14.5h.5M11 14.5h.5M17 12.5h.01M17 16h.01" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M9 11h6M9 15h6M9 19h4" />
    </>
  ),
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
    </>
  ),
  home: <path d="M4 11 12 4l8 7v9h-5v-6h-6v6H4z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 8v.5" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="12" r="3.5" />
      <path d="M11.5 12H21l-2 2-2-2 2-2" />
    </>
  ),
  land: <path d="M2.5 19.5c2.6-3.4 5.6-5.2 9.5-5.2s6.9 1.8 9.5 5.2M2.5 19.5h19M12 14.3V5l5 2.2-5 2.2" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5" />,
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8" />
      <path d="m18 16 4-4-4-4M22 12H10" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </>
  ),
  manufactured: <path d="M2.5 17.5h19M3.5 17.5V10h17v7.5M3.5 10l2-3h13l2 3M7 13h3M14 13h3M5.5 20.5v-3M18.5 20.5v-3" />,
  map: <path d="M9 4.5 3.5 6.5v13l5.5-2 6 2 5.5-2v-13l-5.5 2-6-2zM9 4.5v13M15 6.5v13" />,
  locate: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" fill="currentColor" r="2.25" stroke="none" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </>
  ),
  "map-pin": (
    <>
      <path d="M12 21s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  message: <path d="M12 4.2c-4.9 0-8.8 3.2-8.8 7.3 0 2.3 1.2 4.3 3.1 5.6l-.7 3.6 4-1.9c.8.2 1.6.2 2.4.2 4.9 0 8.8-3.3 8.8-7.5s-3.9-7.3-8.8-7.3z" />,
  minus: <path d="M5 12h14" />,
  money: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 9.5v.5M18 14.5v-.5" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <circle cx="16.5" cy="9.5" r="2.5" />
      <path d="M14.5 20c.5-2.6 2.3-4 4.5-4 1.2 0 2.3.4 3 1" />
    </>
  ),
  pencil: <path d="m4 20 1-4L17 4l3 3L8 19l-4 1z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  ruler: (
    <>
      <path d="M3.5 15.5 15.5 3.5l5 5-12 12-5-5z" />
      <path d="m7.5 11.5 2 2M10.5 8.5l2 2M13.5 5.5l2 2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 0 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  shield: <path d="M12 3.5 4.5 6v6.5c0 4.4 3 7.7 7.5 9 4.5-1.3 7.5-4.6 7.5-9V6L12 3.5z" />,
  star: <path d="m12 3 2.7 5.6 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6L3.3 9.5l6-.9L12 3z" />,
  tag: (
    <>
      <path d="M3.5 12 12 3.5h7v7L10.5 19l-7-7z" />
      <circle cx="14.5" cy="9" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  townhouse: <path d="M2 21h20M3.5 21V11L8 6.5l4.5 4.5M12.5 21V11L16 7.5l4.5 4.5V21M3.5 21V11M7 21v-4h2v4M15.5 21v-4h2v4" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.2-4.4 4.4-6.5 8-6.5s6.8 2.1 8 6.5" />
    </>
  ),
  // Feature icons for what buyers want on a home.
  car: (
    <>
      <path d="M4.5 16.5v-4l1.8-4.6A1.5 1.5 0 0 1 7.7 7h8.6a1.5 1.5 0 0 1 1.4.9l1.8 4.6v4z" />
      <path d="M4.5 12.5h15M7 16.5V19M17 16.5V19M7.5 14.5h1M15.5 14.5h1" />
    </>
  ),
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.4 4.9L4 16.5 7.5 20l5.3-5.3a4 4 0 0 0 4.9-5.4l-2.6 2.6-2.4-.5-.5-2.4z" />,
};

export function Icon({ className, name, size = 16, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={`icon icon-${name}${className ? ` ${className}` : ""}`}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.7}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
