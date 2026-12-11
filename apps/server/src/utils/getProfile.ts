import type { AuthUser } from '../auth';

export const getMyProfile = (user: AuthUser) => ({
  id: user.id,
  email: user.email,
  name: user.name || 'Anonymous',
  avatar: user.image ?? undefined,
});
