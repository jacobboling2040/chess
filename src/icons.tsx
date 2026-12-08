import type { ReactNode } from 'react';

function Icon({ size = 16, width = 2, square = true, children }: { size?: number; width?: number; square?: boolean; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap={square ? 'square' : undefined} aria-hidden="true">
      {children}
    </svg>
  );
}

export const ChevronDown = () => <Icon size={12} width={2.4}><path d="M3 6l5 5 5-5" /></Icon>;
export const ChevronRight = () => <Icon size={10} width={2.6}><path d="M6 3l5 5-5 5" /></Icon>;
export const FlipIcon = () => <Icon><path d="M5 2v12M2 11l3 3 3-3M11 14V2M8 5l3-3 3 3" /></Icon>;
export const FsIcon = () => <Icon><path d="M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4" /></Icon>;
export const MenuIcon = () => <Icon size={18}><path d="M2 4h12M2 8h12M2 12h12" /></Icon>;
export const CloseIcon = () => <Icon><path d="M3 3l10 10M13 3L3 13" /></Icon>;
export const BackIcon = () => <Icon><path d="M10 3L5 8l5 5" /></Icon>;
export const PlusIcon = () => <Icon size={15}><path d="M8 2v12M2 8h12" /></Icon>;
export const UndoIcon = () => <Icon size={15}><path d="M5 3L2 6l3 3M2 6h8a4 4 0 010 8H6" /></Icon>;
export const HintIcon = () => <Icon size={15}><path d="M5 10.5a4.5 4.5 0 116 0V12H5zM6 15h4" /></Icon>;
export const FirstIcon = () => <Icon><path d="M3 3v10M13 3L6 8l7 5z" /></Icon>;
export const PrevIcon = () => <Icon><path d="M11 3L5 8l6 5" /></Icon>;
export const NextIcon = () => <Icon><path d="M5 3l6 5-6 5" /></Icon>;
export const LastIcon = () => <Icon><path d="M13 3v10M3 3l7 5-7 5z" /></Icon>;
export const IssueIcon = () => (
  <Icon size={17} width={1.8} square={false}>
    <circle cx="8" cy="8" r="6.2" />
    <path d="M8 4.6v4.2" strokeLinecap="square" />
    <circle cx="8" cy="11.4" r=".6" fill="currentColor" />
  </Icon>
);
export const GearIcon = () => (
  <Icon size={17} width={1.8} square={false}>
    <circle cx="8" cy="8" r="2.4" />
    <path d="M8 1v2.2M8 12.8V15M1 8h2.2M12.8 8H15M3 3l1.6 1.6M11.4 11.4L13 13M3 13l1.6-1.6M11.4 4.6L13 3" />
  </Icon>
);
