import { LayoutGrid, type LucideIcon, TableProperties } from 'lucide-react';

export interface ILink {
  title: string;
  href: string;
  icon?: LucideIcon;
}

export const Routes = {
  DASHBOARD: '/dashboard',
  PROPERTY: '/property',
  SIGN_IN: '/auth/sign-in',
  SIGN_UP: '/auth/sign-up',
  SIGN_UP_SUCCESS: '/auth/sign-up-success',
  FORGOT_PASSWORD: '/auth/forgot-password',
  UPDATE_PASSWORD: '/auth/update-password',
} as const;

export const links: ILink[] = [
  { title: 'MENU.LINK.DASHBOARD', href: Routes.DASHBOARD, icon: LayoutGrid },
  { title: 'MENU.LINK.PROPERTY', href: Routes.PROPERTY, icon: TableProperties },
];
