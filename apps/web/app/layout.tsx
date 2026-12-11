import type { ReactNode } from 'react';

import type { Metadata } from 'next';

import { RootLayout } from '@/components/layout';
import { ENV_LABEL } from '@/constants/env';
import { Provides } from '@/providers';

export const metadata: Metadata = {
  title: ENV_LABEL ? `[${ENV_LABEL}] Utility Hub` : 'Utility Hub',
  description: 'Manage your properties with ease',
};

export default function Layout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <RootLayout>
      <Provides>{children}</Provides>
    </RootLayout>
  );
}
